/**
 * Node 25 removed buffer.SlowBuffer. firebase-admin's sign-in checks (verifyIdToken, getUserByEmail)
 * load jsonwebtoken -> jws -> jwa -> buffer-equal-constant-time 1.0.1, which reads
 * SlowBuffer.prototype the moment it loads, so on Node 25 every sign-in check threw "Cannot read
 * properties of undefined (reading 'prototype')": the approvals, the admin-only routes and anything
 * else behind a FormStar sign-in answered 401 to everyone (found November 28, 2026 on the Mac's
 * Node 25; the live site's Docker image is node:20, which still has SlowBuffer).
 *
 * SlowBuffer was only ever Buffer made without the pool, and that package reads its prototype just
 * to save and restore an `equal` it never installs here, so Buffer stands in for it. Required first
 * thing in server.js, before firebase-admin. Tested by tests/node-compat.test.js.
 */
const buffer = require('buffer');
if (typeof buffer.SlowBuffer !== 'function') {
  Object.defineProperty(buffer, 'SlowBuffer', { value: buffer.Buffer, writable: true, configurable: true, enumerable: false });
}
