#!/usr/bin/env node
/**
 * The secret scan before a commit (website/scripts/commit-finished.sh), December 25, 2026.
 *
 * gitleaks scans what is staged. Every interview page carries the Firebase web config (apiKey "AIza..."), which the
 * browser needs and which is public by design: it is already in every committed page and in the deployed public
 * repository. A new interview (FW-002-GC) brings it in new files, so gitleaks flags it and the commit stopped, though
 * nothing new would go out. deploy-form-star.sh already lets a finding through when the same value is already in the
 * deployed repository; this does the same for a commit: a finding passes only when the same value is already in a
 * committed file (HEAD). Anything else stops the commit, named by rule and place, never by value.
 *
 *   node website/scripts/staged-secrets.js            exit 0: nothing new; 2: something new; 1: the scan didn't run
 *   (run in the repository, with the files staged)
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'staged-secrets-'));
const report = path.join(dir, 'report.json');
try {
  const scan = spawnSync('gitleaks', ['protect', '--staged', '--no-banner', '--report-format', 'json', '--report-path', report], { encoding: 'utf8' });
  if (scan.error) { console.error('gitleaks did not run: ' + scan.error.message); process.exit(1); }
  let findings = [];
  try { findings = JSON.parse(fs.readFileSync(report, 'utf8') || '[]') || []; } catch (e) {
    if (scan.status !== 0) { console.error('gitleaks failed and wrote no report: ' + String(scan.stderr || '').trim().slice(-300)); process.exit(1); }
  }
  const known = new Map();
  const isCommitted = (s) => {
    if (!known.has(s)) known.set(s, spawnSync('git', ['grep', '-qF', '-e', s, 'HEAD', '--'], { stdio: 'ignore' }).status === 0);
    return known.get(s);
  };
  const fresh = findings.filter((f) => !f.Secret || !isCommitted(f.Secret));
  if (!findings.length) { console.log('secret scan: nothing found'); process.exit(0); }
  if (!fresh.length) {
    console.log('secret scan: ' + findings.length + ' finding(s), ' + known.size + ' distinct value(s), all already in committed files (like the Firebase web key every page carries)');
    process.exit(0);
  }
  fresh.slice(0, 20).forEach((f) => console.error('  new secret? ' + f.RuleID + '  ' + f.File + ':' + f.StartLine));
  console.error('secret scan: ' + fresh.length + ' new');
  process.exit(2);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
