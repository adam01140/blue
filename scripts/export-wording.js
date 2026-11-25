#!/usr/bin/env node
// Every word FormStar shows in its interviews, for the attorney review (business/PLAN.md step 0.3).
//
//   node scripts/export-wording.js            (in website/)
//
// Reads the live catalog (public/data/catalog.json) and each live interview's published definition
// (public/Forms/<folder>/gui.json) and writes business/attorney-review/interview-wording.html: the form
// descriptions people choose from, then every interview's questions, help text, eligibility stops and
// end-of-interview instructions. Wording shared by several interviews is printed once, with the other
// interviews listed under it. Every entry has a reference number (Q-0001, H-0001, S-0001, C-0001) so the
// reviewer can cite it. Run it again after wording changes; numbers follow catalog order, so they shift
// when interviews are added.

const fs = require('fs');
const path = require('path');

const WEBSITE = path.resolve(__dirname, '..');
const OUT = path.resolve(WEBSITE, '..', 'business', 'attorney-review', 'interview-wording.html');
const catalog = JSON.parse(fs.readFileSync(path.join(WEBSITE, 'public', 'data', 'catalog.json'), 'utf8'));

const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Wording may carry a little HTML (links, emphasis). Show it as text: a link keeps its address.
function plain(s) {
  return String(s == null ? '' : s)
    .replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (m, href, text) => {
      const t = text.replace(/<[^>]+>/g, '').trim();
      return href.startsWith('tel:') || t === href ? t : t + ' (' + href + ')';
    })
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .trim();
}
const html = s => esc(plain(s)).replace(/\n/g, '<br>');
const norm = s => plain(s).replace(/\s+/g, ' ').trim();

const TYPE = {
  text: 'Short answer', bigParagraph: 'Long answer', date: 'Date', money: 'Amount',
  dropdown: 'Choose one', radio: 'Choose one', checkbox: 'Tick all that apply', number: 'Number',
  multipleTextboxes: 'Several answers', numberedDropdown: 'A list (how many, then each one)',
  email: 'Email', phone: 'Phone', label: 'Short answer'
};

function choices(q) {
  const opts = (q.options || []).map(o => typeof o === 'string' ? o : (o && (o.label || o.value)) || '').filter(Boolean);
  return opts.map(norm);
}
function fieldLabels(q) {
  const list = q.allFieldsInOrder && q.allFieldsInOrder.length ? q.allFieldsInOrder : (q.textboxes || []);
  return list.map(f => norm(f.label || '')).filter(Boolean);
}
function subtitleOf(q) {
  const s = q.subtitle;
  return s && s.enabled && s.text ? norm(s.text) : '';
}

// ---------------------------------------------------------------- the interviews, in catalog order
const interviews = [];
for (const cat of catalog.categories) {
  for (const form of cat.forms || []) {
    if (form.status !== 'live' || !form.url) continue;
    const m = /^\/Forms\/([^/]+)\//.exec(form.url);
    if (!m) continue;
    const file = path.join(WEBSITE, 'public', 'Forms', m[1], 'gui.json');
    if (!fs.existsSync(file)) { console.warn('No gui.json for', form.id); continue; }
    interviews.push({ cat, form, folder: m[1], gui: JSON.parse(fs.readFileSync(file, 'utf8')) });
  }
}

// ---------------------------------------------------------------- collect, printing shared wording once
const counters = { Q: 0, H: 0, S: 0, C: 0 };
const ref = k => k + '-' + String(++counters[k]).padStart(4, '0');
const seen = new Map();          // key -> entry (the first place it appeared)
const stops = [];                // eligibility stops and warnings
const checklists = [];           // end-of-interview instructions
const stopSeen = new Map();
const checkSeen = new Map();

function nameOf(iv) { return iv.form.title + (iv.form.code ? ' (' + iv.form.code + ')' : ''); }

for (const iv of interviews) {
  const g = iv.gui;
  const byId = new Map();
  for (const s of g.sections || []) for (const q of s.questions || []) byId.set(String(q.questionId), { q, s });
  const qText = id => { const hit = byId.get(String(id)); return hit ? norm(hit.q.text) : 'question ' + id; };

  iv.sections = [];
  iv.shared = 0;
  for (const s of g.sections || []) {
    const sec = { name: norm(s.sectionName), entries: [] };
    for (const q of s.questions || []) {
      const text = norm(q.text);
      const help = subtitleOf(q);
      const ch = choices(q);
      const fields = fieldLabels(q);
      const key = [text, help, ch.join('|'), fields.join('|')].join('\u0001');
      if (seen.has(key)) {
        const first = seen.get(key);
        if (first.iv !== iv && !first.also.includes(iv)) first.also.push(iv);
        iv.shared++;
        continue;
      }
      const entry = {
        id: ref(help ? 'H' : 'Q'), iv, text, help, type: TYPE[q.type] || q.type, choices: ch, fields,
        list: q.type === 'numberedDropdown' ? { title: norm(q.entryTitle || ''), min: q.min, max: q.max } : null,
        also: []
      };
      seen.set(key, entry);
      sec.entries.push(entry);

      // A stop tied to one earlier answer (generate.js checkAlertLogic: Next keeps the person on the page).
      const al = q.alertLogic;
      if (al && al.enabled) for (const c of al.conditions || []) {
        if (!c.message) continue;
        addStop(iv, [{ q: qText(c.prevQuestion), op: 'is', value: c.prevAnswer }], norm(c.message));
      }
      // Instructions added to the final checklist by an earlier answer.
      const cl = q.checklistLogic;
      if (cl && cl.enabled) for (const c of cl.conditions || []) {
        for (const item of c.checklistItems || []) addCheck(iv, qText(c.prevQuestion), c.prevAnswer, norm(item));
      }
    }
    if (sec.entries.length) iv.sections.push(sec);
  }
  // Stops that depend on several answers at once.
  for (const r of g.alertRules || []) {
    if (!r.message) continue;
    addStop(iv, (r.conditions || []).map(c => ({ q: qText(c.questionId), op: c.op, value: c.value })), norm(r.message),
      r.mode === 'any' ? 'any' : 'all');
  }
  for (const item of g.checklistItems || []) addCheck(iv, '', '', norm(typeof item === 'string' ? item : item.text || ''));
}

function addStop(iv, conds, message, mode) {
  const key = message + '\u0001' + JSON.stringify(conds);
  if (stopSeen.has(key)) { const e = stopSeen.get(key); if (e.iv !== iv && !e.also.includes(iv)) e.also.push(iv); return; }
  const e = { id: ref('S'), iv, conds, message, mode: mode || 'all', also: [] };
  stopSeen.set(key, e); stops.push(e);
}
function addCheck(iv, question, answer, item) {
  if (!item) return;
  const key = item + '\u0001' + question + '\u0001' + answer;
  if (checkSeen.has(key)) { const e = checkSeen.get(key); if (e.iv !== iv && !e.also.includes(iv)) e.also.push(iv); return; }
  const e = { id: ref('C'), iv, question, answer, item, also: [] };
  checkSeen.set(key, e); checklists.push(e);
}

// ---------------------------------------------------------------- render
const OP = { is: 'is', isNot: 'is not', equals: 'is', notEquals: 'is not', contains: 'includes', notContains: 'does not include',
  gt: 'is more than', lt: 'is less than', gte: 'is at least', lte: 'is at most', answered: 'is answered', empty: 'is blank' };
// "Q is not A and Q is not B" reads as "Q is not any of A, B".
function groupConds(conds) {
  const out = [];
  for (const c of conds) {
    const last = out[out.length - 1];
    const value = c.value == null ? '' : c.value;
    if (last && last.q === c.q && last.op === c.op && value !== '') last.values.push(value);
    else out.push({ q: c.q, op: c.op, values: value === '' ? [] : [value] });
  }
  return out;
}
const also = e => e.also.length
  ? '<p class="also">Also in: ' + e.also.map(iv => esc(nameOf(iv))).join('; ') + '</p>' : '';
const anchor = iv => 'iv-' + iv.form.id;

let body = '';
let toc = '';

// Part 1: what people choose from
body += '<section id="part1"><h2>Part 1. Form descriptions people choose from</h2>' +
  '<p class="lede">The catalog is a menu: a person opens a category and picks a form by its title and one-line ' +
  'description. Nothing on the site chooses a form for them. This is every category\'s wording and every live ' +
  'form\'s description, as the site shows it.</p>';
for (const cat of catalog.categories) {
  const live = (cat.forms || []).filter(f => f.status === 'live' && f.url);
  if (!live.length) continue;
  body += '<div class="cat"><h3>' + esc(cat.name) + (cat.listed === false ? ' <span class="flag">built, not shown in the menus</span>' : '') + '</h3>' +
    '<dl class="catmeta">' +
    (cat.menu ? '<dt>Menu line</dt><dd>' + html(cat.menu) + '</dd>' : '') +
    (cat.intro ? '<dt>Category page</dt><dd>' + html(cat.intro) + '</dd>' : '') +
    (cat.note ? '<dt>Notice on the page</dt><dd>' + html(cat.note) + '</dd>' : '') +
    (cat.prepare ? '<dt>Before you start</dt><dd>' + (Array.isArray(cat.prepare) ? cat.prepare.map(html).join('<br>') : html(typeof cat.prepare === 'string' ? cat.prepare : JSON.stringify(cat.prepare))) + '</dd>' : '') +
    '</dl><table class="forms"><thead><tr><th>Form</th><th>Description</th><th>Forms it fills</th></tr></thead><tbody>';
  for (const f of live) {
    body += '<tr><td><a href="#iv-' + esc(f.id) + '">' + esc(f.title) + '</a>' + (f.code ? '<br><span class="code">' + esc(f.code) + '</span>' : '') + '</td>' +
      '<td>' + html(f.summary || '') + '</td><td class="inc">' + esc((f.includes || []).join(', ')) + '</td></tr>';
  }
  body += '</tbody></table></div>';
}
body += '</section>';

// Part 2: stops and warnings
body += '<section id="part2"><h2>Part 2. Eligibility stops</h2>' +
  '<p class="lede">Shown when the person presses Next after an answer that means the form does not fit their ' +
  'situation. The message stays, and the person stays on that page, until they change the answer that raised it. ' +
  'Most quote the form\'s own instructions.</p>';
for (const e of stops) {
  const joiner = e.mode === 'any' ? ' <i>or</i> ' : ' <i>and</i> ';
  body += '<div class="entry"><div class="ref">' + e.id + '</div><div class="what">' +
    '<p class="where">' + esc(nameOf(e.iv)) + '</p>' +
    '<p class="when">When: ' + groupConds(e.conds).map(c => '&ldquo;' + esc(c.q) + '&rdquo; ' + (c.values.length > 1
        ? (/not/i.test(c.op) ? (e.mode === 'any' ? 'is not one of ' : 'is none of ') : (e.mode === 'any' ? 'is any of ' : 'is all of '))
        : esc(OP[c.op] || c.op) + ' ') +
      c.values.map(v => '&ldquo;' + esc(norm(v)) + '&rdquo;').join(', ')).join(joiner) + '</p>' +
    '<p class="msg">' + html(e.message) + '</p>' + also(e) + '</div></div>';
}
body += '</section>';

// Part 3: end-of-interview instructions
body += '<section id="part3"><h2>Part 3. Instructions on the last page</h2>' +
  '<p class="lede">When a person finishes, the last page lists what to do with the papers. These items are ' +
  'added by their answers.</p>';
for (const e of checklists) {
  body += '<div class="entry"><div class="ref">' + e.id + '</div><div class="what">' +
    '<p class="where">' + esc(nameOf(e.iv)) + (e.question ? ' &middot; when &ldquo;' + esc(e.question) + '&rdquo; is &ldquo;' + esc(norm(e.answer)) + '&rdquo;' : '') + '</p>' +
    '<p class="msg">' + html(e.item) + '</p>' + also(e) + '</div></div>';
}
body += '</section>';

// Part 5 (printed before Part 4 since it is short): what the site says about itself.
const SITE_PAGES = [
  ['Home page', 'index.html'], ['Disclaimer', 'Pages/disclaimer.html'], ['About', 'Pages/about.html'],
  ['FAQ', 'Pages/FAQ.html'], ['Contact', 'Pages/contact.html'], ['Footer (every page)', 'partials/footer.html']
];
function pageText(file) {
  let s = fs.readFileSync(path.join(WEBSITE, 'public', file), 'utf8');
  const main = /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(s);
  if (main) s = main[1];
  s = s.replace(/<!-- fs:header -->[\s\S]*?<!-- \/fs:header -->/g, '')
    .replace(/<(script|style|svg|form|template|noscript)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  const out = [];
  const re = /<(h[1-4]|p|li|dt|dd|summary|figcaption|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = re.exec(s))) {
    const t = norm(m[2]);
    if (!t) continue;
    out.push(/^h/i.test(m[1]) ? '<p class="q">' + esc(t) + '</p>' : '<p>' + (m[1].toLowerCase() === 'li' ? '&bull; ' : '') + esc(t) + '</p>');
  }
  return out.join('');
}
let sitePart = '<section id="part5"><h2>Part 5. What the site says about itself</h2>' +
  '<p class="lede">The text of the pages that describe the service, as they read today. The draft terms and privacy ' +
  'policy (separate documents in this packet) must agree with them.</p>';
for (const [label, file] of SITE_PAGES) {
  if (!fs.existsSync(path.join(WEBSITE, 'public', file))) continue;
  sitePart += '<div class="sitepage"><h3>' + esc(label) + ' <span class="code">' + esc(file) + '</span></h3>' + pageText(file) + '</div>';
}
sitePart += '</section>';
body += sitePart;

// Part 4: every interview
body += '<section id="part4"><h2>Part 4. Every interview, question by question</h2>' +
  '<p class="lede">Each interview\'s questions in the order people see them (a question only appears when ' +
  'earlier answers make it apply). <b>H-</b> entries have help text under the question; <b>Q-</b> entries ' +
  'have none. A question that appeared in an earlier interview with the same wording and help is not repeated; ' +
  'its first entry lists the other interviews that use it.</p>';
let curCat = null;
for (const iv of interviews) {
  if (iv.cat !== curCat) {
    curCat = iv.cat;
    body += '<h3 class="catrule">' + esc(curCat.name) + '</h3>';
    toc += (toc ? '</ul></li>' : '') + '<li>' + esc(curCat.name) + '<ul>';
  }
  const n = iv.sections.reduce((a, s) => a + s.entries.length, 0);
  toc += '<li><a href="#' + anchor(iv) + '">' + esc(nameOf(iv)) + '</a></li>';
  body += '<div class="iv" id="' + anchor(iv) + '"><h3>' + esc(nameOf(iv)) +
    (iv.cat.listed === false ? ' <span class="flag">not shown in the menus yet</span>' : '') + '</h3>' +
    '<p class="ivmeta">Fills: ' + esc((iv.form.includes || []).join(', ')) + '. ' + n + ' new ' + (n === 1 ? 'entry' : 'entries') +
    (iv.shared ? '; ' + iv.shared + ' more shared with interviews above' : '') + '.</p>';
  for (const sec of iv.sections) {
    body += '<h4>' + esc(sec.name) + '</h4>';
    for (const e of sec.entries) {
      let detail = '<span class="type">' + esc(e.type) + '</span>';
      if (e.list) detail += ' <span class="type">' + esc(e.list.title || 'Entry') + (e.list.max ? ', up to ' + e.list.max : '') + '</span>';
      body += '<div class="entry' + (e.help ? ' has-help' : '') + '"><div class="ref">' + e.id + '</div><div class="what">' +
        '<p class="q">' + html(e.text) + ' ' + detail + '</p>' +
        (e.help ? '<p class="help">' + html(e.help) + '</p>' : '') +
        (e.choices.length ? '<p class="choices">Choices: ' + e.choices.map(esc).join(' &middot; ') + '</p>' : '') +
        (e.fields.length > 1 || (e.fields.length === 1 && e.fields[0] !== e.text) ? '<p class="choices">Boxes: ' + e.fields.map(esc).join(' &middot; ') + '</p>' : '') +
        also(e) + '</div></div>';
    }
  }
  body += '</div>';
}
toc += '</ul></li>';
body += '</section>';

const totals = interviews.length + ' interviews; ' + counters.H + ' questions with help text (H-), ' + counters.Q +
  ' without (Q-), ' + counters.S + ' eligibility stops (S-), ' + counters.C + ' last-page instructions (C-)';
const generated = new Date().toISOString().slice(0, 10);

const page = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>FormStar interview wording</title>
<style>
:root { --ink:#0b2447; --text:#1d2433; --muted:#5b6474; --line:#dfe3ea; --soft:#f5f7fb; --help:#f2f6ff; --gold:#c8961e; --flag:#8a4b00; --flagbg:#fff3df; }
* { box-sizing: border-box; }
body { margin:0; background:#fff; color:var(--text); font:15px/1.5 Inter, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
main { max-width: 880px; margin: 0 auto; padding: 32px 16px 64px; }
h1 { color:var(--ink); font-size: 30px; line-height:1.2; margin: 0 0 8px; }
h2 { color:var(--ink); font-size: 22px; margin: 40px 0 8px; padding-top: 8px; border-top: 3px solid var(--ink); }
h3 { color:var(--ink); font-size: 18px; margin: 28px 0 6px; }
h3.catrule { font-size: 13px; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); border-bottom: 1px solid var(--line); padding-bottom: 4px; margin-top: 40px; }
h4 { font-size: 14px; color: var(--ink); margin: 18px 0 6px; }
p { margin: 0 0 6px; }
.lede, .ivmeta, .where, .when { color: var(--muted); }
.ivmeta { font-size: 13px; }
.flag { font-size: 12px; font-weight: 600; color: var(--flag); background: var(--flagbg); padding: 2px 8px; border-radius: 99px; vertical-align: middle; }
.entry { display: grid; grid-template-columns: 64px 1fr; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--line); break-inside: avoid; }
.ref { font: 600 12px/1.6 ui-monospace, Menlo, Consolas, monospace; color: var(--muted); }
.has-help .ref { color: var(--ink); }
.q { font-weight: 600; }
.type { font-size: 12px; font-weight: 500; color: var(--muted); background: var(--soft); border-radius: 4px; padding: 1px 6px; white-space: nowrap; }
.help { background: var(--help); border-left: 3px solid var(--ink); padding: 6px 10px; border-radius: 0 6px 6px 0; }
.msg { border-left: 3px solid var(--gold); padding: 2px 10px; }
.choices, .also { font-size: 13px; color: var(--muted); }
.also { font-style: italic; }
table.forms { width: 100%; border-collapse: collapse; font-size: 14px; margin: 8px 0 0; }
table.forms th, table.forms td { text-align: left; vertical-align: top; padding: 6px 8px; border-bottom: 1px solid var(--line); }
table.forms th { background: var(--soft); color: var(--ink); font-size: 12px; text-transform: uppercase; letter-spacing: .04em; }
td.inc { font-size: 12px; color: var(--muted); width: 28%; }
.code { font-size: 12px; color: var(--muted); }
dl.catmeta { margin: 0; display: grid; grid-template-columns: 150px 1fr; gap: 4px 12px; font-size: 14px; }
dl.catmeta dt { color: var(--muted); }
dl.catmeta dd { margin: 0; }
nav.toc ul { padding-left: 18px; margin: 4px 0; }
nav.toc > ul > li { margin-top: 6px; font-weight: 600; color: var(--ink); }
nav.toc li li { font-weight: 400; }
a { color: var(--ink); }
.summary { background: var(--soft); border-radius: 8px; padding: 12px 16px; }
@media (max-width: 600px) { .entry { grid-template-columns: 1fr; gap: 2px; } dl.catmeta { grid-template-columns: 1fr; } td.inc { display: none; } }
@media print {
  body { font-size: 10.5pt; }
  main { max-width: none; padding: 0; }
  h2 { break-before: page; }
  .iv { break-before: page; }
  a { text-decoration: none; }
  .help { background: #f2f6ff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}
@page { size: letter; margin: 0.6in 0.6in 0.7in; }
.only-key #part4, .only-key .toc-part4 { display: none; }
.only-questions #part1, .only-questions #part2, .only-questions #part3, .only-questions #part5,
.only-questions .toc-key { display: none; }
</style></head>
<body><script>
// ?part=key prints Parts 1, 2, 3 and 5 only; ?part=questions prints Part 4 only (build-packet.js).
try { var part = new URLSearchParams(location.search).get('part'); if (part) document.documentElement.className = 'only-' + part; } catch (e) {}
</script><main>
<h1>FormStar: every word in the interviews</h1>
<p class="lede">Prepared for the attorney review (business plan step 0.3). Generated ${generated} from the live site.</p>
<div class="summary"><p><b>${esc(totals)}.</b></p>
<p>Every entry has a reference number to cite in comments. Parts 1, 2, 3 and 5 are short and carry the wording most
likely to raise a question: how forms are described, when the site tells someone a form does not fit, what it tells them
to do after, and how the site describes itself. Part 4 is the full reference (in print, its own file).</p></div>
<nav class="toc"><h2 style="break-before:auto">Contents</h2><ul>
<li class="toc-key"><a href="#part1">Part 1. Form descriptions people choose from</a></li>
<li class="toc-key"><a href="#part2">Part 2. Eligibility stops</a></li>
<li class="toc-key"><a href="#part3">Part 3. Instructions on the last page</a></li>
<li class="toc-key"><a href="#part5">Part 5. What the site says about itself</a></li>
<li class="toc-part4"><a href="#part4">Part 4. Every interview, question by question</a><ul>${toc}</ul></li>
</ul></nav>
${body}
</main></body></html>
`;

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, page);
console.log('Wrote', path.relative(path.resolve(WEBSITE, '..'), OUT), '(' + Math.round(page.length / 1024) + ' KB):', totals);
