#!/usr/bin/env node
/**
 * The debug log on the server (debug-log.js) and its log file on the Mac (scripts/debug-log-pull.js):
 *   - only an approver with a confirmed address can turn it on; the key is stored only as its hash;
 *   - a batch with a working key is queued with who sent it, kinds and lengths kept in bounds;
 *     a batch without one is refused with { off: true } (the page switches itself off);
 *   - the last batch a closing page sends as text/plain is taken too, and an entry sent twice once;
 *   - past the limit a minute, entries are dropped with a note saying so;
 *   - turned off, the key stops working at once;
 *   - the queue is written to the file oldest first, one line per entry, and emptied.
 * Runs the routes on a local port against an in-memory stand-in for Firestore and a temporary file,
 * so no real data or account is touched.
 *
 *   node tests/debug-log.test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const bodyParser = require('body-parser');
const { createDebugLog, PER_MINUTE, MAX_TEXT } = require('../debug-log');
const { formatBatch, drainOnce } = require('../scripts/debug-log-pull');

let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed++; console.log((ok ? 'ok    ' : 'FAIL  ') + name + (ok ? '' : ': ' + detail)); };

// Firestore, in memory: doc get/set/delete, add, and orderBy/limit/get.
function fakeDb() {
  const store = {};
  let auto = 0;
  const col = (c) => (store[c] = store[c] || {});
  const ref = (c, id) => ({
    id,
    get: async () => ({ exists: !!col(c)[id], id, data: () => JSON.parse(JSON.stringify(col(c)[id])) }),
    set: async (d) => { col(c)[id] = JSON.parse(JSON.stringify(d)); },
    delete: async () => { delete col(c)[id]; },
  });
  const query = (c, field, n) => ({
    limit: (m) => query(c, field, m),
    get: async () => {
      const ids = Object.keys(col(c)).sort((a, b) => String(col(c)[a][field]).localeCompare(String(col(c)[b][field])) || a.localeCompare(b)).slice(0, n || 1e9);
      const docs = ids.map((id) => ({ id, ref: ref(c, id), data: () => JSON.parse(JSON.stringify(col(c)[id])) }));
      return { empty: !docs.length, size: docs.length, docs };
    },
  });
  return {
    store,
    collection: (c) => ({
      doc: (id) => ref(c, id),
      add: async (d) => { const id = 'auto' + String(++auto).padStart(5, '0'); col(c)[id] = JSON.parse(JSON.stringify(d)); return ref(c, id); },
      orderBy: (field) => query(c, field),
    }),
  };
}

(async () => {
  const db = fakeDb();
  let clock = new Date('2026-11-29T23:00:00Z').getTime();
  const now = () => new Date(clock);
  // Who is asking, as approvals.js answers: tokens stand in for Firebase ID tokens.
  const TOKENS = { adam: { me: { key: 'adam', name: 'Adam' } }, stranger: { status: 403 }, unconfirmed: { status: 403, verify: true } };
  const who = async (req) => {
    const m = /^Bearer (.+)$/.exec(req.get('authorization') || '');
    return m ? (TOKENS[m[1]] || { status: 401 }) : { status: 401 };
  };
  const app = express();
  app.use(bodyParser.json({ limit: '2mb' }));
  app.use(createDebugLog({ db, who, now }));
  const server = app.listen(0);
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (p, body, opts = {}) => fetch(base + p, { method: opts.method || 'POST', headers: Object.assign({ 'Content-Type': opts.type || 'application/json' }, opts.token ? { Authorization: 'Bearer ' + opts.token } : {}), body: opts.raw || JSON.stringify(body) });
  const queued = () => Object.values(db.store.debugLogs || {});

  // Turning it on.
  check('signed out: no key', (await post('/api/debug-log/key', {})).status === 401, '');
  check('not an approver: no key', (await post('/api/debug-log/key', {}, { token: 'stranger' })).status === 403, '');
  const unconfirmed = await post('/api/debug-log/key', {}, { token: 'unconfirmed' });
  check('an approver whose address isn’t confirmed: asked to confirm it', unconfirmed.status === 403 && (await unconfirmed.json()).verify === true, '');
  const on = await post('/api/debug-log/key', {}, { token: 'adam' });
  const { key, name } = await on.json();
  check('an approver gets a key', on.status === 200 && /^[A-Za-z0-9_-]{20,64}$/.test(key) && name === 'Adam', JSON.stringify({ status: on.status, key, name }));
  const stored = JSON.stringify(db.store.debugLogKeys || {});
  check('the key is stored only as its hash', !stored.includes(key) && Object.keys(db.store.debugLogKeys || {}).length === 1, stored.slice(0, 200));
  check('turning it on is noted in the log', queued().some((b) => b.who === 'adam' && /turned on/.test(b.entries[0].m)), JSON.stringify(queued()));

  // Sending.
  const before = queued().length;
  const ok = await post('/api/debug-log', { key, url: 'https://www.form-star.com/Pages/forms.html', entries: [
    { t: clock - 2000, k: 'page', p: 'abcde', m: 'https://www.form-star.com/Pages/forms.html' },
    { t: clock - 1000, k: 'error', p: 'abcde', m: 'Saving failed\nError: boom\n    at save (my-documents.js:200)' },
    { t: clock - 500, k: 'made-up', p: 'abcde', m: 'x'.repeat(MAX_TEXT + 500) },
  ] });
  const batch = queued()[before];
  check('a batch with a working key is queued', ok.status === 200 && queued().length === before + 1 && batch.who === 'adam' && batch.name === 'Adam' && batch.url === 'https://www.form-star.com/Pages/forms.html', JSON.stringify(batch).slice(0, 300));
  check('an unknown kind is kept as a log line, and a long one is cut', batch.entries[2].k === 'log' && batch.entries[2].m.length === MAX_TEXT, JSON.stringify(batch.entries[2]).slice(0, 80));
  const bad = await post('/api/debug-log', { key: 'x'.repeat(30), entries: [{ k: 'log', m: 'hi' }] });
  check('a batch without a working key: refused, and told to switch off', bad.status === 403 && (await bad.json()).off === true, bad.status);
  check('and nothing from it is queued', queued().length === before + 1, queued().length);
  const beacon = await post('/api/debug-log', null, { type: 'text/plain', raw: JSON.stringify({ key, entries: [{ t: clock, k: 'visibility', p: 'abcde', m: 'tab hidden' }] }) });
  check('a closing page’s last batch, sent as text/plain, is taken', beacon.status === 200 && queued().some((b) => b.entries.some((e) => e.m === 'tab hidden')), beacon.status);

  // A closing page's last entries come twice (as it closes, and from the tab's next page).
  const twice = { key, entries: [{ t: clock, k: 'log', p: 'qwert', i: 7, m: 'sent twice' }, { t: clock, k: 'log', p: 'qwert', i: 8, m: 'sent once' }] };
  const a1 = await (await post('/api/debug-log', twice)).json();
  const a2 = await (await post('/api/debug-log', { key, entries: twice.entries.slice(0, 1) })).json();
  check('an entry sent again (same page load and number) is taken once', a1.n === 2 && a2.n === 0 && queued().flatMap((b) => b.entries).filter((e) => e.m === 'sent twice').length === 1, JSON.stringify([a1, a2]));

  // The limit a minute.
  const many = Array.from({ length: 400 }, (_, i) => ({ t: clock, k: 'log', p: 'abcde', m: 'line ' + i }));
  let n = 0;
  for (let i = 0; i < Math.ceil(PER_MINUTE / 400) + 2; i++) n += (await (await post('/api/debug-log', { key, entries: many })).json()).n;
  const notes = queued().flatMap((b) => b.entries).filter((e) => e.k === 'note' && /dropped/.test(e.m));
  check('past ' + PER_MINUTE + ' a minute, the rest are dropped with a note', notes.length > 0 && n <= PER_MINUTE + notes.length, n + ' taken, ' + notes.length + ' notes');
  clock += 61e3;
  const next = await (await post('/api/debug-log', { key, entries: many.slice(0, 5) })).json();
  check('and the next minute takes them again', next.n === 5, JSON.stringify(next));

  // The file.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'debug-log-'));
  const file = path.join(dir, 'browser.log');
  const queuedBefore = queued().length;
  const written = await drainOnce({ db, file, pageSize: 3 });
  const text = fs.readFileSync(file, 'utf8');
  const lines = text.split('\n').filter(Boolean);
  check('every queued batch is written, then taken off the queue', written === queuedBefore && queued().length === 0, written + ' of ' + queuedBefore + ', ' + queued().length + ' left');
  const errorLine = lines.findIndex((l) => /  error +  Saving failed$/.test(l));
  check('one line per entry: when, who, page load, kind, message', /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3}  Adam  abcde  page +https:\/\/www\.form-star\.com\/Pages\/forms\.html$/m.test(text), lines.slice(0, 3).join(' | '));
  check('a message’s further lines are indented under it', errorLine >= 0 && /^ {40,}Error: boom$/.test(lines[errorLine + 1]) && /^ {40,} {4}at save/.test(lines[errorLine + 2]), lines.slice(errorLine, errorLine + 3).join(' | '));
  // Batches in the order the server took them in (turned on, then the page's batch, then the closing
  // page's), whatever the page's own clock said.
  const at = (re) => lines.findIndex((l) => re.test(l));
  check('batches are written in the order the server took them in', at(/turned on/) < at(/Saving failed/) && at(/Saving failed/) < at(/tab hidden/) && at(/tab hidden/) < at(/line 0$/), [at(/turned on/), at(/Saving failed/), at(/tab hidden/), at(/line 0$/)].join());
  check('formatBatch sorts a batch’s entries by time', formatBatch({ name: 'Rob', entries: [{ t: 2, k: 'log', p: 'b', m: 'second' }, { t: 1, k: 'log', p: 'a', m: 'first' }] }).split('\n')[0].endsWith('first'), '');

  // Turning it off.
  const off = await post('/api/debug-log/key', { key }, { method: 'DELETE' });
  check('turned off: the key is gone', off.status === 200 && Object.keys(db.store.debugLogKeys || {}).length === 0, JSON.stringify(db.store.debugLogKeys));
  const after = await post('/api/debug-log', { key, entries: [{ k: 'log', m: 'after' }] });
  check('and stops working at once', after.status === 403, after.status);
  check('turning it off is noted in the log', queued().some((b) => /turned off/.test(b.entries[0].m)), JSON.stringify(queued()));

  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? failed + ' failed' : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
