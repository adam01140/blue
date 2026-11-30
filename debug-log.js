/**
 * The debug log (owner's request, November 29, 2026: "debugging console logs that are recorded in a log
 * file so as I do stuff you can debug better").
 *
 * A browser an approver has switched it on in (the Approvals panel on the catalog: Turn on the debug
 * log) records what happens on every FormStar page it opens (public/js/debug-log.js): console
 * messages, errors, failed or slow requests, what was clicked, page loads. This router takes the
 * batches in and queues them in Firestore debugLogs; on the Mac, scripts/debug-log-pull.js (launchd
 * com.formstar.debug-log) writes the queue to ~/Library/Logs/FormStar/browser.log and empties it.
 *
 *   POST   /api/debug-log/key   an approver (Firebase ID token) switches it on in this browser: a new key
 *   DELETE /api/debug-log/key   { key }: switched off; that key stops working
 *   POST   /api/debug-log       { key, url, entries }: a batch from a browser with a working key
 *
 * No one else's browser sends anything: a page loads public/js/debug-log.js only when its localStorage
 * holds a key (partials/head.html, partials/interview-head.html). Keys are stored only as their SHA-256
 * (debugLogKeys/<hash>); client rules give no access to either collection (firestore.rules: everything
 * not listed is closed). Nothing typed into a box is recorded, only the label of what was clicked.
 * Tested by tests/debug-log.test.js.
 */
const crypto = require('crypto');
const express = require('express');

const MAX_ENTRIES = 400;      // per batch
const MAX_TEXT = 4000;        // characters per entry
const PER_MINUTE = 3000;      // entries per key per minute; past it, dropped with a note
const KINDS = new Set(['page', 'log', 'info', 'warn', 'error', 'debug', 'uncaught', 'rejection', 'resource', 'fetch', 'click', 'nav', 'visibility', 'note']);
const KEY = /^[A-Za-z0-9_-]{20,64}$/;

function createDebugLog({ db, who, now = () => new Date() }) {
  const router = express.Router();
  const hash = (key) => crypto.createHash('sha256').update(String(key)).digest('hex');
  const owners = new Map();   // hash -> { owner, until }: a key's approver, for a minute
  const counts = new Map();   // hash -> { minute, n }
  const seen = new Map();     // hash -> { ids: Set of "page load:number", order: [] }: the last 5,000 taken
  // A closing page sends its last entries twice (as it closes, and again from the tab's next page):
  // an entry taken already is dropped.
  function fresh(h, e) {
    if (!e || e.p == null || e.i == null) return true;
    const id = String(e.p) + ':' + String(e.i);
    let s = seen.get(h);
    if (!s) seen.set(h, (s = { ids: new Set(), order: [] }));
    if (s.ids.has(id)) return false;
    s.ids.add(id);
    s.order.push(id);
    if (s.order.length > 5000) s.ids.delete(s.order.shift());
    return true;
  }

  async function ownerOf(key) {
    if (typeof key !== 'string' || !KEY.test(key)) return null;
    const h = hash(key);
    const t = now().getTime();
    const c = owners.get(h);
    if (c && c.until > t) return c.owner;
    const snap = await db.collection('debugLogKeys').doc(h).get();
    const owner = snap.exists ? { key: snap.data().who, name: snap.data().name } : null;
    owners.set(h, { owner, until: t + 60e3 });
    return owner;
  }
  // A line in the log from the server itself: switched on or off.
  function note(owner, text, userAgent) {
    const t = now();
    return db.collection('debugLogs').add({
      receivedAt: t.toISOString(), who: owner.key, name: owner.name, url: '', userAgent: String(userAgent || '').slice(0, 300),
      entries: [{ t: t.getTime(), k: 'note', p: '-', m: text }],
    });
  }
  const str = (v, n) => (v == null ? '' : String(v)).slice(0, n);

  router.post('/api/debug-log/key', async (req, res) => {
    try {
      const w = await who(req);
      if (w.status === 401) return res.status(401).json({ error: 'Sign in first.' });
      if (w.verify) return res.status(403).json({ error: 'Confirm your email address first.', verify: true });
      if (w.status) return res.status(403).json({ error: 'Only the form approvers can turn on the debug log.' });
      const key = crypto.randomBytes(24).toString('base64url');
      const ua = str(req.get('user-agent'), 300);
      await db.collection('debugLogKeys').doc(hash(key)).set({ who: w.me.key, name: w.me.name, createdAt: now().toISOString(), userAgent: ua });
      await note(w.me, 'Debug log turned on in this browser: ' + ua, ua);
      res.set('Cache-Control', 'no-store').json({ key, name: w.me.name });
    } catch (e) {
      console.error('debug-log key', e);
      res.status(500).json({ error: 'That didn’t work. Try again.' });
    }
  });

  router.delete('/api/debug-log/key', async (req, res) => {
    try {
      const key = req.body && req.body.key;
      const owner = await ownerOf(key);
      if (owner) {
        const h = hash(key);
        await db.collection('debugLogKeys').doc(h).delete();
        owners.delete(h);
        await note(owner, 'Debug log turned off in this browser', req.get('user-agent'));
      }
      res.json({ ok: true });
    } catch (e) {
      console.error('debug-log key off', e);
      res.status(500).json({ error: 'That didn’t work. Try again.' });
    }
  });

  // A page sends its last entries as it closes with fetch keepalive (application/json) or, where that
  // isn't there, navigator.sendBeacon (text/plain).
  router.post('/api/debug-log', express.text({ type: 'text/plain', limit: '300kb' }), async (req, res) => {
    try {
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
      body = body || {};
      const owner = await ownerOf(body.key);
      if (!owner) return res.status(403).json({ off: true });
      const h = hash(body.key);
      const minute = Math.floor(now().getTime() / 60e3);
      const c = counts.get(h) && counts.get(h).minute === minute ? counts.get(h) : { minute, n: 0 };
      counts.set(h, c);
      const all = (Array.isArray(body.entries) ? body.entries : []).filter((e) => fresh(h, e));
      const room = Math.max(0, Math.min(MAX_ENTRIES, PER_MINUTE - c.n));
      const entries = all.slice(0, room).map((e) => ({
        t: Number.isFinite(Number(e && e.t)) ? Number(e.t) : now().getTime(),
        k: KINDS.has(e && e.k) ? e.k : 'log',
        p: str(e && e.p, 12),
        m: str(e && e.m, MAX_TEXT),
      }));
      if (all.length > entries.length) {
        entries.push({ t: now().getTime(), k: 'note', p: entries.length ? entries[entries.length - 1].p : '-', m: (all.length - entries.length) + ' entries dropped: more than ' + (all.length > MAX_ENTRIES && room === MAX_ENTRIES ? MAX_ENTRIES + ' in one batch' : PER_MINUTE + ' a minute') });
      }
      c.n += entries.length;
      if (entries.length) {
        await db.collection('debugLogs').add({
          receivedAt: now().toISOString(), who: owner.key, name: owner.name,
          url: str(body.url, 1000), userAgent: str(req.get('user-agent'), 300), entries,
        });
      }
      res.json({ ok: true, n: entries.length });
    } catch (e) {
      console.error('debug-log', e);
      res.status(500).json({ error: 'not saved' });
    }
  });

  return router;
}

module.exports = { createDebugLog, MAX_ENTRIES, MAX_TEXT, PER_MINUTE };
