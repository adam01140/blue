#!/usr/bin/env node
'use strict';
/**
 * A deploy ships a fill template only with the interview pages that fill it (January 1, 2027).
 *
 * The fill engine on Render picks a PDF by name from tools/FormWiz GUI/ (its image leaves tools/live-sites/ out).
 * The January 1, 2027 edition swap rewrote FormWiz GUI/divfl150.pdf and 11 other FL-150 copies, and the 01:03
 * deploy pushed them while the 12 FL-150 interviews were still live on their old pages: for hours their fills put
 * the old edition's box names into the new edition's PDF, and most FL-150 boxes came out blank.
 *
 * Run after staging (commit-finished.sh). For every staged tools/FormWiz GUI/<name>.pdf that an interview publishes
 * (a staged tools/live-sites/<folder>/<name>.pdf, in any case), when no published copy has the staged bytes, the
 * commit gets the published copy instead (the working file stays as it is, for the next publish), so the deployed
 * template is the one the live pages were published with. It moves on with the interview's republish: that
 * publish writes the same bytes into its live-sites copy. Published copies that differ from one another are left
 * alone (and said).
 *
 * --all: every FormWiz GUI PDF in the index, not only the staged ones (the one-time repair of January 1, 2027, when
 *   the new FL-150s were already in the deployed commit).
 *
 * node website/scripts/published-pdfs-only.js [--repo <dir>] [--dry] [--all]
 */
const path = require('path');
const { execFileSync } = require('child_process');

function main(argv) {
  const i = argv.indexOf('--repo');
  const repo = i >= 0 ? argv[i + 1] : path.resolve(__dirname, '..', '..');
  const dry = argv.includes('--dry');
  const all = argv.includes('--all');
  const git = (args, opts = {}) => execFileSync('git', ['-C', repo].concat(args), { maxBuffer: 256 * 1024 * 1024, encoding: opts.raw ? undefined : 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  // Staged FormWiz GUI PDFs (added or changed).
  const staged = (all ? git(['ls-files', '-z', '--', 'tools/FormWiz GUI/'])
    : git(['diff', '--cached', '--name-only', '--diff-filter=AM', '-z', '--', 'tools/FormWiz GUI/']))
    .split('\0').filter((p) => /^tools\/FormWiz GUI\/[^/]+\.pdf$/i.test(p));
  if (!staged.length) return { kept: [], mixed: [] };
  // The index's blob of each path: "<mode> <sha> <stage>\t<path>".
  const index = new Map();
  git(['ls-files', '-s', '-z', '--', 'tools/FormWiz GUI/', 'tools/live-sites/']).split('\0').forEach((line) => {
    const m = line.match(/^(\d+) ([0-9a-f]{40}) \d\t(.+)$/);
    if (m) index.set(m[3], { mode: m[1], sha: m[2] });
  });
  const published = new Map(); // lower-case name -> [{ path, sha }]
  for (const [p, e] of index) {
    const m = p.match(/^tools\/live-sites\/[^/]+\/([^/]+\.pdf)$/i);
    if (!m) continue;
    const k = m[1].toLowerCase();
    if (!published.has(k)) published.set(k, []);
    published.get(k).push({ path: p, sha: e.sha });
  }
  const kept = [];
  const mixed = [];
  for (const p of staged) {
    const e = index.get(p);
    const copies = published.get(path.basename(p).toLowerCase()) || [];
    if (!e || !copies.length || copies.some((c) => c.sha === e.sha)) continue;
    const shas = new Set(copies.map((c) => c.sha));
    if (shas.size > 1) { mixed.push({ path: p, copies: copies.map((c) => c.path) }); continue; }
    const sha = copies[0].sha;
    if (!dry) git(['update-index', '--cacheinfo', e.mode + ',' + sha + ',' + p]);
    kept.push({ path: p, from: copies.map((c) => c.path) });
  }
  return { kept, mixed };
}

if (require.main === module) {
  const { kept, mixed } = main(process.argv.slice(2));
  if (kept.length) {
    console.log('fill templates kept as published (their interviews are not republished yet):');
    kept.forEach((k) => console.log('  ' + k.path.replace(/^tools\//, '') + '  (as ' + k.from[0].replace(/^tools\//, '') + ')'));
  }
  mixed.forEach((m) => console.log('  NOTE ' + m.path + ': its published copies differ (' + m.copies.join(', ') + '); committed as staged'));
}
module.exports = { main };
