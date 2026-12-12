/**
 * Form approvals: every published interview is approved by three people, in order (Adam, then Rob,
 * then Rich; owner's request, November 25, 2026). Each approver sees on every form card in the
 * catalog where its approval stands (public/js/approvals.js), approves when it's their turn, and can
 * take their approval back.
 *
 * Before the three comes the Test Suite (owner's request, December 9, 2026): a form is ready for
 * Adam, Rob and Rich once its published version has passed every publish check, its saved real-life
 * scenarios among them (December 10, 2026: pages that pass without scenarios are "pagesOnly", not passed;
 * see view()). The publish pipeline (tools/flowchart-edits/pipeline.js) writes test-results/<folder>.json
 * beside public/ when a version passes them all, with that version's stamp and the checks it ran; the step
 * is approved while that stamp is the one live and the checks included the scenarios.
 * Nobody gives or takes back the Test Suite's approval by hand: republishing gives it again or not.
 *
 * Rules, all enforced here on the server:
 *   - Who is an approver: the Firestore doc config/formApprovers, { order: [{ key, name, email }] }
 *     in approval order (the env FORM_APPROVERS, the same list as JSON, overrides it). Approvers are
 *     known by the email of their FormStar account, proved by a Firebase ID token on every request.
 *     Nobody else gets anything: not the list, not the state of any form. An approver whose email
 *     address isn't confirmed yet gets only that: confirm it first (the page sends the link).
 *   - An approval is of one published version: the interview's stamp in
 *     public/Forms/<folder>/live-site.json. Republishing a form (a new stamp) leaves its approvals
 *     standing as "an earlier version", which count for nothing until given again.
 *   - In order: an approver can approve a form only once everyone before them has approved its
 *     current version.
 *   - Revoking: an approver takes back their own approval, and the approvals after theirs go with
 *     it (they were given on top of it). Every approve and revoke is kept in the form's history.
 * Stored in Firestore formApprovals/<folder> through the Admin SDK; client rules give no access.
 * Tested by website/tests/approvals.test.js.
 */
const fs = require('fs');
const path = require('path');
const express = require('express');

const FOLDER = /^[A-Za-z0-9_-]{1,120}$/;

// The first step of every chain: the publish checks, not a person (see the top of this file).
const TEST_STEP = { key: 'testsuite', name: 'Test Suite' };

function createApprovals({ db, verifyIdToken, publicDir, testResultsDir = path.join(publicDir, '..', 'test-results'), now = () => new Date(), approversFromEnv = process.env.FORM_APPROVERS }) {
  const router = express.Router();

  async function approvers() {
    if (approversFromEnv) {
      try { return clean(JSON.parse(approversFromEnv)); } catch (e) { return []; }
    }
    const snap = await db.collection('config').doc('formApprovers').get();
    return clean(snap.exists ? (snap.data().order || []) : []);
  }
  function clean(list) {
    return (Array.isArray(list) ? list : []).filter((a) => a && a.email)
      .map((a, i) => ({ key: String(a.key || a.name || 'approver' + (i + 1)).toLowerCase().replace(/[^a-z0-9]+/g, ''), name: String(a.name || a.key), email: String(a.email).trim().toLowerCase() }))
      .filter((a) => a.key !== TEST_STEP.key);
  }
  // The publish checks' last pass of a form: { stamp, passedAt, checks: [{ name, label }] }, or null.
  function testsOf(folder) {
    try {
      const t = JSON.parse(fs.readFileSync(path.join(testResultsDir, folder + '.json'), 'utf8'));
      return t && t.stamp ? t : null;
    } catch (e) { return null; }
  }
  // The checks every form runs today: { always: [names] } (tools/flowchart-edits/test-record.js writeSuite), or null.
  function suiteNow() {
    try {
      const t = JSON.parse(fs.readFileSync(path.join(testResultsDir, '_suite.json'), 'utf8'));
      return Array.isArray(t.always) && t.always.length ? t.always : null;
    } catch (e) { return null; }
  }
  function stampOf(folder) {
    try { return JSON.parse(fs.readFileSync(path.join(publicDir, 'Forms', folder, 'live-site.json'), 'utf8')).stamp || null; } catch (e) { return null; }
  }
  function liveFolders() {
    try {
      return fs.readdirSync(path.join(publicDir, 'Forms')).filter((f) => FOLDER.test(f) && fs.existsSync(path.join(publicDir, 'Forms', f, 'live-site.json')));
    } catch (e) { return []; }
  }

  // Who is asking: an approver, by the verified email on their ID token.
  async function who(req) {
    const m = /^Bearer (.+)$/.exec(req.get('authorization') || '');
    if (!m) return { status: 401 };
    let token;
    try { token = await verifyIdToken(m[1]); } catch (e) { return { status: 401 }; }
    const email = String(token.email || '').toLowerCase();
    if (!email) return { status: 403 };
    const order = await approvers();
    const me = order.find((a) => a.email === email);
    if (!me) return { status: 403 };
    // An approver's account whose email was never confirmed: anyone can type any address at sign-up,
    // so the address isn't proof until its owner clicks the link. The page offers to send it
    // (public/js/approvals.js); only an approver's own address hears that it's the one thing missing.
    if (token.email_verified !== true) return { status: 403, verify: true };
    return { me, order };
  }
  function refuse(res, w, doing) {
    if (w.status === 401) return res.status(401).json({ error: 'Sign in first.' });
    if (w.verify) return res.status(403).json({ error: 'Confirm your email address to ' + doing + '.', verify: true });
    return res.status(403).json({ error: 'Only the form approvers can ' + doing + '.' });
  }

  // A form's state for the page: the Test Suite's pass, then each approver's approval, and whether
  // each is of the current version.
  function view(folder, data, order) {
    const stamp = stampOf(folder);
    const given = (data && data.approvals) || {};
    const tests = testsOf(folder);
    const testsCurrent = !!(tests && stamp && tests.stamp === stamp);
    // The step passes only when the version's checks included its saved real-life scenarios: made-up people
    // filling it in, with their papers held to what each should get (owner, December 10, 2026). On Dec 9 the
    // step passed any version whose pages passed the checks, and an outside read of ADOPT-203, one of 30 forms
    // listed as ready for Adam, found 12 content problems none of those checks read for. Only 3 forms had
    // scenarios then. A version whose pages pass without them is "pagesOnly": it waits for its scenarios.
    const ran = new Set(((tests && tests.checks) || []).map((c) => c && c.name));
    const ranScenarios = ran.has('scenarios');
    // And every check the suite has today (test-results/_suite.json, which the pipeline keeps): a pass written before
    // a check was added didn't run it ("olderChecks"), and counts again when the form is republished.
    const suite = suiteNow();
    const ranAll = !suite || suite.every((n) => ran.has(n));
    const passed = testsCurrent && ranScenarios && ranAll;
    const testStep = { key: TEST_STEP.key, name: TEST_STEP.name, auto: true, approved: passed, pagesOnly: testsCurrent && !ranScenarios, olderChecks: testsCurrent && ranScenarios && !ranAll,
      at: tests ? tests.passedAt || null : null, earlierVersion: !!(tests && !testsCurrent), checks: testsCurrent ? (tests.checks || []).length : 0 };
    let chainOk = passed;
    const people = order.map((a) => {
      const g = given[a.key] || null;
      const current = !!(g && stamp && g.stamp === stamp);
      const valid = chainOk && current;
      if (!valid) chainOk = false;
      // held: given to this version, but a step before it isn't done (an approval given before the
      // Test Suite step existed, on a version that hasn't passed it): it counts once that step is.
      return { key: a.key, name: a.name, approved: valid, at: g ? g.at : null, earlierVersion: !!(g && !current), held: current && !valid };
    });
    const steps = [testStep].concat(people);
    return { folder, stamp, steps, approved: steps.length > 0 && steps.every((s) => s.approved), count: steps.filter((s) => s.approved).length };
  }

  router.get('/api/approvals', async (req, res) => {
    const w = await who(req);
    if (w.status) return refuse(res, w, 'see approvals');
    // ?me=1: only who is asking. The flowchart editor's saves (tools/flowchart-edits/routes.js) ask
    // this server who signed in, so the same three people, proved the same way, can edit.
    if (req.query.me) return res.set('Cache-Control', 'no-store').json({ me: { key: w.me.key, name: w.me.name } });
    const snaps = await db.collection('formApprovals').get();
    const stored = {};
    snaps.forEach((d) => { stored[d.id] = d.data(); });
    const forms = {};
    liveFolders().forEach((f) => { forms[f] = view(f, stored[f], w.order); });
    res.set('Cache-Control', 'no-store').json({ me: { key: w.me.key, name: w.me.name }, approvers: w.order.map((a) => ({ key: a.key, name: a.name })), forms });
  });

  router.post('/api/approvals', express.json({ limit: '4kb' }), async (req, res) => {
    const w = await who(req);
    if (w.status) return refuse(res, w, 'approve forms');
    const folder = String((req.body || {}).folder || '');
    const action = String((req.body || {}).action || '');
    if (!FOLDER.test(folder) || !['approve', 'revoke'].includes(action)) return res.status(400).json({ error: 'Bad request.' });
    const stamp = stampOf(folder);
    if (!stamp) return res.status(404).json({ error: 'No published form by that name.' });
    const ref = db.collection('formApprovals').doc(folder);
    const at = now().toISOString();
    try {
      const result = await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const data = snap.exists ? snap.data() : {};
        const approvals = Object.assign({}, data.approvals || {});
        const history = Array.isArray(data.history) ? data.history.slice(-199) : [];
        const mine = w.order.findIndex((a) => a.key === w.me.key);
        const state = view(folder, { approvals }, w.order);
        const at0 = state.steps.findIndex((s) => s.key === w.me.key);   // the Test Suite comes first
        if (action === 'approve') {
          if (state.steps[at0].approved) return { error: 'You have already approved this version.', code: 409 };
          const waiting = state.steps.slice(0, at0).find((s) => !s.approved);
          if (waiting && waiting.auto) return { error: waiting.pagesOnly ? 'This version\'s pages pass every check, but its papers haven\'t been checked with saved real-life scenarios yet.' : waiting.olderChecks ? 'This version passed the checks as they were then. Checks were added since, and it needs to pass them.' : 'Waiting for this version to pass the test suite first.', code: 409 };
          if (waiting) return { error: 'Waiting for ' + waiting.name + ' to approve first.', code: 409 };
          approvals[w.me.key] = { at, stamp, email: w.me.email };
          history.push({ at, who: w.me.key, action: 'approve', stamp });
        } else {
          if (!approvals[w.me.key]) return { error: 'You haven’t approved this form.', code: 409 };
          const removed = w.order.slice(mine).map((a) => a.key).filter((k) => approvals[k]);
          removed.forEach((k) => { delete approvals[k]; });
          history.push({ at, who: w.me.key, action: 'revoke', stamp, removed });
        }
        tx.set(ref, { approvals, history, updatedAt: at });
        return { form: view(folder, { approvals }, w.order) };
      });
      if (result.error) return res.status(result.code).json({ error: result.error });
      res.json(result);
    } catch (e) {
      console.error('approvals', e);
      res.status(500).json({ error: 'Could not save that just now. Try again.' });
    }
  });

  // Who is asking, for the other approver-only routes (debug-log.js).
  router.who = who;
  return router;
}

module.exports = { createApprovals };
