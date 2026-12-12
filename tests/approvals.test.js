#!/usr/bin/env node
/**
 * Form approvals on the server (website/approvals.js): the Test Suite, then Adam, then Rob, then Rich; an
 * approval is of one published version; the Test Suite's comes from the publish checks' record
 * (test-results/<folder>.json), never from a person; taking one back takes back the ones after it; nobody
 * but the approvers sees anything.
 * Runs the routes on a local port against an in-memory stand-in for Firestore and a temporary
 * public/Forms folder, so no real data or account is touched.
 *
 *   node tests/approvals.test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const { createApprovals } = require('../approvals');

let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed++; console.log((ok ? 'ok    ' : 'FAIL  ') + name + (ok ? '' : ': ' + detail)); };

// Firestore, in memory: collections of documents, get/set, and transactions.
function fakeDb() {
  const store = {};
  const ref = (col, id) => ({
    id, col,
    get: async () => ({ exists: !!(store[col] && store[col][id]), id, data: () => JSON.parse(JSON.stringify(store[col][id])) }),
    set: async (d) => { (store[col] = store[col] || {})[id] = JSON.parse(JSON.stringify(d)); },
  });
  return {
    store,
    collection: (col) => ({
      doc: (id) => ref(col, id),
      get: async () => ({ forEach: (f) => Object.keys(store[col] || {}).forEach((id) => f({ id, data: () => store[col][id] })) }),
    }),
    runTransaction: async (fn) => fn({ get: (r) => r.get(), set: (r, d) => { (store[r.col] = store[r.col] || {})[r.id] = JSON.parse(JSON.stringify(d)); } }),
  };
}

(async () => {
  const pub = fs.mkdtempSync(path.join(os.tmpdir(), 'approvals-'));
  const stamp = (folder, s) => { fs.mkdirSync(path.join(pub, 'Forms', folder), { recursive: true }); fs.writeFileSync(path.join(pub, 'Forms', folder, 'live-site.json'), JSON.stringify({ stamp: s })); };
  stamp('fee-waiver', 'v1');
  stamp('small-claims', 'v1');
  // What the publish pipeline writes when a version passes every check (tools/flowchart-edits/test-record.js).
  const results = path.join(pub, 'test-results');
  // A pass counts only with the saved real-life scenarios among its checks (December 10, 2026); pagesOnly writes one without.
  const passed = (folder, s, pagesOnly) => { fs.mkdirSync(results, { recursive: true }); fs.writeFileSync(path.join(results, folder + '.json'), JSON.stringify({ folder, stamp: s, passedAt: '2026-12-09T12:00:00.000Z', checks: [{ name: 'nav' }, { name: 'pages' }].concat(pagesOnly ? [] : [{ name: 'scenarios' }]) })); };
  passed('fee-waiver', 'v1');
  const db = fakeDb();
  const people = { adam: 'adam@example.test', rob: 'rob@example.test', rich: 'rich@example.test', eve: 'eve@example.test' };
  // The same accounts before their owners clicked the confirmation link.
  const unconfirmed = { 'rob-unconfirmed': people.rob, 'eve-unconfirmed': people.eve };
  const app = express();
  app.use(createApprovals({
    db, publicDir: pub, testResultsDir: results,
    verifyIdToken: async (t) => {
      if (people[t]) return { email: people[t], email_verified: true };
      if (unconfirmed[t]) return { email: unconfirmed[t], email_verified: false };
      throw new Error('bad token');
    },
    approversFromEnv: JSON.stringify([{ name: 'Adam', email: people.adam }, { name: 'Rob', email: people.rob }, { name: 'Rich', email: people.rich }]),
  }));
  const server = app.listen(0);
  const base = 'http://127.0.0.1:' + server.address().port + '/api/approvals';
  const call = async (who, body) => {
    const r = await fetch(base, { method: body ? 'POST' : 'GET', headers: Object.assign(who ? { Authorization: 'Bearer ' + who } : {}, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() };
  };
  const steps = (r) => r.body.form.steps.map((s) => s.key + (s.approved ? '+' : s.earlierVersion ? '~' : '-')).join(' ');

  check('no sign-in: refused', (await call(null)).status === 401, '');
  const eve = await call('eve');
  check('a signed-in non-approver sees nothing', eve.status === 403 && !eve.body.forms, JSON.stringify(eve.body));
  const ru = await call('rob-unconfirmed');
  check('an approver with an unconfirmed email is asked to confirm it, and sees nothing else', ru.status === 403 && ru.body.verify === true && /Confirm your email/.test(ru.body.error) && !ru.body.forms && !ru.body.approvers, JSON.stringify(ru.body));
  const ruPost = await call('rob-unconfirmed', { folder: 'fee-waiver', action: 'approve' });
  check('and can’t approve until it is confirmed', ruPost.status === 403 && ruPost.body.verify === true, JSON.stringify(ruPost.body));
  const eu = await call('eve-unconfirmed');
  check('a non-approver with an unconfirmed email isn’t told anything about approvals', eu.status === 403 && !eu.body.verify && /Only the form approvers/.test(eu.body.error), JSON.stringify(eu.body));
  const meOnly = await fetch(base + '?me=1', { headers: { Authorization: 'Bearer rob' } }).then(async (r) => ({ status: r.status, body: await r.json() }));
  check('?me=1 says only who is asking (for the flowchart editor)', meOnly.status === 200 && meOnly.body.me.name === 'Rob' && !meOnly.body.forms, JSON.stringify(meOnly.body));
  const g = await call('rob');
  check('an approver sees every published form, none approved by a person yet', g.status === 200 && g.body.me.name === 'Rob' && g.body.forms['fee-waiver'].count === 1 && Object.keys(g.body.forms).length === 2, JSON.stringify(g.body).slice(0, 200));
  const fw = g.body.forms['fee-waiver'];
  check('every chain has four steps: the Test Suite first, then Adam, Rob and Rich', fw.steps.map((x) => x.name).join() === 'Test Suite,Adam,Rob,Rich' && fw.steps[0].auto === true, JSON.stringify(fw.steps));
  check('a form whose version passed every check has the Test Suite\'s approval, with when and how many checks', fw.steps[0].approved && fw.steps[0].at === '2026-12-09T12:00:00.000Z' && fw.steps[0].checks === 3, JSON.stringify(fw.steps[0]));
  const sc = g.body.forms['small-claims'];
  check('a form with no test pass has none, and nothing after it counts', !sc.steps[0].approved && !sc.steps[0].earlierVersion && sc.count === 0, JSON.stringify(sc.steps[0]));
  const scEarly = await call('adam', { folder: 'small-claims', action: 'approve' });
  check('Adam can\'t approve a form before it passes the test suite', scEarly.status === 409 && /pass the test suite/.test(scEarly.body.error), JSON.stringify(scEarly.body));
  // Pages that pass every check but with no saved scenarios: not passed, and Adam waits (December 10, 2026: ADOPT-203).
  passed('small-claims', 'v1', true);
  const po = (await call('adam')).body.forms['small-claims'];
  check('pages that pass without saved scenarios don\'t pass the Test Suite', po && !po.steps[0].approved && po.steps[0].pagesOnly === true && po.count === 0, JSON.stringify(po && po.steps[0]));
  const poEarly = await call('adam', { folder: 'small-claims', action: 'approve' });
  check('and Adam can\'t approve it: its papers haven\'t been checked with scenarios', poEarly.status === 409 && /saved real-life scenarios/.test(poEarly.body.error), JSON.stringify(poEarly.body));
  fs.rmSync(path.join(results, 'small-claims.json'));
  // A pass written before a check was added (test-results/_suite.json lists every check today): it no longer counts.
  fs.writeFileSync(path.join(results, '_suite.json'), JSON.stringify({ always: ['nav', 'pages', 'content'] }));
  const oc = (await call('adam')).body.forms['fee-waiver'];
  check('a pass from before a check was added doesn\'t count', oc && !oc.steps[0].approved && oc.steps[0].olderChecks === true && oc.count === 0, JSON.stringify(oc && oc.steps[0]));
  const ocEarly = await call('adam', { folder: 'fee-waiver', action: 'approve' });
  check('and Adam waits until it passes the checks as they are now', ocEarly.status === 409 && /Checks were added since/.test(ocEarly.body.error), JSON.stringify(ocEarly.body));
  fs.writeFileSync(path.join(results, '_suite.json'), JSON.stringify({ always: ['nav', 'pages'] }));
  const fake = await call('adam', { folder: 'small-claims', action: 'approve', who: 'testsuite' });
  check('nobody can give the Test Suite\'s approval by hand', fake.status === 409 && !(db.store.formApprovals || {})['small-claims'], JSON.stringify(fake.body));
  const early = await call('rob', { folder: 'fee-waiver', action: 'approve' });
  check('Rob can’t approve before Adam', early.status === 409 && /Adam/.test(early.body.error), JSON.stringify(early.body));
  const a1 = await call('adam', { folder: 'fee-waiver', action: 'approve' });
  check('Adam approves first after the Test Suite', a1.status === 200 && steps(a1) === 'testsuite+ adam+ rob- rich-', JSON.stringify(a1.body));
  check('Adam can’t approve twice', (await call('adam', { folder: 'fee-waiver', action: 'approve' })).status === 409, '');
  check('Rich can’t skip Rob', (await call('rich', { folder: 'fee-waiver', action: 'approve' })).status === 409, '');
  const r1 = await call('rob', { folder: 'fee-waiver', action: 'approve' });
  const c1 = await call('rich', { folder: 'fee-waiver', action: 'approve' });
  check('then Rob, then Rich: approved by all four', r1.status === 200 && c1.status === 200 && c1.body.form.approved && c1.body.form.count === 4, JSON.stringify(c1.body));
  check('another form is untouched', (await call('adam')).body.forms['small-claims'].count === 0, '');

  stamp('fee-waiver', 'v2');   // republished
  const after = (await call('adam')).body.forms['fee-waiver'];
  check('republished: every approval, the Test Suite\'s too, was of an earlier version and counts for nothing', !after.approved && after.count === 0 && after.steps.every((s) => s.earlierVersion), JSON.stringify(after));
  const a2early = await call('adam', { folder: 'fee-waiver', action: 'approve' });
  check('Adam can\'t re-approve until the new version passes the test suite', a2early.status === 409 && /pass the test suite/.test(a2early.body.error), JSON.stringify(a2early.body));
  passed('fee-waiver', 'v2');   // the new version passed every check
  check('Rob can’t re-approve before Adam re-approves the new version', (await call('rob', { folder: 'fee-waiver', action: 'approve' })).status === 409, '');
  const a2 = await call('adam', { folder: 'fee-waiver', action: 'approve' });
  check('Adam approves the new version; Rob’s and Rich’s stay "earlier"', steps(a2) === 'testsuite+ adam+ rob~ rich~', steps(a2));
  const r2 = await call('rob', { folder: 'fee-waiver', action: 'approve' });
  check('Rob approves the new version', steps(r2) === 'testsuite+ adam+ rob+ rich~', steps(r2));

  const back = await call('adam', { folder: 'fee-waiver', action: 'revoke' });
  check('Adam takes his back: Rob’s and Rich’s go with it, the Test Suite\'s stays', back.status === 200 && steps(back) === 'testsuite+ adam- rob- rich-', steps(back));
  const hist = db.store.formApprovals['fee-waiver'].history;
  check('the history keeps every approve and take-back', hist.length === 6 && hist[5].action === 'revoke' && hist[5].removed.join() === 'adam,rob,rich', JSON.stringify(hist.slice(-1)));
  check('taking back what you never gave is refused', (await call('rich', { folder: 'fee-waiver', action: 'revoke' })).status === 409, '');
  check('a bad request is refused', (await call('adam', { folder: '../etc', action: 'approve' })).status === 400, '');
  check('an unpublished form is refused', (await call('adam', { folder: 'nothing-here', action: 'approve' })).status === 404, '');

  // An approval given before the Test Suite step existed, to a version that hasn't passed it: held.
  stamp('small-claims', 'v3');
  db.store.formApprovals['small-claims'] = { approvals: { adam: { at: '2026-12-01T10:00:00.000Z', stamp: 'v3', email: people.adam } }, history: [] };
  const held = (await call('rob')).body.forms['small-claims'].steps;
  check('an approval given before the test suite passed is held: kept, shown, not counted', !held[0].approved && held[1].held === true && !held[1].approved && !held[1].earlierVersion, JSON.stringify(held));
  passed('small-claims', 'v3');
  const counted = (await call('rob')).body.forms['small-claims'];
  check('and counts as soon as that version passes the test suite', counted.steps[1].approved && !counted.steps[1].held && counted.count === 2, JSON.stringify(counted.steps));

  // An approver can't be named so as to stand in for the Test Suite.
  const app2 = express();
  app2.use(createApprovals({ db, publicDir: pub, testResultsDir: results, verifyIdToken: async (t) => ({ email: people[t], email_verified: true }),
    approversFromEnv: JSON.stringify([{ key: 'testsuite', name: 'Test Suite', email: people.eve }, { name: 'Adam', email: people.adam }]) }));
  const server2 = app2.listen(0);
  const eve2 = await fetch('http://127.0.0.1:' + server2.address().port + '/api/approvals', { headers: { Authorization: 'Bearer eve' } });
  check('an approver listed as "testsuite" is dropped: they see nothing', eve2.status === 403, String(eve2.status));
  server2.close();

  server.close();
  fs.rmSync(pub, { recursive: true, force: true });
  console.log(failed ? failed + ' failed' : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
