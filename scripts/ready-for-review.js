#!/usr/bin/env node
/**
 * Which published interviews are ready for Adam's approval (owner's request, December 9, 2026): the live
 * version passed the Test Suite (test-results/<folder>.json has the live stamp; approvals.js), and Adam
 * hasn't approved that version yet. Reads the approvals from Firestore formApprovals with the server's
 * own credentials (.env), read-only. Without them (--no-firestore) it lists every form that passed.
 *
 *   node scripts/ready-for-review.js [--out <file.json>] [--no-firestore]
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PUB = path.join(ROOT, 'public');
const args = process.argv.slice(2);
const outAt = args.indexOf('--out');
const out = outAt >= 0 ? args[outAt + 1] : null;
const SITE = 'https://www.form-star.com';

function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } }

async function approvalsFromFirestore() {
  if (args.includes('--no-firestore')) return null;
  require('dotenv').config({ path: path.join(ROOT, '.env') });
  const admin = require('firebase-admin');
  if (!process.env.FIREBASE_PROJECT_ID) return null;
  admin.initializeApp({ credential: admin.credential.cert({
    project_id: process.env.FIREBASE_PROJECT_ID,
    private_key: String(process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
    client_email: process.env.FIREBASE_CLIENT_EMAIL,
  }) });
  const snap = await admin.firestore().collection('formApprovals').get();
  const all = {};
  snap.forEach((d) => { all[d.id] = d.data().approvals || {}; });
  return all;
}

(async () => {
  const catalog = readJson(path.join(PUB, 'data', 'catalog.json')) || { categories: [] };
  const byFolder = {};
  catalog.categories.forEach((c) => (c.forms || []).forEach((f) => {
    const m = /\/Forms\/([^/]+)\//.exec(f.url || '');
    if (m) byFolder[m[1]] = { code: f.code, title: f.title, category: c.title || c.name || c.id };
  }));
  const approvals = await approvalsFromFirestore();
  const ready = [];
  const counts = { liveForms: 0, passedTestSuite: 0, notPassedYet: 0, pagesPassNoScenarios: 0, passedOlderChecks: 0, scenariosShort: 0, adamAlreadyApproved: 0, readyForAdam: 0 };
  const pagesOnly = [];
  const olderChecks = [];
  const short = [];
  // The scenario rule itself (tools/check-scenarios.js: at least 3, a common one, another path and a stop), read again
  // here: on Dec 10 GC-310 passed the Test Suite with 2 scenarios and no stop, because the publish ran that check without
  // --strict, and this list named it ready (December 11, 2026). Only where the tools are (the owner's Mac).
  const scenarioRule = (() => { try { return require(path.join(ROOT, '..', 'tools', 'check-scenarios.js')).checkFolder; } catch (e) { return null; } })();
  const suite = (() => { const x = readJson(path.join(ROOT, 'test-results', '_suite.json')); return x && Array.isArray(x.always) && x.always.length ? x.always : null; })();
  for (const folder of fs.readdirSync(path.join(PUB, 'Forms')).sort()) {
    const live = readJson(path.join(PUB, 'Forms', folder, 'live-site.json'));
    if (!live || !live.stamp) continue;
    counts.liveForms++;
    const t = readJson(path.join(ROOT, 'test-results', folder + '.json'));
    if (!t || t.stamp !== live.stamp) { counts.notPassedYet++; continue; }
    // Passed only with its saved real-life scenarios among the checks (December 10, 2026; approvals.js view()).
    if (!(t.checks || []).some((c) => c && c.name === 'scenarios')) {
      counts.pagesPassNoScenarios++;
      pagesOnly.push({ code: (byFolder[folder] || {}).code || null, folder });
      continue;
    }
    // And every check the suite has today (test-results/_suite.json), as the approvals server requires.
    if (suite && !suite.every((n) => (t.checks || []).some((c) => c && c.name === n))) {
      counts.passedOlderChecks++;
      olderChecks.push({ code: (byFolder[folder] || {}).code || null, folder, missing: suite.filter((n) => !(t.checks || []).some((c) => c && c.name === n)) });
      continue;
    }
    if (scenarioRule) {
      const r = scenarioRule(folder);
      if (r.missing.length || r.wrong.length) {
        counts.scenariosShort++;
        short.push({ code: (byFolder[folder] || {}).code || null, folder, scenarios: r.count, missing: r.missing.concat(r.wrong) });
        continue;
      }
    }
    counts.passedTestSuite++;
    const adam = approvals && approvals[folder] && approvals[folder].adam;
    if (adam && adam.stamp === live.stamp) { counts.adamAlreadyApproved++; continue; }
    const cat = byFolder[folder] || {};
    ready.push({
      code: cat.code || null,
      title: cat.title || live.title,
      category: cat.category || null,
      folder,
      url: SITE + '/Forms/' + folder + '/section.html',
      version: t.version,
      stamp: live.stamp,
      testSuitePassed: t.passedAt,
      checksPassed: (t.checks || []).length,
      adamApprovedEarlierVersion: !!(adam && adam.stamp !== live.stamp),
    });
  }
  counts.readyForAdam = ready.length;
  const result = {
    generatedAt: new Date().toISOString(),
    what: 'Published interviews whose live version passed the Test Suite (every publish check, its saved real-life scenarios among them) and that Adam has not approved yet. pagesPassNoScenarios: forms whose pages pass every check but that have no saved scenarios yet, so nobody has checked their papers; they are not ready. passedOlderChecks: forms whose pass is from before a check was added; they are ready again once republished. scenariosShort: forms whose saved scenarios fall short of the rule (at least 3: a common one, another path and a stop); they are not ready.',
    adamApprovalsChecked: !!approvals,
    counts,
    readyForAdam: ready.sort((a, b) => String(a.code || a.title).localeCompare(String(b.code || b.title))),
    pagesPassNoScenarios: pagesOnly.sort((a, b) => String(a.code || a.folder).localeCompare(String(b.code || b.folder))),
    passedOlderChecks: olderChecks,
    scenariosShort: short,
  };
  const text = JSON.stringify(result, null, 2) + '\n';
  if (out) { fs.writeFileSync(out, text); console.log(out + ': ' + ready.length + ' ready for Adam (' + JSON.stringify(counts) + ')'); }
  else process.stdout.write(text);
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
