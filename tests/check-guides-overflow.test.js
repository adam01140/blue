#!/usr/bin/env node
/**
 * scripts/check-guides.js lets a checklist step wait on MC-025 ("if": { "anyForms": ["MC-025"] }) when the interview
 * can draw a page for more space: an overflow link in its published gui.json (a long answer, or a caption's other
 * parties) downloads as an MC-025 sheet, which js/my-documents.js packetHas counts as MC-025, though MC-025 isn't one of
 * the blank forms data/packets.json lists (December 15, 2026: SC-136's step for its extra-parties page was refused, and
 * the guide had to wait on the answers instead).
 *
 * Runs check-guides.js --dir on a copy of every guide with one step added to two interviews' checklists, each
 * "if": { "anyForms": ["MC-025"] }: one interview with overflow links (accepted) and one with none whose packet lists
 * no MC-025 (still refused). Both are found in the published files, so the test follows the site.
 *
 *   node tests/check-guides-overflow.test.js
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const WEB = path.join(__dirname, '..');
const PUBLIC = path.join(WEB, 'public');
const GUIDES = path.join(PUBLIC, 'data', 'guides');
const packets = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data', 'packets.json'), 'utf8'));
const checklists = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data', 'checklists.json'), 'utf8'));

let failed = 0;
const check = (what, ok, detail) => { console.log((ok ? 'ok    ' : 'FAIL  ') + what + (ok || !detail ? '' : '\n        ' + detail)); if (!ok) failed++; };

const overflowLinks = (folder) => {
  try { return (JSON.parse(fs.readFileSync(path.join(PUBLIC, 'Forms', folder, 'gui.json'), 'utf8')).overflowLinks || []).length; } catch (e) { return -1; }
};
const listsMc025 = (folder) => ((packets[folder] || {}).forms || []).some((f) => String(f.code).split('/').includes('MC-025'));
const candidates = Object.keys(checklists).filter((folder) => (packets[folder] || {}).forms && packets[folder].forms.length && !listsMc025(folder)
  && fs.existsSync(path.join(GUIDES, checklists[folder].card + '.json')));
const withLinks = candidates.find((f) => overflowLinks(f) > 0);
const without = candidates.find((f) => overflowLinks(f) === 0 && checklists[f].card !== (withLinks && checklists[withLinks].card));
check('an interview with overflow links and no MC-025 in its packet list exists', !!withLinks);
check('an interview with no overflow links and no MC-025 in its packet list exists', !!without);
if (!withLinks || !without) { console.log(failed + ' failed'); process.exit(1); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'guides-mc025-'));
fs.readdirSync(GUIDES).filter((n) => n.endsWith('.json')).forEach((n) => fs.copyFileSync(path.join(GUIDES, n), path.join(tmp, n)));
const STEP = { text: 'Put the extra page right behind the form. It goes with every copy.', if: { anyForms: ['MC-025'] } };
[withLinks, without].forEach((folder) => {
  const file = path.join(tmp, checklists[folder].card + '.json');
  const g = JSON.parse(fs.readFileSync(file, 'utf8'));
  g.checklists[folder] = (g.checklists[folder] || []).concat([STEP]);
  fs.writeFileSync(file, JSON.stringify(g, null, 2));
});
const run = spawnSync(process.execPath, [path.join(WEB, 'scripts', 'check-guides.js'), '--dir', tmp], { encoding: 'utf8' });
const out = (run.stdout || '') + (run.stderr || '');
fs.rmSync(tmp, { recursive: true, force: true });

const refused = (folder) => out.split('\n').some((l) => l.indexOf(folder + '[') !== -1 && /names MC-025, which isn't in its packet/.test(l));
check(withLinks + ' (overflow links): a step waiting on MC-025 is accepted', !refused(withLinks), out.split('\n').filter((l) => l.indexOf(withLinks) !== -1).join('\n        '));
check(without + ' (no overflow links): a step waiting on MC-025 is still refused', refused(without), 'check-guides said nothing about it');
check('check-guides ran', /guide\(s\), \d+ live card\(s\)/.test(out), out.slice(-400));

console.log(failed ? failed + ' failed' : 'all passed');
process.exit(failed ? 1 : 0);
