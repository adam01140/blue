/**
 * My Forms' files, handed to their owner by this server (owner's question, November 30, 2026).
 *
 *   GET /api/my-documents/:id/file      Authorization: Bearer <Firebase ID token>
 *
 * Download and Download all on My Forms (public/forms.js, fsDownloadDocuments) fetch each finished
 * form's PDF and save it, or zip them. The page can't fetch them from the storage server itself on
 * www.form-star.com: the bucket lets only the sites on its own list read files from a page, and that list
 * (set outside this repository) held this Mac's :3000 and an old Render address, not form-star.com or
 * the Tailscale share. Through this route the files come from the site's own address, wherever it runs.
 *
 * Only the signed-in owner's own files: the path is built from the token's uid, never from the request.
 * A document stored where the finish screen stores them (users/<uid>/documents/<id>.pdf, see
 * public/js/my-documents.js), or where its download address points, if that is in the same folder.
 *
 * Test: tests/my-documents.test.js.
 */
const express = require('express');

const ID = /^[A-Za-z0-9_-]{1,160}$/;

// The object a Firebase download address points to ("…/v0/b/<bucket>/o/<path>?alt=media…"), if any.
function objectPath(url, bucketName) {
  try {
    const u = new URL(String(url || ''));
    const m = /^\/v0\/b\/([^/]+)\/o\/([^/]+)$/.exec(u.pathname);
    if (!m || (bucketName && decodeURIComponent(m[1]) !== bucketName)) return null;
    return decodeURIComponent(m[2]);
  } catch (e) { return null; }
}

function fileNameOf(data) {
  const raw = String((data && (data.fileName || ((data.name || data.title || 'form') + '.pdf'))) || 'form.pdf');
  const name = raw.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150) || 'form.pdf';
  return /\.pdf$/i.test(name) ? name : name + '.pdf';
}

function createMyDocuments({ db, bucket, verifyIdToken }) {
  const router = express.Router();

  router.get('/api/my-documents/:id/file', async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const m = /^Bearer (.+)$/.exec(req.get('authorization') || '');
    if (!m) return res.status(401).json({ error: 'Sign in first.' });
    let uid;
    try { uid = (await verifyIdToken(m[1])).uid; } catch (e) { return res.status(401).json({ error: 'Sign in first.' }); }
    if (!uid) return res.status(401).json({ error: 'Sign in first.' });
    const id = req.params.id;
    if (!ID.test(id)) return res.status(400).json({ error: 'No such document.' });
    try {
      const snap = await db.collection('users').doc(uid).collection('documents').doc(id).get();
      if (!snap.exists) return res.status(404).json({ error: 'No such document.' });
      const data = snap.data() || {};
      const folder = 'users/' + uid + '/';
      const places = ['users/' + uid + '/documents/' + id + '.pdf'];
      const pointed = objectPath(data.downloadUrl, bucket.name);
      if (pointed && pointed.indexOf(folder) === 0 && !pointed.includes('..') && pointed !== places[0]) places.push(pointed);
      for (const place of places) {
        let buf;
        try { [buf] = await bucket.file(place).download(); } catch (e) {
          if (e && (e.code === 404 || e.code === 'storage/object-not-found' || /No such object/i.test(e.message || ''))) continue;
          throw e;
        }
        const name = fileNameOf(data);
        res.set('Content-Type', 'application/pdf');
        res.set('Content-Disposition', 'attachment; filename="' + name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, "'") + '"; filename*=UTF-8\'\'' + encodeURIComponent(name));
        return res.send(buf);
      }
      return res.status(404).json({ error: 'That file isn’t there any more.' });
    } catch (e) {
      console.error('My Forms file for ' + uid + '/' + id + ' failed:', e && e.message);
      return res.status(500).json({ error: 'We couldn’t get that file just now.' });
    }
  });

  return router;
}

module.exports = { createMyDocuments, objectPath, fileNameOf };
