#!/usr/bin/env node
/**
 * Brings the approval notes in the repository (notes/approval-notes, what the local site writes) and in Firestore
 * (approvalNotes, what www.form-star.com writes) together (December 23, 2026; website/approval-notes.js sync()).
 *
 *   node website/scripts/notes-sync.js push    the repository's newer notes to Firestore (the git pre-push hook)
 *   node website/scripts/notes-sync.js pull    Firestore's newer notes into the repository (the git post-merge hook)
 *   node website/scripts/notes-sync.js both    both (website/scripts/commit-finished.sh, before every commit)
 *   --quiet: print only what changed.  --soft: never exit with an error (the hooks: an offline push still goes).
 *
 * Uses the Firebase service account in website/.env (the local site's own). Notes changed in both places are kept
 * whole, the newer first (approval-notes.js merge()).
 */
'use strict';
const path = require('path');
const WEB = path.join(__dirname, '..');
require(path.join(WEB, 'node_modules', 'dotenv')).config({ path: path.join(WEB, '.env') });
require(path.join(WEB, 'node-compat'));
const admin = require(path.join(WEB, 'node_modules', 'firebase-admin'));
const { sync, DEFAULT_DIR } = require(path.join(WEB, 'approval-notes'));

const args = process.argv.slice(2);
const direction = ['push', 'pull', 'both'].find((d) => args.includes(d)) || 'both';
const quiet = args.includes('--quiet');
const soft = args.includes('--soft');

(async () => {
  if (!process.env.FIREBASE_PROJECT_ID || !process.env.FIREBASE_PRIVATE_KEY) throw new Error('website/.env has no Firebase service account');
  admin.initializeApp({ credential: admin.credential.cert({
    project_id: process.env.FIREBASE_PROJECT_ID,
    private_key: String(process.env.FIREBASE_PRIVATE_KEY).replace(/\\n/g, '\n'),
    client_email: process.env.FIREBASE_CLIENT_EMAIL,
  }) });
  const done = await sync({ db: admin.firestore(), dir: process.env.APPROVAL_NOTES_DIR || DEFAULT_DIR, direction });
  if (done.length) console.log('approval notes (' + direction + '):\n  ' + done.join('\n  '));
  else if (!quiet) console.log('approval notes (' + direction + '): the repository and Firestore agree');
  process.exit(0);
})().catch((e) => {
  console.error('approval notes (' + direction + '): not synced: ' + e.message);
  process.exit(soft ? 0 : 1);
});
