#!/usr/bin/env node
/**
 * Form approvals on the server (website/approvals.js): Adam, then Rob, then Rich; an approval is of one
 * published version; taking one back takes back the ones after it; nobody but the approvers sees anything.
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
  const db = fakeDb();
  const people = { adam: 'adam@example.test', rob: 'rob@example.test', rich: 'rich@example.test', eve: 'eve@example.test' };
  // The same accounts before their owners clicked the confirmation link.
  const unconfirmed = { 'rob-unconfirmed': people.rob, 'eve-unconfirmed': people.eve };
  const app = express();
  app.use(createApprovals({
    db, publicDir: pub,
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
  check('an approver sees every published form, none approved yet', g.status === 200 && g.body.me.name === 'Rob' && g.body.forms['fee-waiver'].count === 0 && Object.keys(g.body.forms).length === 2, JSON.stringify(g.body).slice(0, 200));
  const early = await call('rob', { folder: 'fee-waiver', action: 'approve' });
  check('Rob can’t approve before Adam', early.status === 409 && /Adam/.test(early.body.error), JSON.stringify(early.body));
  const a1 = await call('adam', { folder: 'fee-waiver', action: 'approve' });
  check('Adam approves first', a1.status === 200 && steps(a1) === 'adam+ rob- rich-', JSON.stringify(a1.body));
  check('Adam can’t approve twice', (await call('adam', { folder: 'fee-waiver', action: 'approve' })).status === 409, '');
  check('Rich can’t skip Rob', (await call('rich', { folder: 'fee-waiver', action: 'approve' })).status === 409, '');
  const r1 = await call('rob', { folder: 'fee-waiver', action: 'approve' });
  const c1 = await call('rich', { folder: 'fee-waiver', action: 'approve' });
  check('then Rob, then Rich: approved by all three', r1.status === 200 && c1.status === 200 && c1.body.form.approved && c1.body.form.count === 3, JSON.stringify(c1.body));
  check('another form is untouched', (await call('adam')).body.forms['small-claims'].count === 0, '');

  stamp('fee-waiver', 'v2');   // republished
  const after = (await call('adam')).body.forms['fee-waiver'];
  check('republished: the approvals were of an earlier version and count for nothing', !after.approved && after.count === 0 && after.steps.every((s) => s.earlierVersion), JSON.stringify(after));
  check('Rob can’t re-approve before Adam re-approves the new version', (await call('rob', { folder: 'fee-waiver', action: 'approve' })).status === 409, '');
  const a2 = await call('adam', { folder: 'fee-waiver', action: 'approve' });
  check('Adam approves the new version; Rob’s and Rich’s stay "earlier"', steps(a2) === 'adam+ rob~ rich~', steps(a2));
  const r2 = await call('rob', { folder: 'fee-waiver', action: 'approve' });
  check('Rob approves the new version', steps(r2) === 'adam+ rob+ rich~', steps(r2));

  const back = await call('adam', { folder: 'fee-waiver', action: 'revoke' });
  check('Adam takes his back: Rob’s and Rich’s go with it', back.status === 200 && steps(back) === 'adam- rob- rich-', steps(back));
  const hist = db.store.formApprovals['fee-waiver'].history;
  check('the history keeps every approve and take-back', hist.length === 6 && hist[5].action === 'revoke' && hist[5].removed.join() === 'adam,rob,rich', JSON.stringify(hist.slice(-1)));
  check('taking back what you never gave is refused', (await call('rich', { folder: 'fee-waiver', action: 'revoke' })).status === 409, '');
  check('a bad request is refused', (await call('adam', { folder: '../etc', action: 'approve' })).status === 400, '');
  check('an unpublished form is refused', (await call('adam', { folder: 'nothing-here', action: 'approve' })).status === 404, '');

  server.close();
  fs.rmSync(pub, { recursive: true, force: true });
  console.log(failed ? failed + ' failed' : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
