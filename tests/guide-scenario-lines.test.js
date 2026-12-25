#!/usr/bin/env node
/**
 * A change to a checklist never takes out a line a saved scenario expects (December 25, 2026). FW-001's step
 * "Attach the extra-space page (MC-025) ..." became "Attach each extra-space page (MC-025) ...", and scenario
 * 2-danielle still expected the old words. Nothing said so until the MC-025 publish ran it in Chrome, half an hour
 * in. scripts/check-guides.js now compares each guide with the committed one (git HEAD) and fails a line a scenario
 * expects that the old guide had and the new one doesn't.
 *
 * Copies only: the "before" guides and the scenarios are temporary folders (GUIDES_BEFORE_DIR, GUIDES_SCENARIOS_DIR).
 *
 *   node tests/guide-scenario-lines.test.js
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const WEB = path.join(__dirname, '..');
const GUIDES = path.join(WEB, 'public', 'data', 'guides');
const SCN = path.join(WEB, '..', 'tools', 'scenarios');
let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed++; console.log((ok ? 'ok    ' : 'FAIL  ') + name + (ok || detail == null ? '' : ': ' + String(detail).slice(0, 700))); };
const run = (env) => spawnSync(process.execPath, [path.join(WEB, 'scripts', 'check-guides.js')], { cwd: WEB, encoding: 'utf8', env: Object.assign({}, process.env, env) });

const CARD = 'fee-waivers-ask';
const FOLDER = 'request-to-waive-court-fees';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-lines-'));
try {
  const before = path.join(tmp, 'before');
  const scn = path.join(tmp, 'scenarios');
  fs.mkdirSync(before);
  fs.mkdirSync(path.join(scn, FOLDER), { recursive: true });
  fs.readdirSync(GUIDES).filter((n) => n.endsWith('.json')).forEach((n) => fs.copyFileSync(path.join(GUIDES, n), path.join(before, n)));
  const files = fs.readdirSync(path.join(SCN, FOLDER)).filter((n) => n.endsWith('.json')).sort();
  files.forEach((n) => fs.copyFileSync(path.join(SCN, FOLDER, n), path.join(scn, FOLDER, n)));

  // 1. Nothing changed: the guides are the same as "before", so no line went missing.
  const same = run({ GUIDES_BEFORE_DIR: before, GUIDES_SCENARIOS_DIR: scn });
  check('with the guides unchanged, no scenario line is reported', !/which this change took out/.test(same.stdout), same.stdout.slice(-500));

  // 2. The old guide had a line, a scenario expects it, and the published guide doesn't: it fails, naming both.
  const g = JSON.parse(fs.readFileSync(path.join(before, CARD + '.json'), 'utf8'));
  const step = (g.checklists[FOLDER] || []).find((st) => !st.if) || g.checklists[FOLDER][0];
  const OLD = 'Bring a pen with blue ink to the clerk.';
  step.text = step.text + ' ' + OLD;
  fs.writeFileSync(path.join(before, CARD + '.json'), JSON.stringify(g, null, 2));
  const sc = JSON.parse(fs.readFileSync(path.join(scn, FOLDER, files[0]), 'utf8'));
  sc.expect.checklist = sc.expect.checklist || {};
  sc.expect.checklist.has = (sc.expect.checklist.has || []).concat(OLD);
  fs.writeFileSync(path.join(scn, FOLDER, files[0]), JSON.stringify(sc, null, 1));
  const gone = run({ GUIDES_BEFORE_DIR: before, GUIDES_SCENARIOS_DIR: scn });
  check('a line the old guide had, that a scenario expects and the new guide lacks, fails check-guides', gone.status === 1, gone.stdout.slice(-500));
  check('naming the scenario and the line', new RegExp(files[0].replace(/[.]/g, '\\.') + ' expects the checklist line "' + OLD.replace(/[.]/g, '\\.') + '", which this change took out').test(gone.stdout), gone.stdout.slice(-600));

  // 3. A line worked out from answers (never in the guide's words) isn't reported.
  sc.expect.checklist.has = sc.expect.checklist.has.filter((x) => x !== OLD).concat('Superior Court in Nowhere County');
  fs.writeFileSync(path.join(scn, FOLDER, files[0]), JSON.stringify(sc, null, 1));
  const filled = run({ GUIDES_BEFORE_DIR: before, GUIDES_SCENARIOS_DIR: scn });
  check('a line filled in from answers, which no guide had, is left alone', !/Nowhere County/.test(filled.stdout), filled.stdout.slice(-500));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(failed ? failed + ' failed' : 'all passed');
process.exit(failed ? 1 : 0);
