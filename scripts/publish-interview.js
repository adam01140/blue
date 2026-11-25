#!/usr/bin/env node
/**
 * Publishes a finished interview from the tools pipeline onto the website, free to use:
 *
 *   node scripts/publish-interview.js <live-site name> <catalog form id>
 *   node scripts/publish-interview.js dv-restraining-order-packet dv-packet
 *
 * 1. Copies tools/live-sites/<name>/ (built by the tools "publish-live-site" step) to
 *    public/Forms/<name>/.
 * 2. Marks the form "live" in public/data/catalog.json, pointing at /Forms/<name>/section.html.
 * 3. Rebuilds the catalog pages and syncs the layout, which gives the interview the FormStar look,
 *    a free "download your forms" finish, and (on safety pages) the Quick exit button.
 *
 * The interview fills its PDFs by POSTing to /edit_pdf; the website hands those requests to the
 * tools fill engine (TOOLS_URL, see server.js), so the filled forms match the audited pipeline.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const [name, formId] = process.argv.slice(2);
if (!name || !formId) {
  console.error('Usage: node scripts/publish-interview.js <live-site name> <catalog form id>');
  process.exit(1);
}
const SRC = path.join(__dirname, '..', '..', 'tools', 'live-sites', name);
const DEST = path.join(__dirname, '..', 'public', 'Forms', name);
const CATALOG = path.join(__dirname, '..', 'public', 'data', 'catalog.json');
if (!fs.existsSync(path.join(SRC, 'live-site.json'))) {
  console.error(`No published live site at ${SRC} (run the tools publish step first).`);
  process.exit(1);
}
// Several forms can be finished at once (one agent per form), and each publish rewrites the
// catalog and every page: one at a time, behind a lock folder, or one publish's catalog change can
// overwrite another's. The lock names its holder and is taken over only once that process is gone:
// "older than five minutes" took it from publishes still running, since on a busy Mac rebuilding the
// pages alone takes more than seven (November 22, 2026). A lock naming nobody (made by hand, or by
// an older copy of this script) is left for 30 minutes.
const LOCK = path.join(__dirname, '..', '.publish.lock');
const HOLDER = path.join(LOCK, 'pid');
function abandoned() {
  let pid = 0;
  try { pid = parseInt(fs.readFileSync(HOLDER, 'utf8'), 10) || 0; } catch (e) { /* names nobody */ }
  if (!pid) return Date.now() - fs.statSync(LOCK).mtimeMs > 30 * 60 * 1000;
  try { process.kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; } // signal 0 only asks whether it runs
}
for (const started = Date.now(); ;) {
  try { fs.mkdirSync(LOCK); fs.writeFileSync(HOLDER, String(process.pid)); break; } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    try { if (abandoned()) { fs.rmSync(LOCK, { recursive: true, force: true }); continue; } } catch (e2) { continue; }
    if (Date.now() - started > 45 * 60 * 1000) { console.error(`Another publish has held ${LOCK} for 45 minutes.`); process.exit(1); }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
  }
}
// Only this publish's own lock is released.
process.on('exit', () => {
  try { if (fs.readFileSync(HOLDER, 'utf8') === String(process.pid)) fs.rmSync(LOCK, { recursive: true, force: true }); } catch (e) { /* gone already */ }
});
const catalog = JSON.parse(fs.readFileSync(CATALOG, 'utf8'));
const entry = catalog.categories.flatMap((c) => c.forms.map((f) => ({ f, c }))).find((x) => x.f.id === formId);
if (!entry) {
  console.error(`No form "${formId}" in data/catalog.json. Add it to a category first.`);
  process.exit(1);
}

fs.rmSync(DEST, { recursive: true, force: true });
fs.cpSync(SRC, DEST, { recursive: true });
const manifest = JSON.parse(fs.readFileSync(path.join(SRC, 'live-site.json'), 'utf8'));
const page = fs.existsSync(path.join(DEST, 'section.html')) ? 'section.html' : 'question.html';
entry.f.status = 'live';
entry.f.url = `/Forms/${name}/${page}`;
entry.f.publishedFrom = { liveSite: name, stamp: manifest.stamp || null, builtAt: manifest.builtAt || null };
// Written beside it and then renamed over it: a disk that fills mid-write leaves the old catalog
// whole instead of a cut-off file every page is built from.
// One space and no newline at the end, as the file is kept: two spaces made every publish a 2,357-line diff.
fs.writeFileSync(CATALOG + '.tmp', JSON.stringify(catalog, null, 1));
fs.renameSync(CATALOG + '.tmp', CATALOG);
console.log(`Copied ${name} (${fs.readdirSync(DEST).length} files) and set ${formId} live at ${entry.f.url}`);
execFileSync(process.execPath, [path.join(__dirname, 'build-catalog.js')], { stdio: 'inherit' });
