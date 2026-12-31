/**
 * POST /edit_pdf for a published interview: sent on to the tools fill engine (TOOLS_URL; on Render,
 * formstar-dochelper, which deploys itself from FormStar main).
 *
 * The fill engine restarts when it deploys, and while it swaps it answers 502, 503 or 504 or drops the
 * connection (December 1, 2026: a live FW-003 fill got a 502 a few minutes after a deploy). A fill only
 * reads the answers it is sent, so sending it again is safe: the request body is kept, and a gateway answer
 * or a dropped connection is tried again (3 tries in all, 1 s and then 3 s apart) before the person is told
 * to try again in a minute. Any other answer (a filled PDF, a 400, a 500 from the fill itself) goes back at
 * once. Nothing the person typed is logged.
 *
 * A try the engine takes and never answers is given up after ANSWER_WITHIN_MS (2 minutes; one form's fill takes
 * seconds) and tried once more; then the person gets 504 and the same "try again in a minute" (December 30, 2026:
 * on www.form-star.com a live EJ-130 fill, 4-grace, waited 15 minutes for a download that never came, and passed
 * in 78 s when run again; with no limit the person would have waited for ever).
 *
 *   forwardFill(req, res, new URL(TOOLS_URL))            in server.js
 *   forwardFill(req, res, target, { waits, maxBody })    tests (website/tests/fill-proxy.test.js)
 */
const http = require('http');
const https = require('https');

const RETRY_STATUS = new Set([502, 503, 504]);
const WAITS = [1000, 3000];
const ANSWER_WITHIN_MS = 120000;
const MAX_BODY = 25 * 1024 * 1024;
const UNAVAILABLE = 'The form filler is not available right now. Please try again in a minute.';

function forwardFill(req, res, target, opts = {}) {
  const waits = opts.waits || WAITS;
  const maxBody = opts.maxBody || MAX_BODY;
  const answerWithin = opts.answerWithinMs || ANSWER_WITHIN_MS;
  const client = target.protocol === 'https:' ? https : http;
  const chunks = [];
  let size = 0;
  let tooBig = false;
  let gone = false;   // the browser left: stop trying
  res.on('close', () => { if (!res.writableFinished) gone = true; });

  const fail = (status, text) => {
    if (res.headersSent) return res.destroy();
    res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(text);
  };

  const attempt = (k, body) => {
    if (gone) return;
    const headers = { ...req.headers, host: target.host, 'content-length': String(body.length) };
    delete headers.cookie;
    delete headers['transfer-encoding'];
    const again = (why) => {
      console.warn('[edit_pdf] fill service ' + why + (k < waits.length ? '; trying again (' + (k + 2) + ' of ' + (waits.length + 1) + ')' : '; giving up'));
      if (k < waits.length) { setTimeout(() => attempt(k + 1, body), waits[k]); return true; }
      return false;
    };
    let silent = false;
    const up = client.request({
      protocol: target.protocol, hostname: target.hostname, port: target.port,
      method: 'POST', path: req.originalUrl || req.url, headers,
    }, (out) => {
      clearTimeout(waiting);
      if (RETRY_STATUS.has(out.statusCode) && k < waits.length) { out.resume(); again('answered ' + out.statusCode); return; }
      res.writeHead(out.statusCode, out.headers);
      out.pipe(res);
    });
    // No answer in time: this try is given up, and tried once more (only once: a slow engine isn't asked a third time).
    const waiting = setTimeout(() => { silent = true; up.destroy(new Error('no answer in ' + Math.round(answerWithin / 1000) + ' s')); }, answerWithin);
    up.on('error', (err) => {
      clearTimeout(waiting);
      if (res.headersSent) return res.destroy();
      if (silent && k >= 1) { console.warn('[edit_pdf] fill service ' + err.message + '; giving up'); return fail(504, UNAVAILABLE); }
      if (!again('unavailable: ' + err.message)) fail(silent ? 504 : 502, UNAVAILABLE);
    });
    up.end(body);
  };

  req.on('data', (c) => {
    if (tooBig) return;
    size += c.length;
    if (size > maxBody) { tooBig = true; chunks.length = 0; fail(413, 'These answers are too large to fill.'); return; }
    chunks.push(c);
  });
  req.on('end', () => { if (!tooBig) attempt(0, Buffer.concat(chunks)); });
  req.on('error', () => { gone = true; });
}

module.exports = { forwardFill, UNAVAILABLE, ANSWER_WITHIN_MS };
