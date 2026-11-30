#!/usr/bin/env node
/**
 * My Forms' file route (my-documents.js): GET /api/my-documents/:id/file hands a signed-in person their
 * own finished form's PDF, so Download and Download all work on www.form-star.com, whose pages the
 * storage bucket doesn't let fetch its files (owner's question, November 30, 2026).
 *   - no sign-in, or a token that doesn't check out: 401;
 *   - an id that isn't one: 400;
 *   - your own document: the PDF, as an attachment under its file name (UTF-8 names kept);
 *   - a document whose file is where its download address points, in your own folder: that file;
 *   - someone else's document, or a download address into someone else's folder: nothing (404);
 *   - a document whose file is gone: 404; a storage error: 500.
 * Runs the route on a local port with in-memory stand-ins for Firestore and the bucket.
 *
 *   node tests/my-documents.test.js
 */
const express = require('express');
const { createMyDocuments, objectPath, fileNameOf } = require('../my-documents');

let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed++; console.log((ok ? 'ok    ' : 'FAIL  ') + name + (ok ? '' : ': ' + detail)); };

const BUCKET = 'formwiz-3f4fd.firebasestorage.app';
const url = (p) => 'https://firebasestorage.googleapis.com/v0/b/' + BUCKET + '/o/' + encodeURIComponent(p) + '?alt=media&token=t';
const docs = {
  'users/ann/documents/case1__FW-001': { fileName: 'FW-001.pdf', downloadUrl: url('users/ann/documents/case1__FW-001.pdf') },
  'users/ann/documents/case1__Earlier-fee-waiver-request': { fileName: 'Earlier fee waiver request.pdf' },
  'users/ann/documents/old1': { name: 'Señora’s form', downloadUrl: url('users/ann/purchases/old1-file.pdf') },
  'users/ann/documents/sneaky': { fileName: 'x.pdf', downloadUrl: url('users/bob/documents/secret.pdf') },
  'users/ann/documents/gone': { fileName: 'gone.pdf' },
  'users/ann/documents/broken': { fileName: 'broken.pdf' },
  'users/bob/documents/secret': { fileName: 'secret.pdf' },
};
const files = {
  'users/ann/documents/case1__FW-001.pdf': Buffer.from('%PDF-1.4 fw001'),
  'users/ann/documents/case1__Earlier-fee-waiver-request.pdf': Buffer.from('%PDF-1.4 attachment'),
  'users/ann/purchases/old1-file.pdf': Buffer.from('%PDF-1.4 old purchase'),
  'users/bob/documents/secret.pdf': Buffer.from('%PDF-1.4 bob only'),
  'users/ann/documents/sneaky.pdf': undefined,
};
const read = [];
const db = { collection: (c) => ({ doc: (u) => ({ collection: (c2) => ({ doc: (id) => ({ get: async () => {
  const p = c + '/' + u + '/' + c2 + '/' + id;
  return { exists: !!docs[p], data: () => docs[p] };
} }) }) }) }) };
const bucket = { name: BUCKET, file: (p) => ({ download: async () => {
  read.push(p);
  if (p === 'users/ann/documents/broken.pdf') { const e = new Error('backend unavailable'); e.code = 503; throw e; }
  if (!files[p]) { const e = new Error('No such object: ' + BUCKET + '/' + p); e.code = 404; throw e; }
  return [files[p]];
} }) };
const verifyIdToken = async (t) => { if (t === 'ann-token') return { uid: 'ann' }; if (t === 'bob-token') return { uid: 'bob' }; throw new Error('bad token'); };

(async () => {
  const app = express();
  app.use(createMyDocuments({ db, bucket, verifyIdToken }));
  const server = app.listen(0);
  const base = 'http://127.0.0.1:' + server.address().port;
  const get = async (id, token) => {
    const res = await fetch(base + '/api/my-documents/' + encodeURIComponent(id) + '/file', { headers: token ? { Authorization: 'Bearer ' + token } : {} });
    return { status: res.status, type: res.headers.get('content-type') || '', disp: res.headers.get('content-disposition') || '', cache: res.headers.get('cache-control') || '', body: Buffer.from(await res.arrayBuffer()) };
  };
  try {
    check('no sign-in: 401', (await get('case1__FW-001')).status === 401, 'not 401');
    check('a token that doesn\'t check out: 401', (await get('case1__FW-001', 'forged')).status === 401, 'not 401');
    check('an id that isn\'t one: 400', (await get('../bob/documents/secret', 'ann-token')).status === 400 && (await get('a.b', 'ann-token')).status === 400, 'not 400');

    const a = await get('case1__FW-001', 'ann-token');
    check('your own document: the PDF', a.status === 200 && /application\/pdf/.test(a.type) && a.body.equals(files['users/ann/documents/case1__FW-001.pdf']), a.status + ' ' + a.type);
    check('as an attachment under its file name, not kept by caches', /^attachment; filename="FW-001\.pdf"; filename\*=UTF-8''FW-001\.pdf$/.test(a.disp) && /no-store/.test(a.cache), a.disp + ' / ' + a.cache);
    const att = await get('case1__Earlier-fee-waiver-request', 'ann-token');
    check('an attachment the filer uploaded: the same', att.status === 200 && att.body.equals(files['users/ann/documents/case1__Earlier-fee-waiver-request.pdf']) && /filename\*=UTF-8''Earlier%20fee%20waiver%20request\.pdf/.test(att.disp), att.status + ' ' + att.disp);
    const old = await get('old1', 'ann-token');
    check('a file where its download address points, in your own folder', old.status === 200 && old.body.equals(files['users/ann/purchases/old1-file.pdf']), old.status);
    check('its name kept in UTF-8, with a plain fallback', /filename="Se_ora_s form\.pdf"; filename\*=UTF-8''Se%C3%B1ora%E2%80%99s%20form\.pdf/.test(old.disp), old.disp);

    read.length = 0;
    const bob = await get('secret', 'ann-token');
    check('someone else\'s document: 404', bob.status === 404 && !read.includes('users/bob/documents/secret.pdf'), bob.status + ' read ' + JSON.stringify(read));
    read.length = 0;
    const sneaky = await get('sneaky', 'ann-token');
    check('a download address into someone else\'s folder: not followed', sneaky.status === 404 && !read.some((p) => p.indexOf('users/bob/') === 0), sneaky.status + ' read ' + JSON.stringify(read));
    check('the owner still gets their own', (await get('secret', 'bob-token')).status === 200, 'not 200');
    check('a document whose file is gone: 404', (await get('gone', 'ann-token')).status === 404, 'not 404');
    check('a storage error: 500', (await get('broken', 'ann-token')).status === 500, 'not 500');

    check('objectPath reads a download address, and only this bucket\'s', objectPath(url('users/ann/x y.pdf'), BUCKET) === 'users/ann/x y.pdf' && objectPath(url('users/ann/x.pdf'), 'other-bucket') === null && objectPath('https://example.com/a', BUCKET) === null && objectPath('', BUCKET) === null, 'wrong');
    check('fileNameOf: the file name, else the name with .pdf, cleaned', fileNameOf({ fileName: 'A/B.pdf' }) === 'A B.pdf' && fileNameOf({ name: 'SC-100' }) === 'SC-100.pdf' && fileNameOf({}) === 'form.pdf', [fileNameOf({ fileName: 'A/B.pdf' }), fileNameOf({ name: 'SC-100' }), fileNameOf({})].join(' | '));
  } finally {
    server.close();
  }
  console.log(failed ? failed + ' failed' : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
