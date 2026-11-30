#!/usr/bin/env node
/**
 * Writes the debug log to a file on this Mac (owner's request, November 29, 2026: "debugging console
 * logs that are recorded in a log file so as I do stuff you can debug better").
 *
 * Pages in a browser an approver switched the debug log on in (public/js/debug-log.js) send what
 * happens on them to the website (debug-log.js beside server.js: www.form-star.com, this Mac's :3000 or
 * the share), which queues each batch in Firestore debugLogs. This script waits on that queue, writes
 * each batch to the log file in order, then deletes it from the queue.
 *
 *   ~/Library/Logs/FormStar/browser.log      (DEBUG_LOG_FILE overrides; past 20 MB it moves to browser.1.log)
 *
 * One line per entry: when (this Mac's time), who, the page load it came from (5 letters, the same on
 * every line from one page load), what kind, then the message; a message's further lines are indented.
 *
 *   2026-11-29 23:06:12.345  Adam  k3x9p  page        https://www.form-star.com/Forms/…/section.html  1512x900  …
 *   2026-11-29 23:06:14.102  Adam  k3x9p  click       button#downloadPdfBtn "Download my forms"
 *   2026-11-29 23:06:15.870  Adam  k3x9p  error       Saving to Your documents failed Error: …
 *
 * Runs as launchd com.formstar.debug-log (~/Library/LaunchAgents), with the website's .env for
 * Firestore. Tested by tests/debug-log.test.js.
 *
 *   node scripts/debug-log-pull.js           # keep writing
 *   node scripts/debug-log-pull.js --once    # write what's queued now, then stop
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const FILE = process.env.DEBUG_LOG_FILE || path.join(os.homedir(), 'Library', 'Logs', 'FormStar', 'browser.log');
const ROTATE_AT = 20 * 1024 * 1024;
const KIND_WIDTH = 10;

const pad = (n, w = 2) => String(n).padStart(w, '0');
function when(t) {
  const d = new Date(t);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) + '.' + pad(d.getMilliseconds(), 3);
}

/** The lines for one queued batch, oldest entry first. */
function formatBatch(batch) {
  const name = String(batch.name || batch.who || '?');
  return (batch.entries || []).slice().sort((a, b) => (a.t || 0) - (b.t || 0)).map((e) => {
    const lines = String(e.m == null ? '' : e.m).replace(/\r/g, '').split('\n');
    const head = when(e.t || Date.parse(batch.receivedAt) || Date.now()) + '  ' + name + '  ' + String(e.p || '-').padEnd(5) + '  ' + String(e.k || 'log').padEnd(KIND_WIDTH) + '  ';
    return head + lines[0] + lines.slice(1).map((l) => '\n' + ' '.repeat(head.length) + l).join('');
  }).join('\n');
}

function append(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    if (fs.statSync(file).size > ROTATE_AT) fs.renameSync(file, file.replace(/\.log$/, '') + '.1.log');
  } catch (e) { /* no file yet */ }
  fs.appendFileSync(file, text + '\n');
}

/** Writes every queued batch to the file, oldest first, and takes each off the queue once written. */
async function drainOnce({ db, file = FILE, pageSize = 200 }) {
  let written = 0;
  for (;;) {
    const snap = await db.collection('debugLogs').orderBy('receivedAt').limit(pageSize).get();
    if (snap.empty) return written;
    const text = snap.docs.map((d) => formatBatch(d.data())).filter(Boolean).join('\n');
    if (text) append(file, text);
    for (const d of snap.docs) await d.ref.delete();
    written += snap.size;
    if (snap.size < pageSize) return written;
  }
}

async function main() {
  require('../node-compat');
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
  const admin = require('firebase-admin');
  admin.initializeApp({
    credential: admin.credential.cert({
      type: 'service_account',
      project_id: process.env.FIREBASE_PROJECT_ID,
      private_key_id: process.env.FIREBASE_PRIVATE_KEY_ID,
      private_key: String(process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
      client_email: process.env.FIREBASE_CLIENT_EMAIL,
      client_id: process.env.FIREBASE_CLIENT_ID,
    }),
  });
  const db = admin.firestore();
  if (process.argv.includes('--once')) {
    const n = await drainOnce({ db });
    console.log(n + ' batch(es) written to ' + FILE);
    process.exit(0);
  }
  // One drain at a time; a change while one runs gets another after it.
  let running = null;
  let again = false;
  const drain = () => {
    if (running) { again = true; return; }
    running = drainOnce({ db }).catch((e) => console.error(new Date().toISOString(), 'debug log: could not write the queue:', e.message))
      .then(() => { running = null; if (again) { again = false; drain(); } });
  };
  // Woken by any new batch; a drain every minute as well, in case the listener drops.
  const listen = () => {
    db.collection('debugLogs').onSnapshot((snap) => { if (!snap.empty) drain(); }, (err) => {
      console.error(new Date().toISOString(), 'debug log: listener stopped:', err.message, '- listening again in 30 s');
      setTimeout(listen, 30e3);
    });
  };
  listen();
  setInterval(drain, 60e3);
  drain();
  console.log(new Date().toISOString(), 'debug log: writing to ' + FILE);
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { formatBatch, drainOnce, FILE };
