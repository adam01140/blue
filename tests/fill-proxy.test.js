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
 *   - a fallback engine (FALLBACK_TOOLS_URL, under its own path): it takes the fill at once when the engine answers
 *     Render's "suspend" 503 or never answers, and after the engine's last try on a gateway status or no connection;
 *     never for an answer from the fill itself; both down: the 503 (December 31, 2026: Render suspended the engine).
 *   - engineUp (GET /api/fill-engine): up when the engine answers /version below 500; down on a 503, no answer in
 *     time, or nothing there (December 31, 2026: Render suspended the engine for hours).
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
      if (how === 'suspend') { res.writeHead(503, { 'content-type': 'text/html', 'x-render-routing': 'suspend' }); return res.end('This service has been suspended.'); }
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

  // Is the engine up? (GET /api/fill-engine, December 31, 2026: a suspended engine answered 503 for hours, and the
  // finish screen blamed the person's connection.)
  const { engineUp } = require('../fill-proxy');
  plan = [200]; seen = [];
  check('engineUp: an engine that answers is up, asked GET /version', await engineUp(target) === true && seen.length === 1 && /^\/version\?t=\d+$/.test(seen[0].url), seen);
  plan = [503]; seen = [];
  check('engineUp: an engine answering 503 (suspended) is down', await engineUp(target) === false, seen);
  plan = ['hang']; seen = [];
  const t2 = Date.now();
  check('engineUp: an engine that never answers is down, after the time limit', await engineUp(target, { timeoutMs: 300 }) === false && Date.now() - t2 < 3000, Date.now() - t2);
  const gone = http.createServer(); const gonePort = await listen(gone); await new Promise((r) => gone.close(r));
  check('engineUp: no engine at all is down', await engineUp(new URL('http://127.0.0.1:' + gonePort)) === false);

  // The fallback engine (December 31, 2026: Render suspended the engine for hours; the fallback is the Mac's public
  // engine at its own Funnel path): a second stand-in, asked under /formstar-fill.
  let bplan = [], bseen = [];
  const backup = http.createServer((req, res) => {
    const parts = [];
    req.on('data', (c) => parts.push(c));
    req.on('end', () => {
      const body = Buffer.concat(parts);
      bseen.push({ body: crypto.createHash('sha256').update(body).digest('hex'), cookie: req.headers.cookie || null, host: req.headers.host, url: req.url });
      const how = bplan[bseen.length - 1] ?? 200;
      if (how === 200) { res.writeHead(200, { 'content-type': 'application/pdf' }); return res.end(Buffer.concat([Buffer.from('%PDF-backup:'), body])); }
      res.writeHead(how, { 'content-type': 'text/plain' }); res.end('backup said ' + how);
    });
  });
  const backupUrl = new URL('http://127.0.0.1:' + await listen(backup) + '/formstar-fill');
  const byBackup = Buffer.concat([Buffer.from('%PDF-backup:'), answers]);
  const withBackup = relayTo(target, { fallback: backupUrl }); const wbPort = await listen(withBackup);
  plan = ['suspend']; seen = []; bplan = [200]; bseen = [];
  r = await send(wbPort);
  check('fallback: the engine suspended (503, Render "suspend"): the fallback fills it at once, under its own path',
    r.status === 200 && r.body.equals(byBackup) && seen.length === 1 && bseen.length === 1 && bseen[0].url === '/formstar-fill/edit_pdf?pdf=fw003.pdf' && bseen[0].body === sum,
    { status: r.status, tries: seen.length, backup: bseen });
  check('fallback: no cookie reached it; it was asked under its own host name', bseen.every((b) => b.cookie === null && b.host === backupUrl.host), bseen);
  plan = [503, 503, 503]; seen = []; bplan = [200]; bseen = [];
  r = await send(wbPort);
  check('fallback: 503 on every try of the engine: then the fallback\'s PDF', r.status === 200 && r.body.equals(byBackup) && seen.length === 3 && bseen.length === 1, { status: r.status, tries: seen.length, backup: bseen.length });
  plan = [502, 200]; seen = []; bplan = [200]; bseen = [];
  r = await send(wbPort);
  check('fallback: an engine that recovers on its second try fills it itself', r.status === 200 && r.body.equals(Buffer.concat([Buffer.from('%PDF-filled:'), answers])) && bseen.length === 0, { status: r.status, backup: bseen.length });
  plan = [400]; seen = []; bplan = [200]; bseen = [];
  r = await send(wbPort);
  check('fallback: a 400 from the fill itself goes back; the fallback is never asked', r.status === 400 && seen.length === 1 && bseen.length === 0, { status: r.status, backup: bseen.length });
  plan = [503, 503, 503]; seen = []; bplan = [503, 503, 503]; bseen = [];
  r = await send(wbPort);
  check('fallback: both down: 3 tries each, then the 503', r.status === 503 && seen.length === 3 && bseen.length === 3, { status: r.status, tries: seen.length, backup: bseen.length });
  const deadWithBackup = relayTo(new URL('http://127.0.0.1:' + deadPort), { fallback: backupUrl }); const dwbPort = await listen(deadWithBackup);
  bplan = [200]; bseen = [];
  r = await send(dwbPort);
  check('fallback: no engine at all: the fallback\'s PDF after the engine\'s 3 tries', r.status === 200 && r.body.equals(byBackup) && bseen.length === 1, { status: r.status, backup: bseen.length });
  const quickWithBackup = relayTo(target, { answerWithinMs: 150, fallback: backupUrl }); const qwbPort = await listen(quickWithBackup);
  plan = ['hang', 200]; seen = []; bplan = [200]; bseen = [];
  r = await send(qwbPort);
  check('fallback: an engine that never answers: the fallback at once, the engine not asked again', r.status === 200 && r.body.equals(byBackup) && seen.length === 1 && bseen.length === 1, { status: r.status, tries: seen.length, backup: bseen.length });
  bplan = [200]; bseen = [];
  check('engineUp: an engine under a path is asked under it', await engineUp(backupUrl) === true && /^\/formstar-fill\/version\?t=\d+$/.test((bseen[0] || {}).url || ''), bseen);

  for (const s of [engine, relay, toDead, small, quick, backup, withBackup, deadWithBackup, quickWithBackup]) s.close();
  console.log(failed ? failed + ' failed' : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
