#!/usr/bin/env node
/**
 * fill-proxy.js: a published interview's POST /edit_pdf, sent on to the tools fill engine, survives the
 * engine restarting after a deploy (December 1, 2026: a live FW-003 fill got a 502 a few minutes after one).
 * A stand-in fill engine on this Mac answers as told; the relay sits in front of it.
 *   - 502, 502, then the PDF: the person gets the PDF, and every try carried the same answers;
 *   - a dropped connection, then the PDF: the PDF;
 *   - 503 every time: 3 tries, then 503; nothing there at all: 3 tries, then 502 "try again in a minute";
 *   - a 500 or a 400 from the fill itself: passed back at once, not tried again;
 *   - the browser's cookies never reach the engine; the engine is asked under its own host name;
 *   - answers over the size limit: 413, the engine never asked;
 *   - a try the engine never answers: given up after the time limit and tried once more; never answered twice: 504
 *     "try again in a minute" (December 30, 2026: a live fill waited 15 minutes for nothing).
 *
 *   node tests/fill-proxy.test.js
 */
const http = require('http');
const crypto = require('crypto');
const { forwardFill, UNAVAILABLE } = require('../fill-proxy');

let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed++; console.log((ok ? 'ok    ' : 'FAIL  ') + name + (ok ? '' : ': ' + JSON.stringify(detail))); };
const listen = (srv) => new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));

(async () => {
  // The stand-in engine: plan[k] says how to answer the k-th request ('drop', or a status code).
  let plan = [], seen = [];
  const engine = http.createServer((req, res) => {
    const parts = [];
    req.on('data', (c) => parts.push(c));
    req.on('end', () => {
      const body = Buffer.concat(parts);
      seen.push({ body: crypto.createHash('sha256').update(body).digest('hex'), cookie: req.headers.cookie || null, host: req.headers.host, url: req.url });
      const how = plan[seen.length - 1] ?? 200;
      if (how === 'drop') return req.socket.destroy();
      if (how === 'hang') return;   // takes the request and never answers
      if (how === 200) { res.writeHead(200, { 'content-type': 'application/pdf' }); return res.end(Buffer.concat([Buffer.from('%PDF-filled:'), body])); }
      res.writeHead(how, { 'content-type': 'text/plain' }); res.end('engine said ' + how);
    });
  });
  const enginePort = await listen(engine);
  const target = new URL('http://127.0.0.1:' + enginePort);

  const relayTo = (t, opts) => http.createServer((req, res) => forwardFill(req, res, t, { waits: [50, 100], ...opts }));
  const relay = relayTo(target);
  const relayPort = await listen(relay);

  const answers = Buffer.from('--b\r\nContent-Disposition: form-data; name="fullName"\r\n\r\nTest Person\r\n--b--\r\n');
  const send = (port, body = answers) => fetch('http://127.0.0.1:' + port + '/edit_pdf?pdf=fw003.pdf', {
    method: 'POST', body, headers: { 'content-type': 'multipart/form-data; boundary=b', cookie: 'session=secret-test-value' },
  }).then(async (r) => ({ status: r.status, body: Buffer.from(await r.arrayBuffer()) }));
  const sum = crypto.createHash('sha256').update(answers).digest('hex');

  plan = [502, 502, 200]; seen = [];
  let r = await send(relayPort);
  check('502, 502, then the PDF: the person gets the PDF', r.status === 200 && r.body.equals(Buffer.concat([Buffer.from('%PDF-filled:'), answers])), { status: r.status });
  check('every try carried the same answers, to the same address', seen.length === 3 && seen.every((s) => s.body === sum && s.url === '/edit_pdf?pdf=fw003.pdf'), seen);
  check('no cookie reached the engine; it was asked under its own host name', seen.every((s) => s.cookie === null && s.host === target.host), seen);

  plan = ['drop', 200]; seen = [];
  r = await send(relayPort);
  check('a dropped connection, then the PDF: the PDF', r.status === 200 && seen.length === 2, { status: r.status, tries: seen.length });

  plan = [503, 503, 503, 503]; seen = [];
  r = await send(relayPort);
  check('503 every time: 3 tries, then the 503', r.status === 503 && seen.length === 3, { status: r.status, tries: seen.length });

  for (const code of [500, 400]) {
    plan = [code, 200]; seen = [];
    r = await send(relayPort);
    check('a ' + code + ' from the fill itself: passed back at once, not tried again', r.status === code && seen.length === 1, { status: r.status, tries: seen.length });
  }

  // Nothing listening: the relay's own 502, after 3 tries.
  const dead = http.createServer(); const deadPort = await listen(dead); await new Promise((d) => dead.close(d));
  const toDead = relayTo(new URL('http://127.0.0.1:' + deadPort)); const toDeadPort = await listen(toDead);
  const t0 = Date.now();
  r = await send(toDeadPort);
  check('no engine at all: 502 "try again in a minute", after waiting between tries', r.status === 502 && r.body.toString() === UNAVAILABLE && Date.now() - t0 >= 150, { status: r.status, body: r.body.toString(), ms: Date.now() - t0 });

  const small = relayTo(target, { maxBody: 64 }); const smallPort = await listen(small);
  plan = [200]; seen = [];
  r = await send(smallPort, Buffer.alloc(1000, 'a'));
  check('answers over the size limit: 413, the engine never asked', r.status === 413 && seen.length === 0, { status: r.status, tries: seen.length });

  const quick = relayTo(target, { answerWithinMs: 150 }); const quickPort = await listen(quick);
  plan = ['hang', 200]; seen = [];
  r = await send(quickPort);
  check('a try never answered: given up after the time limit, and the next try\'s PDF comes back', r.status === 200 && seen.length === 2 && r.body.equals(Buffer.concat([Buffer.from('%PDF-filled:'), answers])), { status: r.status, tries: seen.length });
  plan = ['hang', 'hang', 'hang', 'hang']; seen = [];
  const t1 = Date.now();
  r = await send(quickPort);
  check('never answered twice: 504 "try again in a minute" after 2 tries, not a third', r.status === 504 && r.body.toString() === UNAVAILABLE && seen.length === 2 && Date.now() - t1 < 5000, { status: r.status, body: r.body.toString(), tries: seen.length, ms: Date.now() - t1 });
  const { ANSWER_WITHIN_MS } = require('../fill-proxy');
  check('the live time limit is 2 minutes a try (one form\'s fill takes seconds)', ANSWER_WITHIN_MS === 120000, ANSWER_WITHIN_MS);

  for (const s of [engine, relay, toDead, small, quick]) s.close();
  console.log(failed ? failed + ' failed' : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
