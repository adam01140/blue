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
 * A second engine (opts.fallback; FALLBACK_TOOLS_URL in server.js) takes the fill when the first is down: it answered a
 * gateway status on its last try, answered 503 with Render's "suspend" routing (at once, not tried again), refused or
 * dropped the connection on its last try, or never answered once (December 31, 2026: Render suspended
 * formstar-dochelper when its workspace's free hours ran out, and every live fill failed for hours; the fallback is
 * the public-mode engine on the owner's Mac, com.formstar.fill-public, at its own Funnel path). The fallback gets the
 * same tries; a fallback with a path (https://host/formstar-fill) is asked under that path.
 *
 *   forwardFill(req, res, new URL(TOOLS_URL), { fallback })   in server.js
 *   forwardFill(req, res, target, { waits, maxBody, fallback })    tests (website/tests/fill-proxy.test.js)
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

  const fallback = opts.fallback || null;
  const attempt = (k, body, t) => {
    if (gone) return;
    const onFallback = t === fallback;
    const who = onFallback ? 'fallback fill service' : 'fill service';
    const client = t.protocol === 'https:' ? https : http;
    const headers = { ...req.headers, host: t.host, 'content-length': String(body.length) };
    delete headers.cookie;
    delete headers['transfer-encoding'];
    const again = (why) => {
      console.warn('[edit_pdf] ' + who + ' ' + why + (k < waits.length ? '; trying again (' + (k + 2) + ' of ' + (waits.length + 1) + ')' : fallback && !onFallback ? '' : '; giving up'));
      if (k < waits.length) { setTimeout(() => attempt(k + 1, body, t), waits[k]); return true; }
      return false;
    };
    // The first engine is down: the fallback takes the fill, with tries of its own.
    const toFallback = (why) => {
      if (!fallback || onFallback) return false;
      console.warn('[edit_pdf] fill service ' + why + '; sending the fill to the fallback engine');
      attempt(0, body, fallback);
      return true;
    };
    let silent = false;
    const up = client.request({
      protocol: t.protocol, hostname: t.hostname, port: t.port,
      method: 'POST', path: t.pathname.replace(/\/+$/, '') + (req.originalUrl || req.url), headers,
    }, (out) => {
      clearTimeout(waiting);
      if (RETRY_STATUS.has(out.statusCode)) {
        const suspended = String(out.headers['x-render-routing'] || '') === 'suspend';
        const why = 'answered ' + out.statusCode + (suspended ? ' (suspended)' : '');
        if (suspended && fallback && !onFallback) { out.resume(); toFallback(why); return; }
        if (k < waits.length) { out.resume(); again(why); return; }
        if (fallback && !onFallback) { out.resume(); toFallback(why); return; }
      }
      res.writeHead(out.statusCode, out.headers);
      out.pipe(res);
    });
    // No answer in time: this try is given up, and tried once more (only once: a slow engine isn't asked a third time),
    // or sent to the fallback engine at once when there is one.
    const waiting = setTimeout(() => { silent = true; up.destroy(new Error('no answer in ' + Math.round(answerWithin / 1000) + ' s')); }, answerWithin);
    up.on('error', (err) => {
      clearTimeout(waiting);
      if (res.headersSent) return res.destroy();
      if (silent && toFallback(err.message)) return;
      if (silent && k >= 1) { console.warn('[edit_pdf] ' + who + ' ' + err.message + '; giving up'); return fail(504, UNAVAILABLE); }
      if (!again('unavailable: ' + err.message) && !toFallback('unavailable: ' + err.message)) fail(silent ? 504 : 502, UNAVAILABLE);
    });
    up.end(body);
  };

  req.on('data', (c) => {
    if (tooBig) return;
    size += c.length;
    if (size > maxBody) { tooBig = true; chunks.length = 0; fail(413, 'These answers are too large to fill.'); return; }
    chunks.push(c);
  });
  req.on('end', () => { if (!tooBig) attempt(0, Buffer.concat(chunks), target); });
  req.on('error', () => { gone = true; });
}

// Is the fill engine answering at all? GET <engine>/version (tools/dev-server.js), up when it answers below 500 within
// the time limit (December 31, 2026: Render suspended formstar-dochelper when its workspace's free hours ran out, every
// fill got 503 for hours, and the finish screen told people to check their own connection). Used by
// GET /api/fill-engine in server.js, which the finish screen asks when no form could be made.
function engineUp(target, opts = {}) {
  const client = target.protocol === 'https:' ? https : http;
  const within = opts.timeoutMs || 8000;
  return new Promise((resolve) => {
    let done = false;
    const end = (up) => { if (!done) { done = true; resolve(up); } };
    const ask = client.request({ protocol: target.protocol, hostname: target.hostname, port: target.port, method: 'GET',
      path: target.pathname.replace(/\/+$/, '') + '/version?t=' + Date.now() }, (out) => { out.resume(); end(out.statusCode < 500); });
    ask.setTimeout(within, () => { ask.destroy(); end(false); });
    ask.on('error', () => end(false));
    ask.end();
  });
}

module.exports = { forwardFill, engineUp, UNAVAILABLE, ANSWER_WITHIN_MS };
