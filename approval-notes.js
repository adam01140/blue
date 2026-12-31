/**
 * Approval notes: each approver's own notes on an interview, written beside its approval chain on the form cards
 * (owner's request, December 23, 2026: an "Add Notes" button by Approve and Revoke Approval that opens a document
 * with a formatting bar, the notes "saved somewhere on the repo, and in firebase", both ways).
 *
 * Where a note lives:
 *   - On this Mac (the local site): in the FormStar repository, notes/approval-notes/<folder>/<approver>.json. The
 *     repository is private; deploys copy website/ alone to the public adam01140/blue, so the notes never leave it.
 *   - On www.form-star.com: in Firestore, approvalNotes/<folder>__<approver> (the Render service has no repository).
 *   The store is chosen by what is there: the repository's notes folder exists only on the Mac (APPROVAL_NOTES_STORE
 *   = "repo" or "firestore" overrides it).
 * The two meet in sync() (website/scripts/notes-sync.js; a git pre-push hook pushes, a post-merge hook pulls, and
 * website/scripts/commit-finished.sh does both around every commit). The local site also takes a newer copy from
 * Firestore when a note is opened, so an edit made on the website shows on the Mac before any git pull.
 *
 * A note: { folder, approver, html, updatedAt, updatedBy, syncedAt }. updatedAt is when it was last saved; syncedAt
 * the updatedAt of the version both stores last agreed on. Syncing takes the side saved since then; when both were,
 * neither is lost: the newer comes first, then the other under a line saying where and when it was written.
 * Firestore keeps every version a sync replaced (approvalNotes/<id>/history), and git keeps the repository's.
 *
 * Only the approvers (approvals.js who(): a confirmed FormStar sign-in on the approvers' list) read notes, each
 * approver's on a form (December 24, 2026: everyone's are shown, read-only but your own), and each writes only their own. The HTML is cut down to the formatting the editor makes (clean()).
 * Tested by website/tests/approval-notes.test.js; the editor by tools/tests/approval-notes-ui.test.js.
 */
const fs = require('fs');
const path = require('path');
const express = require('express');

const FOLDER = /^[A-Za-z0-9_-]{1,120}$/;
const MAX_HTML = 400 * 1024;
const COLLECTION = 'approvalNotes';
const DEFAULT_DIR = path.join(__dirname, '..', 'notes', 'approval-notes');

/* ---- The HTML a note may hold ------------------------------------------------------------------------------- */
// What the editor's bar makes (public/js/approval-notes.js): paragraphs and line breaks, bold, italic, underline,
// strikethrough, headings, quotes, bulleted and numbered lists, links, and a font, size, color and highlight. Every
// other tag goes (its text stays, a script's or style's text too goes); every attribute but those goes.
const TAGS = new Set(['p', 'div', 'br', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4',
  'blockquote', 'a', 'span', 'font', 'hr', 'sub', 'sup', 'code', 'pre']);
const DROP_WITH_TEXT = new Set(['script', 'style', 'iframe', 'object', 'embed', 'noscript', 'template', 'svg', 'math', 'head', 'title']);
const FONTS = ['Inter', 'Arial', 'Georgia', 'Times New Roman', 'Courier New', 'Verdana', 'Trebuchet MS', 'system-ui', 'serif', 'sans-serif', 'monospace'];
const STYLE_OK = {
  'font-family': (v) => v.split(',').every((f) => FONTS.map((x) => x.toLowerCase()).includes(f.trim().replace(/^["']|["']$/g, '').toLowerCase())),
  'font-size': (v) => /^(\d{1,2}(\.\d)?(px|pt|em|rem)|x-small|small|medium|large|x-large|xx-large|xxx-large|smaller|larger)$/.test(v),
  'font-weight': (v) => /^(bold|normal|[1-9]00)$/.test(v),
  'font-style': (v) => /^(italic|normal)$/.test(v),
  'text-decoration': (v) => /^(underline|line-through|none)( (underline|line-through))?$/.test(v),
  'text-decoration-line': (v) => /^(underline|line-through|none)( (underline|line-through))?$/.test(v),
  'color': (v) => /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]{3,20})$/i.test(v),
  'background-color': (v) => /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]{3,20})$/i.test(v),
  'text-align': (v) => /^(left|right|center|justify|start|end)$/.test(v),
};
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => esc(s).replace(/"/g, '&quot;');
function attrsOf(raw) {
  const out = {};
  const re = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(raw))) out[m[1].toLowerCase()] = m[2] != null ? m[2] : m[3] != null ? m[3] : m[4] != null ? m[4] : '';
  return out;
}
const decode = (s) => String(s).replace(/&#x([0-9a-f]+);?/gi, (x, h) => String.fromCharCode(parseInt(h, 16))).replace(/&#(\d+);?/g, (x, d) => String.fromCharCode(Number(d)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
function cleanStyle(v) {
  return String(decode(v)).split(';').map((d) => {
    const i = d.indexOf(':');
    if (i < 0) return null;
    const k = d.slice(0, i).trim().toLowerCase(), val = d.slice(i + 1).trim().replace(/\s+/g, ' ').replace(/\s*!important$/i, '');
    return STYLE_OK[k] && !/url\(|expression|javascript:|[<>\\]/i.test(val) && STYLE_OK[k](val) ? k + ': ' + val : null;
  }).filter(Boolean).join('; ');
}
function cleanAttrs(tag, a) {
  const out = [];
  if (tag === 'a') {
    const href = decode(a.href || '').trim();
    if (/^(https?:|mailto:)/i.test(href)) out.push('href="' + escAttr(href) + '"', 'target="_blank"', 'rel="noopener noreferrer"');
  }
  if (tag === 'font') {
    if (a.face) { const f = decode(a.face).trim(); if (STYLE_OK['font-family'](f)) out.push('face="' + escAttr(f) + '"'); }
    if (a.size && /^[1-7]$/.test(String(a.size).trim())) out.push('size="' + String(a.size).trim() + '"');
    if (a.color && STYLE_OK.color(decode(a.color).trim())) out.push('color="' + escAttr(decode(a.color).trim()) + '"');
  }
  if (a.style != null) { const st = cleanStyle(a.style); if (st) out.push('style="' + escAttr(st) + '"'); }
  return out.length ? ' ' + out.join(' ') : '';
}
/** Only the formatting the editor makes; every tag closed. Text is kept, escaped. */
function clean(html) {
  const src = String(html || '').slice(0, MAX_HTML).replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');
  const out = [];
  const open = [];
  let dropping = null;
  const re = /<\s*(\/)?\s*([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>|<|[^<]+/g;
  let m;
  while ((m = re.exec(src))) {
    if (m[2] === undefined) {   // text, or a lone "<"
      if (!dropping) out.push(esc(decode(m[0])));
      continue;
    }
    const closing = !!m[1], tag = m[2].toLowerCase(), rest = m[3] || '';
    if (dropping) { if (closing && tag === dropping) dropping = null; continue; }
    if (DROP_WITH_TEXT.has(tag)) { if (!closing && !/\/\s*$/.test(rest)) dropping = tag; continue; }
    if (!TAGS.has(tag)) continue;
    if (tag === 'br' || tag === 'hr') { if (!closing) out.push('<' + tag + '>'); continue; }
    if (closing) {
      const at = open.lastIndexOf(tag);
      if (at < 0) continue;
      while (open.length > at) out.push('</' + open.pop() + '>');
      continue;
    }
    out.push('<' + tag + cleanAttrs(tag, attrsOf(rest)) + '>');
    open.push(tag);
  }
  while (open.length) out.push('</' + open.pop() + '>');
  return out.join('');
}
/** The words of a note, for "is it empty" and a short preview. */
const textOf = (html) => decode(String(html || '').replace(/<(br|\/p|\/div|\/li|\/h[1-4])\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, '')).replace(/[ \t\u00a0]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();

/* ---- The two stores ------------------------------------------------------------------------------------------ */
const keyOk = (k) => /^[a-z0-9]{1,40}$/.test(String(k || ''));
function repoStore(dir) {
  const file = (folder, key) => path.join(dir, folder, key + '.json');
  return {
    kind: 'repo',
    async get(folder, key) {
      try { return JSON.parse(fs.readFileSync(file(folder, key), 'utf8')); } catch (e) { return null; }
    },
    async put(note) {
      const f = file(note.folder, note.approver);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      const tmp = f + '.' + process.pid + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(note, null, 2) + '\n');
      fs.renameSync(tmp, f);
    },
    async list() {
      const out = [];
      let folders = [];
      try { folders = fs.readdirSync(dir).filter((x) => FOLDER.test(x) && fs.statSync(path.join(dir, x)).isDirectory()); } catch (e) { return out; }
      for (const folder of folders) {
        for (const n of fs.readdirSync(path.join(dir, folder))) {
          if (!/^[a-z0-9]{1,40}\.json$/.test(n)) continue;
          try { out.push(JSON.parse(fs.readFileSync(path.join(dir, folder, n), 'utf8'))); } catch (e) { /* a broken file is skipped */ }
        }
      }
      return out;
    },
  };
}
function firestoreStore(db) {
  const id = (folder, key) => folder + '__' + key;
  return {
    kind: 'firestore',
    async get(folder, key) {
      const snap = await db.collection(COLLECTION).doc(id(folder, key)).get();
      return snap.exists ? snap.data() : null;
    },
    async put(note, replaced) {
      const ref = db.collection(COLLECTION).doc(id(note.folder, note.approver));
      if (replaced && ref.collection) await ref.collection('history').doc(String(replaced.updatedAt || Date.now()).replace(/[^0-9A-Za-z_-]/g, '_')).set(replaced);
      await ref.set(note);
    },
    async list() {
      const snap = await db.collection(COLLECTION).get();
      const out = [];
      snap.forEach((d) => out.push(d.data()));
      return out;
    },
  };
}

/** Which version wins when the two stores differ, with neither side's words lost. */
function merge(a, b, where) {
  // a, b: the same note in two stores (either may be null). where: { a: 'this Mac', b: 'the website' }.
  if (!a) return b ? { note: b, from: 'b' } : null;
  if (!b) return { note: a, from: 'a' };
  if (a.updatedAt === b.updatedAt && a.html === b.html) return { note: a, from: 'same' };
  // Saved since they last agreed: neither this side's record of the agreed version nor the other side's. A one-way
  // sync writes the agreed version into one store only, so the other's own syncedAt can be older or empty.
  const since = (n, other) => n.updatedAt && n.updatedAt !== n.syncedAt && n.updatedAt !== other.syncedAt;
  const aNew = since(a, b), bNew = since(b, a);
  // Saved on one side only since they last agreed: that side.
  if (aNew && !bNew && (!b.updatedAt || a.syncedAt === b.updatedAt || a.updatedAt > b.updatedAt)) return { note: a, from: 'a' };
  if (bNew && !aNew && (!a.updatedAt || b.syncedAt === a.updatedAt || b.updatedAt > a.updatedAt)) return { note: b, from: 'b' };
  // Each side says it agreed at its own save time, a time the other side doesn't know: a script saved the note and marked
  // it synced at that time (December 30, 2026: the small claims and DV status blocks, written into 19 repository notes
  // with syncedAt = updatedAt, came out with the whole note pasted twice under "Also written on the website"). Neither
  // was saved since its own agreement (a save on either side leaves syncedAt behind), so the later save is the newer one.
  if (!aNew && !bNew && a.updatedAt && b.updatedAt && a.updatedAt === a.syncedAt && b.updatedAt === b.syncedAt && a.updatedAt !== b.updatedAt) {
    return a.updatedAt > b.updatedAt ? { note: a, from: 'a' } : { note: b, from: 'b' };
  }
  // Both saved since: the newer first, then the other, under a line saying where it was written.
  const [first, second, secondWhere] = (a.updatedAt || '') >= (b.updatedAt || '') ? [a, b, where.b] : [b, a, where.a];
  if (textOf(first.html) === textOf(second.html)) return { note: first, from: first === a ? 'a' : 'b' };
  const when = String(second.updatedAt || '').replace('T', ' ').slice(0, 16);
  const html = first.html + '<hr><p><b>Also written on ' + esc(secondWhere) + (when ? ' (' + esc(when) + ' UTC)' : '') + ':</b></p>' + second.html;
  return { note: Object.assign({}, first, { html: clean(html), updatedAt: first.updatedAt }), from: 'both' };
}

/**
 * Brings the two stores together: each note ends the same in both, syncedAt set to the version they agree on.
 * direction: 'push' (the repository's newer notes to Firestore), 'pull' (Firestore's newer notes to the repository) or
 * 'both'. Returns what it did, one line a note.
 */
async function sync({ db, dir = DEFAULT_DIR, direction = 'both' }) {
  const repo = repoStore(dir), fire = firestoreStore(db);
  const byId = new Map();
  (await repo.list()).forEach((n) => { if (n && FOLDER.test(n.folder) && keyOk(n.approver)) byId.set(n.folder + '/' + n.approver, { a: n }); });
  (await fire.list()).forEach((n) => { if (n && FOLDER.test(n.folder) && keyOk(n.approver)) { const k = n.folder + '/' + n.approver; byId.set(k, Object.assign(byId.get(k) || {}, { b: n })); } });
  const done = [];
  for (const [k, { a, b }] of byId) {
    const m = merge(a || null, b || null, { a: 'this Mac', b: 'the website' });
    if (!m) continue;   // 'same' goes on: a store that hasn't marked the version they agree on is marked
    const agreed = Object.assign({}, m.note, { syncedAt: m.note.updatedAt });
    const toRepo = direction !== 'push' && (!a || a.html !== agreed.html || a.updatedAt !== agreed.updatedAt || a.syncedAt !== agreed.syncedAt);
    const toFire = direction !== 'pull' && (!b || b.html !== agreed.html || b.updatedAt !== agreed.updatedAt || b.syncedAt !== agreed.syncedAt);
    // A one-way run that would leave the stores apart on a note both changed waits for a run both ways.
    if (m.from === 'both' && direction !== 'both') { done.push(k + ': changed in both places; run notes-sync.js both'); continue; }
    if (toRepo) await repo.put(agreed);
    if (toFire) await fire.put(agreed, m.from === 'same' ? null : (b || null));   // only marking it: no history
    if (toRepo || toFire) done.push(k + ': ' + (m.from === 'same' ? 'marked as synced' : m.from === 'both' ? 'both kept (changed in both places)' : (toRepo ? 'to the repository' : '') + (toRepo && toFire ? ' and ' : '') + (toFire ? 'to Firestore' : '')));
  }
  return done;
}

function createApprovalNotes({ db, who, dir = DEFAULT_DIR, store = process.env.APPROVAL_NOTES_STORE, now = () => new Date() }) {
  const router = express.Router();
  const kind = store === 'repo' || store === 'firestore' ? store : (fs.existsSync(dir) ? 'repo' : 'firestore');
  const main = kind === 'repo' ? repoStore(dir) : firestoreStore(db);
  const fire = kind === 'repo' && db ? firestoreStore(db) : null;
  const json = express.json({ limit: '600kb' });

  async function mine(req, res, doing) {
    const w = await who(req);
    if (w.status) {
      if (w.status === 401) res.status(401).json({ error: 'Sign in first.' });
      else if (w.verify) res.status(403).json({ error: 'Confirm your email address to ' + doing + '.', verify: true });
      else res.status(403).json({ error: 'Only the form approvers can ' + doing + '.' });
      return null;
    }
    const folder = String(req.params.folder || '');
    if (!FOLDER.test(folder)) { res.status(400).json({ error: 'No such form.' }); return null; }
    if (!keyOk(w.me.key)) { res.status(403).json({ error: 'Only the form approvers can ' + doing + '.' }); return null; }
    return { folder, key: w.me.key, name: w.me.name, order: (w.order || []).filter((a) => keyOk(a.key)) };
  }
  const view = (n) => (n ? { html: n.html || '', updatedAt: n.updatedAt || null, updatedBy: n.updatedBy || null, words: textOf(n.html).length > 0 } : { html: '', updatedAt: null, updatedBy: null, words: false });

  // One approver's note on a form, with a newer copy saved on the website brought into the repository first (on the
  // Mac; no git pull needed).
  async function read(folder, key) {
    let note = await main.get(folder, key);
    if (fire) {
      try {
        const other = await fire.get(folder, key);
        const r = merge(note, other, { a: 'this Mac', b: 'the website' });
        if (r && r.from !== 'a' && r.from !== 'same') {
          const agreed = Object.assign({}, r.note, { syncedAt: r.note.updatedAt });
          await main.put(agreed);
          if (r.from === 'both') await fire.put(agreed, other);
          note = agreed;
        }
      } catch (e) { /* offline: the repository's copy stands */ }
    }
    return note;
  }

  router.get('/api/approval-notes/:folder', async (req, res) => {
    try {
      const m = await mine(req, res, 'read notes');
      if (!m) return;
      // ?all=1: every approver's note on this form, in the approvers' order (owner's request, December 24, 2026: a
      // menu of Adam's, Rob's and Rich's notes, each there even when empty; only your own can be edited).
      if (req.query.all) {
        const order = m.order.length ? m.order : [{ key: m.key, name: m.name }];
        const notes = [];
        for (const a of order) notes.push(Object.assign({ approver: a.key, name: a.name, mine: a.key === m.key }, view(await read(m.folder, a.key))));
        return res.json({ store: kind, me: m.key, notes });
      }
      res.json(Object.assign({ store: kind }, view(await read(m.folder, m.key))));
    } catch (e) { res.status(500).json({ error: 'The notes didn’t load. Try again.' }); }
  });

  router.put('/api/approval-notes/:folder', json, async (req, res) => {
    try {
      const m = await mine(req, res, 'save notes');
      if (!m) return;
      const body = req.body || {};
      if (typeof body.html !== 'string') return res.status(400).json({ error: 'Nothing to save.' });
      if (body.html.length > MAX_HTML) return res.status(413).json({ error: 'These notes are too long to save. Split them up.' });
      const was = await main.get(m.folder, m.key);
      // Saved in another tab or on another computer since this one opened it: say so, keep both.
      if (was && body.base !== undefined && body.base !== was.updatedAt) {
        return res.status(409).json(Object.assign({ error: 'These notes were changed somewhere else since you opened them.' }, view(was)));
      }
      const note = { folder: m.folder, approver: m.key, html: clean(body.html), updatedAt: now().toISOString(), updatedBy: m.name, syncedAt: was ? (was.syncedAt || null) : null };
      // A save replaces the last save (the editor saves as the person types); the versions a sync replaces are kept.
      await main.put(note);
      res.json(Object.assign({ store: kind }, view(note)));
    } catch (e) { res.status(500).json({ error: 'The notes didn’t save. Try again.' }); }
  });
  router.store = kind;
  return router;
}

module.exports = { createApprovalNotes, sync, merge, clean, textOf, repoStore, firestoreStore, DEFAULT_DIR, COLLECTION };
