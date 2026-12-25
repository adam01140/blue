#!/usr/bin/env node
/**
 * The secret scan before a commit (scripts/staged-secrets.js, run by scripts/commit-finished.sh), December 25, 2026.
 * FW-002-GC's new pages carried the Firebase web key every page carries, and the commit stopped on it. Now a value
 * already in a committed file passes, and a new one still stops the commit, named by rule and place, never by value.
 *
 * Runs in throwaway git repositories. The made-up keys are put together at run time (this file holds none).
 *
 *   node tests/staged-secrets.test.js
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'staged-secrets.js');
let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed++; console.log((ok ? 'ok    ' : 'FAIL  ') + name + (ok || detail == null ? '' : ': ' + String(detail).slice(0, 500))); };
if (spawnSync('gitleaks', ['version'], { encoding: 'utf8' }).error) { console.log('FAIL  gitleaks is not installed'); process.exit(1); }

const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const madeUpKey = () => ['AI', 'za'].join('') + Array.from(crypto.randomBytes(35), (b) => ALPHA[b % ALPHA.length]).join('');
const page = (key) => '<script>\nconst firebaseConfig = {\n    apiKey: "' + key + '",\n    projectId: "made-up-test"\n};\n</script>\n';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'staged-secrets-test-'));
const git = (...a) => spawnSync('git', ['-c', 'user.email=test@example.invalid', '-c', 'user.name=test', '-c', 'commit.gpgsign=false'].concat(a), { cwd: tmp, encoding: 'utf8' });
const scan = () => spawnSync(process.execPath, [SCRIPT], { cwd: tmp, encoding: 'utf8' });
try {
  git('init', '-q');
  const known = madeUpKey();
  fs.writeFileSync(path.join(tmp, 'old.html'), page(known));
  git('add', '-A'); git('commit', '-q', '-m', 'a page with the web key');

  // 1. Nothing flagged.
  fs.writeFileSync(path.join(tmp, 'notes.txt'), 'plain words\n');
  git('add', '-A');
  const plain = scan();
  check('nothing flagged: the scan passes', plain.status === 0, plain.stdout + plain.stderr);
  git('commit', '-q', '-m', 'notes');

  // 2. A new page with the key the committed page already has (a new interview): it passes.
  fs.writeFileSync(path.join(tmp, 'new.html'), page(known));
  git('add', '-A');
  const same = scan();
  check('a new file with a value already committed passes', same.status === 0, same.stdout + same.stderr);
  check('and says so', /all already in committed files/.test(same.stdout), same.stdout);
  check('without printing the value', !(same.stdout + same.stderr).includes(known));
  git('commit', '-q', '-m', 'new page');

  // 3. A value no committed file has: it stops, naming the rule and the place, not the value.
  const fresh = madeUpKey();
  fs.writeFileSync(path.join(tmp, 'leak.html'), page(fresh));
  git('add', '-A');
  const leak = scan();
  check('a value no committed file has stops the commit (exit 2)', leak.status === 2, leak.stdout + leak.stderr);
  check('naming the rule and the place', /new secret\? \S+\s+leak\.html:\d+/.test(leak.stderr), leak.stderr);
  check('without printing the value', !(leak.stdout + leak.stderr).includes(fresh));

  // 4. Both at once: the new one still stops it.
  fs.writeFileSync(path.join(tmp, 'new2.html'), page(known));
  git('add', '-A');
  const both = scan();
  check('a known value and a new one together still stop it, naming only the new one', both.status === 2 && /leak\.html/.test(both.stderr) && !/new2\.html/.test(both.stderr), both.stderr);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(failed ? failed + ' failed' : 'all passed');
process.exit(failed ? 1 : 0);
