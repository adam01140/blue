/**
 * Form approvals: every published interview is approved by three people, in order (Adam, then Rob,
 * then Rich; owner's request, November 25, 2026). Each approver sees on every form card in the
 * catalog where its approval stands (public/js/approvals.js), approves when it's their turn, and can
 * take their approval back.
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

function createApprovals({ db, verifyIdToken, publicDir, now = () => new Date(), approversFromEnv = process.env.FORM_APPROVERS }) {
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
      .map((a, i) => ({ key: String(a.key || a.name || 'approver' + (i + 1)).toLowerCase().replace(/[^a-z0-9]+/g, ''), name: String(a.name || a.key), email: String(a.email).trim().toLowerCase() }));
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

  // A form's state for the page: each approver's approval and whether it's of the current version.
  function view(folder, data, order) {
    const stamp = stampOf(folder);
    const given = (data && data.approvals) || {};
    let chainOk = true;
    const steps = order.map((a) => {
      const g = given[a.key] || null;
      const current = !!(g && stamp && g.stamp === stamp);
      const valid = chainOk && current;
      if (!valid) chainOk = false;
      return { key: a.key, name: a.name, approved: valid, at: g ? g.at : null, earlierVersion: !!(g && !current) };
    });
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
        if (action === 'approve') {
          if (state.steps[mine].approved) return { error: 'You have already approved this version.', code: 409 };
          const waiting = state.steps.slice(0, mine).find((s) => !s.approved);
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
