#!/usr/bin/env node
/**
 * Approval notes on the server (website/approval-notes.js, December 23, 2026), with Firestore in memory and the
 * repository's notes folder in a temporary folder:
 *   - only a signed-in approver with a confirmed email reads or writes, and only their own notes;
 *   - on the Mac (the repository's folder exists) a note is a file, notes/approval-notes/<folder>/<approver>.json; on
 *     the website (no folder) a Firestore document;
 *   - what is saved is cut down to the editor's formatting (no script, no event attribute, no javascript: link, no
 *     style the bar doesn't make), and its words are kept;
 *   - a save from a copy opened before another save is refused (409) with the other copy, and nothing is lost;
 *   - opening a note on the Mac brings in a newer copy saved on the website;
 *   - sync(): push sends the repository's newer notes to Firestore, pull brings Firestore's into the repository,
 *     a note changed in both places keeps both (the newer first), and Firestore keeps the version a sync replaced;
 *     a second sync changes nothing.
 *
 *   node tests/approval-notes.test.js
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const { createApprovalNotes, sync, clean, merge } = require('../approval-notes');

let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed++; console.log((ok ? 'ok    ' : 'FAIL  ') + name + (ok ? '' : ': ' + detail)); };

// Firestore, in memory, with subcollections (history).
function fakeDb() {
  const store = {};
  const ref = (col, id) => ({
    id, col,
    get: async () => ({ exists: !!(store[col] && store[col][id]), id, data: () => JSON.parse(JSON.stringify(store[col][id])) }),
    set: async (d) => { (store[col] = store[col] || {})[id] = JSON.parse(JSON.stringify(d)); },
    collection: (sub) => ({ doc: (sid) => ref(col + '/' + id + '/' + sub, sid) }),
  });
  return {
    store,
    collection: (col) => ({
      doc: (id) => ref(col, id),
      get: async () => ({ forEach: (f) => Object.keys(store[col] || {}).forEach((id) => f({ id, data: () => JSON.parse(JSON.stringify(store[col][id])) })) }),
    }),
  };
}
const people = { adam: { key: 'adam', name: 'Adam' }, rob: { key: 'rob', name: 'Rob' } };
const who = async (req) => {
  const m = /^Bearer (.+)$/.exec(req.get('authorization') || '');
  if (!m) return { status: 401 };
  if (m[1] === 'rob-unconfirmed') return { status: 403, verify: true };
  if (!people[m[1]]) return { status: 403 };
  return { me: people[m[1]], order: [{ key: 'adam', name: 'Adam' }, { key: 'rob', name: 'Rob' }, { key: 'rich', name: 'Rich' }] };
};
let clock = Date.parse('2026-12-23T18:00:00Z');
const now = () => new Date(clock += 60000);

async function serve(opts) {
  const app = express();
  app.use(createApprovalNotes(Object.assign({ who, now }, opts)));
  const server = app.listen(0);
  const base = 'http://127.0.0.1:' + server.address().port + '/api/approval-notes/';
  const call = async (token, folder, body, method) => {
    const r = await fetch(base + folder, { method: method || (body ? 'PUT' : 'GET'), headers: Object.assign(token ? { Authorization: 'Bearer ' + token } : {}, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  return { server, call };
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-notes-'));
  const dir = path.join(tmp, 'notes', 'approval-notes');
  fs.mkdirSync(dir, { recursive: true });
  const db = fakeDb();
  try {
    // ---- The Mac: the repository's folder.
    const mac = await serve({ db, dir });
    check('no sign-in: refused', (await mac.call(null, 'fee-waiver')).status === 401, '');
    check('a signed-in person who isn\'t an approver: refused', (await mac.call('eve', 'fee-waiver')).status === 403, '');
    const ru = await mac.call('rob-unconfirmed', 'fee-waiver');
    check('an approver with an unconfirmed email is asked to confirm it', ru.status === 403 && ru.body.verify === true, JSON.stringify(ru.body));
    check('a folder name that isn\'t one: refused', (await mac.call('adam', '..%2F..%2Fetc')).status === 400 || (await mac.call('adam', 'a.b')).status === 400, '');
    const empty = await mac.call('adam', 'fee-waiver');
    check('on the Mac the store is the repository; nothing written yet', empty.status === 200 && empty.body.store === 'repo' && empty.body.html === '' && empty.body.words === false, JSON.stringify(empty.body));
    const html = '<h2>Checked</h2><p><b>Bold</b>, <i>italic</i>, <u>under</u>, <s>gone</s> <font face="Georgia" size="5">big</font> '
      + '<span style="background-color: rgb(255, 243, 163); position: fixed">marked</span></p><ul><li>one</li><li onclick="x()">two</li></ul>'
      + '<p><a href="javascript:alert(1)">bad</a> <a href="https://www.courts.ca.gov/documents/fw001.pdf">FW-001</a></p><script>alert(1)</script><img src=x onerror=alert(1)>';
    const saved = await mac.call('adam', 'fee-waiver', { html, base: null });
    const file = path.join(dir, 'fee-waiver', 'adam.json');
    const onDisk = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
    check('a save on the Mac is a file in the repository', saved.status === 200 && !!onDisk && onDisk.folder === 'fee-waiver' && onDisk.approver === 'adam' && onDisk.updatedBy === 'Adam' && !db.store.approvalNotes, JSON.stringify({ saved: saved.body, onDisk }));
    const h = onDisk ? onDisk.html : '';
    check('the editor\'s formatting is kept (heading, bold, italic, underline, strike, font, size, highlight, list, link)',
      /<h2>Checked<\/h2>/.test(h) && /<b>Bold<\/b>/.test(h) && /<i>italic<\/i>/.test(h) && /<u>under<\/u>/.test(h) && /<s>gone<\/s>/.test(h)
      && /<font face="Georgia" size="5">big<\/font>/.test(h) && /<span style="background-color: rgb\(255, 243, 163\)">marked<\/span>/.test(h)
      && /<ul><li>one<\/li><li>two<\/li><\/ul>/.test(h) && /<a href="https:\/\/www\.courts\.ca\.gov\/documents\/fw001\.pdf" target="_blank" rel="noopener noreferrer">FW-001<\/a>/.test(h), h);
    check('no script, event attribute, javascript: link, image or style the bar doesn\'t make', !/script|onerror|onclick|javascript:|<img|position/i.test(h) && /<a>bad<\/a>/.test(h), h);
    check('cleaning closes what it opened and escapes stray text', clean('<b>x<i>y</b> 1 < 2 & <p>z') === '<b>x<i>y</i></b> 1 &lt; 2 &amp; <p>z</p>', clean('<b>x<i>y</b> 1 < 2 & <p>z'));
    const robs = await mac.call('rob', 'fee-waiver');
    check('an approver\'s own note is theirs alone (Rob has written none here)', robs.status === 200 && robs.body.html === '', JSON.stringify(robs.body));
    // Every approver's note on the form (December 24, 2026): in order, each there even when empty, only one's own marked.
    await mac.call('rob', 'fee-waiver', { html: '<p>Rob checked page 2</p>', base: null });
    const all = await mac.call('rob', 'fee-waiver?all=1');
    const row = (k) => ((all.body.notes || []).find((n) => n.approver === k) || {});
    check('?all=1: Adam\'s, Rob\'s and Rich\'s notes, in order, Rich\'s empty, only the asker\'s marked as theirs',
      all.status === 200 && JSON.stringify((all.body.notes || []).map((n) => n.name)) === '["Adam","Rob","Rich"]' && all.body.me === 'rob'
      && /Bold/.test(row('adam').html) && row('adam').mine === false && row('rob').html === '<p>Rob checked page 2</p>' && row('rob').mine === true
      && row('rich').html === '' && row('rich').words === false && row('rich').mine === false, JSON.stringify(all.body).slice(0, 400));
    const nosy = await mac.call('rob', 'fee-waiver?all=1');
    check('?all=1 is for approvers only', (await mac.call('eve', 'fee-waiver?all=1')).status === 403 && (await mac.call(null, 'fee-waiver?all=1')).status === 401 && nosy.status === 200, '');
    const adamFile = JSON.parse(fs.readFileSync(path.join(dir, 'fee-waiver', 'adam.json'), 'utf8'));
    await mac.call('rob', 'fee-waiver', { html: '<p>overwrite</p>', base: null });
    check('a save writes only the saver\'s own note (Rob\'s save leaves Adam\'s as it was)', JSON.parse(fs.readFileSync(path.join(dir, 'fee-waiver', 'adam.json'), 'utf8')).html === adamFile.html, 'Adam\'s changed');
    const again = await mac.call('adam', 'fee-waiver');
    check('read back as saved, with when and who', again.body.html === h && again.body.updatedAt === saved.body.updatedAt && again.body.updatedBy === 'Adam' && again.body.words === true, JSON.stringify(again.body));
    const stale = await mac.call('adam', 'fee-waiver', { html: '<p>from an old tab</p>', base: '2026-01-01T00:00:00.000Z' });
    check('a save from a copy opened before another save is refused, with the other copy', stale.status === 409 && stale.body.html === h, JSON.stringify(stale.body).slice(0, 200));
    check('and nothing is lost', JSON.parse(fs.readFileSync(file, 'utf8')).html === h, 'overwritten');
    const second = await mac.call('adam', 'fee-waiver', { html: '<p>Second save</p>', base: again.body.updatedAt });
    check('a save from the latest copy goes through', second.status === 200 && JSON.parse(fs.readFileSync(file, 'utf8')).html === '<p>Second save</p>', JSON.stringify(second.body));
    mac.server.close();

    // ---- The website: no repository folder, Firestore.
    const web = await serve({ db, dir: path.join(tmp, 'no-such-folder') });
    const w0 = await web.call('adam', 'small-claims');
    check('on the website the store is Firestore', w0.body.store === 'firestore', JSON.stringify(w0.body));
    const w1 = await web.call('adam', 'small-claims', { html: '<p>Written on the website</p>', base: null });
    const doc = (db.store.approvalNotes || {})['small-claims__adam'];
    check('a save on the website is a Firestore document, approvalNotes/<folder>__<approver>', w1.status === 200 && !!doc && doc.html === '<p>Written on the website</p>' && !fs.existsSync(path.join(dir, 'small-claims')), JSON.stringify(doc));

    // An edit on the website to a note the Mac has: opening it on the Mac brings the newer copy in (no git pull).
    db.store.approvalNotes['fee-waiver__adam'] = Object.assign({}, JSON.parse(fs.readFileSync(file, 'utf8')));
    db.store.approvalNotes['fee-waiver__adam'].syncedAt = db.store.approvalNotes['fee-waiver__adam'].updatedAt;
    fs.writeFileSync(file, JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(file, 'utf8')), { syncedAt: JSON.parse(fs.readFileSync(file, 'utf8')).updatedAt })));
    const wEdit = await web.call('adam', 'fee-waiver', { html: '<p>Edited on my phone</p>', base: db.store.approvalNotes['fee-waiver__adam'].updatedAt });
    web.server.close();
    const mac2 = await serve({ db, dir });
    const pulled = await mac2.call('adam', 'fee-waiver');
    check('opening a note on the Mac brings in the newer copy saved on the website, into the repository file',
      wEdit.status === 200 && pulled.body.html === '<p>Edited on my phone</p>' && JSON.parse(fs.readFileSync(file, 'utf8')).html === '<p>Edited on my phone</p>', JSON.stringify(pulled.body));
    mac2.server.close();

    // ---- sync(): push, pull, both changed, and nothing to do the second time.
    const put = (folder, key, n) => { fs.mkdirSync(path.join(dir, folder), { recursive: true }); fs.writeFileSync(path.join(dir, folder, key + '.json'), JSON.stringify(Object.assign({ folder, approver: key, updatedBy: 'Adam' }, n))); };
    const read = (folder, key) => JSON.parse(fs.readFileSync(path.join(dir, folder, key + '.json'), 'utf8'));
    put('divorce', 'adam', { html: '<p>Written on the Mac</p>', updatedAt: '2026-12-23T19:00:00.000Z', syncedAt: null });
    const pushed = await sync({ db, dir, direction: 'push' });
    const fd = db.store.approvalNotes['divorce__adam'];
    check('push: a note written on the Mac goes to Firestore, and both agree on it', pushed.some((l) => /divorce\/adam: to Firestore/.test(l)) && fd && fd.html === '<p>Written on the Mac</p>' && fd.syncedAt === fd.updatedAt, JSON.stringify({ pushed, fd }));
    const pulledAll = await sync({ db, dir, direction: 'pull' });
    check('pull: the note written on the website comes into the repository', pulledAll.some((l) => /small-claims\/adam: to the repository/.test(l)) && read('small-claims', 'adam').html === '<p>Written on the website</p>', JSON.stringify(pulledAll));
    // Changed in both places since they agreed.
    const agreed = read('divorce', 'adam');
    put('divorce', 'adam', Object.assign({}, agreed, { html: '<p>Mac edit</p>', updatedAt: '2026-12-23T20:00:00.000Z' }));
    db.store.approvalNotes['divorce__adam'] = Object.assign({}, agreed, { html: '<p>Website edit</p>', updatedAt: '2026-12-23T20:30:00.000Z' });
    const oneWay = await sync({ db, dir, direction: 'push' });
    check('changed in both places: a one-way sync leaves it for a sync both ways', oneWay.some((l) => /changed in both places; run notes-sync\.js both/.test(l)) && read('divorce', 'adam').html === '<p>Mac edit</p>', JSON.stringify(oneWay));
    const both = await sync({ db, dir, direction: 'both' });
    const r = read('divorce', 'adam'), f = db.store.approvalNotes['divorce__adam'];
    check('changed in both places: both kept, the newer first, under a line saying where the other was written',
      both.some((l) => /divorce\/adam: both kept/.test(l)) && r.html === f.html && /^<p>Website edit<\/p><hr><p><b>Also written on this Mac \(2026-12-23 20:00 UTC\):<\/b><\/p><p>Mac edit<\/p>$/.test(r.html), r.html);
    const hist = Object.keys(db.store).find((k) => /^approvalNotes\/divorce__adam\/history$/.test(k));
    check('Firestore keeps the version a sync replaced (history)', !!hist && Object.values(db.store[hist]).some((v) => v.html === '<p>Website edit</p>'), JSON.stringify(Object.keys(db.store)));
    const nothing = await sync({ db, dir, direction: 'both' });
    check('a second sync changes nothing', nothing.length === 0, JSON.stringify(nothing));
    // A one-way sync records the agreed version on one side only (push doesn't write the repository, pull doesn't
    // write Firestore). An edit made later on the other side alone is still that side's alone: the old copy is not
    // pasted under it as "Also written on..." (found Dec 23, 2026, writing the fee waiver audit's notes).
    put('custody', 'adam', { html: '<p>From the Mac</p>', updatedAt: '2026-12-23T21:00:00.000Z', syncedAt: null });
    await sync({ db, dir, direction: 'push' });
    db.store.approvalNotes['custody__adam'] = Object.assign({}, db.store.approvalNotes['custody__adam'], { html: '<p>Adam on the website</p>', updatedAt: '2026-12-23T21:30:00.000Z' });
    const webEdit = await sync({ db, dir, direction: 'pull' });
    check('pushed, then edited only on the website: a pull takes that edit alone', read('custody', 'adam').html === '<p>Adam on the website</p>' && webEdit.some((l) => /custody\/adam: to the repository/.test(l)), JSON.stringify({ webEdit, html: read('custody', 'adam').html }));
    db.store.approvalNotes['probate__adam'] = { folder: 'probate', approver: 'adam', html: '<p>From the website</p>', updatedAt: '2026-12-23T22:00:00.000Z', updatedBy: 'Adam', syncedAt: null };
    await sync({ db, dir, direction: 'pull' });
    put('probate', 'adam', Object.assign({}, read('probate', 'adam'), { html: '<p>Mac edit</p>', updatedAt: '2026-12-23T22:30:00.000Z' }));
    const macEdit = await sync({ db, dir, direction: 'push' });
    check('pulled, then edited only on the Mac: a push takes that edit alone', db.store.approvalNotes['probate__adam'].html === '<p>Mac edit</p>' && macEdit.some((l) => /probate\/adam: to Firestore/.test(l)), JSON.stringify({ macEdit, html: db.store.approvalNotes['probate__adam'].html }));
    put('custody', 'adam', Object.assign({}, read('custody', 'adam'), { syncedAt: null }));   // the same words, never marked agreed
    db.store.approvalNotes['custody__adam'] = Object.assign({}, read('custody', 'adam'));
    const marked = await sync({ db, dir, direction: 'both' });
    check('the same note in both places, not marked agreed: a sync both ways marks it, and the next changes nothing',
      read('custody', 'adam').syncedAt === read('custody', 'adam').updatedAt && db.store.approvalNotes['custody__adam'].syncedAt === read('custody', 'adam').updatedAt
      && marked.some((l) => /custody\/adam: marked as synced/.test(l)) && (await sync({ db, dir, direction: 'both' })).length === 0, JSON.stringify(marked));
    // December 30, 2026: a script wrote a status block into a repository note and set syncedAt to its own save time. Both
    // sides then claimed an agreement the other didn't know, and the sync pasted the whole note twice. The later save wins.
    put('marked', 'adam', { html: '<p>Agreed</p>', updatedAt: '2026-12-30T21:00:00.000Z', syncedAt: '2026-12-30T21:00:00.000Z' });
    db.store.approvalNotes['marked__adam'] = Object.assign({}, read('marked', 'adam'));
    put('marked', 'adam', Object.assign({}, read('marked', 'adam'), { html: '<h2>Status</h2><p>Agreed</p>', updatedAt: '2026-12-31T04:00:00.000Z', syncedAt: '2026-12-31T04:00:00.000Z' }));
    const scripted = await sync({ db, dir, direction: 'both' });
    check('saved by a script that marked it synced at its own save time: the later save alone, nothing pasted twice',
      read('marked', 'adam').html === '<h2>Status</h2><p>Agreed</p>' && db.store.approvalNotes['marked__adam'].html === '<h2>Status</h2><p>Agreed</p>'
      && scripted.some((l) => /marked\/adam: to Firestore/.test(l)) && (await sync({ db, dir, direction: 'both' })).length === 0, JSON.stringify({ scripted, html: db.store.approvalNotes['marked__adam'].html }));
    check('merge: a note only one side has is that side\'s', merge(null, { html: 'x', updatedAt: 't' }, { a: 'a', b: 'b' }).from === 'b' && merge({ html: 'y', updatedAt: 't' }, null, { a: 'a', b: 'b' }).from === 'a', 'wrong');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  console.log(failed ? failed + ' failed' : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
