#!/usr/bin/env node
/**
 * Sign-in checks work on every Node the website runs on (website/node-compat.js): Node 25 removed
 * buffer.SlowBuffer, and firebase-admin's JWT libraries crashed on load without it, so every
 * server-checked sign-in (approvals, admin routes) answered 401. No network, no real account.
 *
 *   node tests/node-compat.test.js
 */
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed++; console.log((ok ? 'ok    ' : 'FAIL  ') + name + (ok ? '' : ': ' + detail)); };
const root = path.join(__dirname, '..');

(async () => {
  // The test can tell: on a Node without SlowBuffer, loading the JWT library alone still crashes.
  const native = typeof require('buffer').SlowBuffer === 'function';
  if (!native) {
    let crashed = false;
    try { execFileSync(process.execPath, ['-e', "require('jsonwebtoken')"], { cwd: root, stdio: 'pipe' }); } catch (e) { crashed = true; }
    check('without the fix, Node ' + process.version + ' cannot load jsonwebtoken (so this test means something)', crashed, 'it loaded');
  } else {
    console.log('note  Node ' + process.version + ' still has SlowBuffer; the fix stays out of the way');
  }

  require('../node-compat');
  check('buffer.SlowBuffer is there after the fix', typeof require('buffer').SlowBuffer === 'function', typeof require('buffer').SlowBuffer);

  // A token signed and checked by the same libraries firebase-admin uses.
  const jwt = require('jsonwebtoken');
  const token = jwt.sign({ email: 'someone@example.com' }, 'test-secret', { algorithm: 'HS256' });
  let ok = false, detail = '';
  try { ok = jwt.verify(token, 'test-secret').email === 'someone@example.com'; } catch (e) { detail = e.message; }
  check('jsonwebtoken signs and checks a token', ok, detail);
  let refused = false;
  try { jwt.verify(token, 'wrong-secret'); } catch (e) { refused = e.name === 'JsonWebTokenError'; }
  check('a token with the wrong signature is refused (the constant-time compare runs)', refused, 'accepted');

  // firebase-admin's verifyIdToken gets as far as reading the token: a bad one is an auth error, not a crash.
  const admin = require('firebase-admin');
  const app = admin.initializeApp({ projectId: 'node-compat-test' }, 'node-compat-test');
  let code = '';
  try { await app.auth().verifyIdToken('not-a-token'); code = 'accepted'; } catch (e) { code = (e.errorInfo && e.errorInfo.code) || e.name + ': ' + e.message; }
  check('verifyIdToken refuses a bad token with an auth error', /^auth\//.test(code), code);

  // server.js loads the fix before anything that can load firebase-admin.
  const src = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  const fix = src.indexOf("require('./node-compat')");
  const fb = src.indexOf("require('firebase-admin')");
  check('server.js requires node-compat before firebase-admin', fix !== -1 && fb !== -1 && fix < fb && fix < src.indexOf('require(', src.indexOf('\n') + 1) + 1, 'node-compat at ' + fix + ', firebase-admin at ' + fb);

  console.log(failed ? failed + ' failed' : 'all passed');
  process.exit(failed ? 1 : 0);
})();
