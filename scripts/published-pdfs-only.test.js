'use strict';
// published-pdfs-only.js: a deploy never ships a FormWiz GUI template newer than the live pages that fill it.
// Run: node website/scripts/published-pdfs-only.test.js (a throwaway git repo in the system temp folder).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { main } = require('./published-pdfs-only');

let failed = 0;
function check(name, fn) { try { fn(); console.log('ok    ' + name); } catch (e) { failed++; console.log('FAIL  ' + name + ': ' + e.message); } }

const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'published-pdfs-only-'));
const git = (...a) => execFileSync('git', ['-C', repo].concat(a), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const put = (rel, text) => { const p = path.join(repo, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
const staged = (rel) => git('show', ':' + rel);
git('init', '-q'); git('config', 'user.email', 't@example.invalid'); git('config', 'user.name', 't');
put('tools/FormWiz GUI/divfl150.pdf', 'OLD FL-150');
put('tools/live-sites/divorce/divfl150.pdf', 'OLD FL-150');
put('tools/FormWiz GUI/dv300fl150.pdf', 'OLD FL-150 (DV-300)');
put('tools/live-sites/dv300/dv300fl150.pdf', 'OLD FL-150 (DV-300)');
put('tools/FormWiz GUI/shared.pdf', 'A');
put('tools/live-sites/one/shared.pdf', 'A');
put('tools/live-sites/two/shared.pdf', 'A2');
put('tools/FormWiz GUI/fresh.pdf', 'ONLY A TEMPLATE');
git('add', '-A'); git('commit', '-q', '-m', 'deployed');
// The edition swap rewrites every template; only DV-300 is republished (its live copy moves with it).
put('tools/FormWiz GUI/divfl150.pdf', 'NEW FL-150');
put('tools/FormWiz GUI/dv300fl150.pdf', 'NEW FL-150 (DV-300)');
put('tools/live-sites/dv300/dv300fl150.pdf', 'NEW FL-150 (DV-300)');
put('tools/FormWiz GUI/shared.pdf', 'B');
put('tools/FormWiz GUI/fresh.pdf', 'A NEW TEMPLATE');
put('tools/FormWiz GUI/brand-new.pdf', 'NEVER PUBLISHED');
git('add', '-A');
const r = main(['--repo', repo]);

check('a template whose interview is not republished is committed as published', () => {
  assert.strictEqual(staged('tools/FormWiz GUI/divfl150.pdf'), 'OLD FL-150');
  assert.strictEqual(fs.readFileSync(path.join(repo, 'tools/FormWiz GUI/divfl150.pdf'), 'utf8'), 'NEW FL-150', 'the working file must stay');
  assert.deepStrictEqual(r.kept.map((k) => k.path), ['tools/FormWiz GUI/divfl150.pdf']);
});
check('a template republished with its interview goes out', () => {
  assert.strictEqual(staged('tools/FormWiz GUI/dv300fl150.pdf'), 'NEW FL-150 (DV-300)');
});
check('published copies that differ from one another: committed as staged, and said', () => {
  assert.strictEqual(staged('tools/FormWiz GUI/shared.pdf'), 'B');
  assert.deepStrictEqual(r.mixed.map((m) => m.path), ['tools/FormWiz GUI/shared.pdf']);
});
check('a template no interview publishes goes out as staged', () => {
  assert.strictEqual(staged('tools/FormWiz GUI/fresh.pdf'), 'A NEW TEMPLATE');
  assert.strictEqual(staged('tools/FormWiz GUI/brand-new.pdf'), 'NEVER PUBLISHED');
});
check('the next deploy after divorce republishes ships the new template', () => {
  put('tools/live-sites/divorce/divfl150.pdf', 'NEW FL-150');
  git('add', '-A');
  main(['--repo', repo]);
  assert.strictEqual(staged('tools/FormWiz GUI/divfl150.pdf'), 'NEW FL-150');
});
check('--dry changes nothing', () => {
  git('reset', '-q');
  put('tools/live-sites/divorce/divfl150.pdf', 'OLD FL-150');
  git('add', '-A');
  git('commit', '-q', '-m', 'x');
  put('tools/FormWiz GUI/divfl150.pdf', 'NEWER');
  git('add', '-A');
  const d = main(['--repo', repo, '--dry']);
  assert.strictEqual(d.kept.length, 1);
  assert.strictEqual(staged('tools/FormWiz GUI/divfl150.pdf'), 'NEWER');
});
check('--all puts right a template already committed ahead of its interview', () => {
  git('reset', '-q');
  put('tools/FormWiz GUI/divfl150.pdf', 'COMMITTED TOO EARLY');
  git('add', '-A'); git('commit', '-q', '-m', 'too early');
  main(['--repo', repo]);
  assert.strictEqual(staged('tools/FormWiz GUI/divfl150.pdf'), 'COMMITTED TOO EARLY', 'without --all nothing staged is looked at');
  const a = main(['--repo', repo, '--all']);
  assert.deepStrictEqual(a.kept.map((k) => k.path), ['tools/FormWiz GUI/divfl150.pdf']);
  assert.strictEqual(staged('tools/FormWiz GUI/divfl150.pdf'), 'OLD FL-150');
});
check('commit-finished.sh runs it after staging, before the secret scan', () => {
  const s = fs.readFileSync(path.join(__dirname, 'commit-finished.sh'), 'utf8');
  const a = s.indexOf('\nnode website/scripts/published-pdfs-only.js');
  assert.ok(a > s.indexOf('\ngit add -A') && a < s.indexOf('if ! node website/scripts/staged-secrets.js'), 'not between git add -A and the secret scan');
});

fs.rmSync(repo, { recursive: true, force: true });
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
