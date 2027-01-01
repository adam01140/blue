#!/usr/bin/env node
/**
 * Builds everything the forms catalog drives, from public/data/catalog.json:
 *
 *   public/Pages/<category page>   one page per category (its forms, what to have ready, related)
 *   partials/header.html           the Forms menu (desktop and phone)   <!-- catalog:menu|mobile -->
 *   partials/footer.html           the Forms links                      <!-- catalog:footer -->
 *   index.html                     the "What do you need to file?" grid <!-- catalog:home -->
 *   Pages/forms.html               category filters, coming-soon forms  <!-- catalog:filters|soon -->
 *   data/packets.json              each live interview's blank forms and flowchart, for the cards'
 *                                  "View Form Packet Details" button (js/packet-details.js): the
 *                                  blank PDFs in public/Forms/<folder>/, the flowchart at
 *                                  /flowchart/<project> (server.js sends it on to the tools server)
 *
 *   Pages/start-<card id>.html      a card's intro page (data/guides/<card id>.json): what it does, who it
 *                                  fits, how the process works, what to have ready, time and cost; its
 *                                  Ready opens the questions. Every live card's Start opens it (owner's
 *                                  request, December 1, 2026). Rules: scripts/check-guides.js.
 *   data/checklists.json           each interview's filing checklist (the same guides), by folder, for the
 *                                  finish screen and "Your Filing Checklist.pdf" (js/my-documents.js)
 *                                  with where its forms go ("finish": the line under "Your forms are ready")
 *                                  and who to ask for help ("referral"), from the guide's "destination" and
 *                                  "referral" and data/destinations.json (scripts/destination-rules.js)
 *
 * then runs sync-layout.js so every page has the new header and footer.
 *
 *   node scripts/build-catalog.js
 *   node scripts/build-catalog.js --skip-forms   the same, but the sync leaves the interviews (public/Forms/) as they are
 *   node scripts/build-catalog.js --full         the sync goes through every page, not only the changed ones
 *   node scripts/build-catalog.js --forms <folder>[,<folder>]   those interviews' pages were just replaced: synced
 *
 * To add a form: add it to its category in catalog.json (status "soon" until it's ready). To make it
 * startable: publish the interview to public/Forms/<FORM>/, add Firestore forms/<id> (admin console),
 * set the form's "start" to that id and "status" to "live", and run this script.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
// One build at a time, and none beside a publish's catalog write or put-back: the website's publish lock (December 15,
// 2026, two-lane analysis B9). Inside publish-interview.js's hold (FORMSTAR_PUBLISH_LOCK_PID) it doesn't wait.
// Every file is written whole (B7): data/checklists.json, packets.json and search.json were written in place, and the
// finish screen of every interview (js/my-documents.js) and the content check read them meanwhile.
const LOCK = require('./publish-lock');
if (require.main === module) { try { LOCK.takeSync(LOCK.DEFAULT, { say: (m) => console.log(m) }); } catch (e) { console.error(e.message); process.exit(1); } }
const writeWhole = LOCK.writeAtomic;

const PUBLIC = path.join(__dirname, '..', 'public');
const catalog = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data', 'catalog.json'), 'utf8'));
const cats = catalog.categories;
// Cards that ask first (business/FINDING-FORMS-PLAN.md, December 1, 2026). A card with "chooser" opens a
// page of plain questions (data/choosers.json, built below into Pages/<page>) that leads to one of its
// forms. Those forms ("shownIn": the card's id) stay their own interviews, unchanged, with their own
// catalog entries (the interview's page head, My Forms, packet details), but get no card of their own.
const choosers = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data', 'choosers.json'), 'utf8'));
// Each card's guide (data/guides/<card id>.json): its intro page and its interviews' filing checklists.
const GUIDES_DIR = path.join(PUBLIC, 'data', 'guides');
const guides = {};
if (fs.existsSync(GUIDES_DIR)) fs.readdirSync(GUIDES_DIR).filter((f) => f.endsWith('.json')).forEach((f) => { guides[f.replace(/\.json$/, '')] = JSON.parse(fs.readFileSync(path.join(GUIDES_DIR, f), 'utf8')); });
// Where each interview's forms go and who to ask for help (data/destinations.json, the kinds each guide names):
// data/checklists.json gets each interview's finish line and referral, below.
const rules = require('./destination-rules');
const DESTINATIONS = rules.load(PUBLIC);
const introHref = (form) => `/Pages/start-${form.id}.html`;
const shown = (cat) => cat.forms.filter((f) => !f.shownIn);

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const isLive = (cat) => cat.forms.some((f) => f.status === 'live' && f.url);
const FREE = catalog.pricing === 'free'; // every form free for now: "Free" on every card, no prices
const isFree = (form, cat) => FREE || form.free || cat.free;
const listed = cats.filter((c) => c.listed !== false && !c.dynamic);
const liveCats = listed.filter(isLive);
const soonCats = listed.filter((c) => !isLive(c));
const pageHref = (cat) => `/Pages/${cat.page}`;
const img = (key, w = 800) => `/Images/photos/${key}-${w}.webp`;
const codes = (cat) => shown(cat).map((f) => f.code).filter(Boolean).join(', ').split(', ').slice(0, 3).join(', ');
const icon = (id, cls = '') => `<svg${cls ? ` class="${cls}"` : ''} aria-hidden="true"><use href="#${id}"/></svg>`;

function replaceBlock(text, name, body, indent = '') {
  const re = new RegExp(`([ \\t]*)<!-- catalog:${name} -->[\\s\\S]*?<!-- /catalog:${name} -->`);
  if (!re.test(text)) throw new Error(`missing <!-- catalog:${name} --> marker`);
  return text.replace(re, (m, ind) => {
    const pad = ind || indent;
    const lines = body.trim().split('\n').map((l) => (l ? pad + l : l)).join('\n');
    return `${pad}<!-- catalog:${name} -->\n${lines}\n${pad}<!-- /catalog:${name} -->`;
  });
}
function edit(rel, fn) {
  const file = path.join(PUBLIC, rel);
  const before = fs.readFileSync(file, 'utf8');
  const after = fn(before);
  if (after !== before) { writeWhole(file, after); console.log(`updated: ${rel}`); }
}

/* ---- The Forms menu -------------------------------------------------------------------------- */
const menuItem = (cat) => `<a class="fs-menu__item fs-accent-${cat.color}" href="${pageHref(cat)}">
  <span class="fs-menu__icon fs-menu__icon--accent">${icon(cat.icon)}</span>
  <span><span class="fs-menu__title">${esc(cat.name)}</span><span class="fs-menu__desc">${esc(cat.menu)}</span></span>
</a>`;
// With nothing coming soon, the menu is one list of every category in two columns and no headings
// (an empty "Coming soon" column read as broken; removed November 20, 2026, at the owner's request).
const desktopCols = soonCats.length ? `<div class="fs-menu__cols">
    <div>
      <p class="fs-menu__heading">Available now</p>
${liveCats.map(menuItem).join('\n').replace(/^/gm, '      ')}
    </div>
    <div>
      <p class="fs-menu__heading">Coming soon</p>
${soonCats.map(menuItem).join('\n').replace(/^/gm, '      ')}
    </div>
  </div>` : `<div class="fs-menu__cols fs-menu__cols--all">
${liveCats.map(menuItem).join('\n').replace(/^/gm, '    ')}
  </div>`;
// "Go to My Forms" leads the menu: the filer's own page comes before the kinds of forms (owner's
// request, November 25, 2026).
const myFormsLink = `<a class="fs-menu__all" href="/Pages/forms.html"><span>Go to My Forms</span>${icon('i-arrow')}</a>`;
// Under it, a search: type a form's name or number, pick one, and go there (owner's request, December 1, 2026;
// js/site.js "Form search", from data/search.json, written below).
const formSearch = (k) => `<div class="fs-menu-search" data-fs-form-search>
    <label class="fs-visually-hidden" for="fs-form-search-${k}">Search forms</label>
    <div class="fs-menu-search__box">${icon('i-search')}<input id="fs-form-search-${k}" type="search" placeholder="Search forms by name or number" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="fs-form-search-${k}-list"></div>
    <ul class="fs-menu-search__list" id="fs-form-search-${k}-list" role="listbox" aria-label="Forms" hidden></ul>
  </div>`;
const desktopMenu = `<div class="fs-menu fs-menu--mega" id="fs-forms-menu">
  ${myFormsLink}
  ${formSearch('menu')}
  ${desktopCols}
</div>`;
const mobileMenu = `<div class="fs-mobile__group">
  ${myFormsLink}
  ${formSearch('mobile')}
  <p class="fs-mobile__label">${soonCats.length ? 'Available now' : 'Forms'}</p>
${liveCats.map(menuItem).join('\n').replace(/^/gm, '  ')}${soonCats.length ? `
  <p class="fs-mobile__label">Coming soon</p>
${soonCats.map(menuItem).join('\n').replace(/^/gm, '  ')}` : ''}
</div>`;
edit('partials/header.html', (t) => replaceBlock(replaceBlock(t, 'menu', desktopMenu), 'mobile', mobileMenu));

/* ---- Footer ---------------------------------------------------------------------------------- */
const footerLinks = liveCats.concat(soonCats.slice(0, 2)).map((c) => `<li><a href="${pageHref(c)}">${esc(c.name)}</a></li>`)
  .concat(['<li><a href="/Pages/forms.html">All forms</a></li>']).join('\n');
edit('partials/footer.html', (t) => replaceBlock(t, 'footer', footerLinks));

/* ---- Home page grid -------------------------------------------------------------------------- */
const catCard = (cat) => `<a class="fs-cat-card fs-accent-${cat.color}" href="${pageHref(cat)}">
  <span class="fs-cat-card__img">
    <img src="${img(cat.image)}" alt="" loading="lazy" decoding="async" width="800" height="600">
    ${isLive(cat) ? '<span class="fs-pill fs-pill--live">Available now</span>' : '<span class="fs-pill fs-pill--soon">Coming soon</span>'}
  </span>
  <span class="fs-cat-card__body">
    <h3>${icon(cat.icon)}${esc(cat.name)}</h3>
    <p>${esc(cat.summary || cat.intro)}</p>
    <span class="fs-cat-card__codes"><span>${esc(codes(cat))}</span><span>${isLive(cat) ? 'Start' : 'See forms'} &rarr;</span></span>
  </span>
</a>`;
const soonItem = (cat) => `<li><a class="fs-soon-item fs-accent-${cat.color}" href="${pageHref(cat)}">
  <span class="fs-icon-tile fs-icon-tile--accent">${icon(cat.icon)}</span>
  <span><strong>${esc(cat.name)}</strong><span>${esc(cat.menu)}</span></span>
</a></li>`;
const homeGrid = `<div class="fs-grid fs-grid--3">
${liveCats.concat(soonCats).map(catCard).join('\n')}
</div>`;
edit('index.html', (t) => replaceBlock(t, 'home', homeGrid));

/* ---- Packet details (the button above Start) ------------------------------------------------- */
// data/packets.json, one entry per published interview: its blank forms and its flowchart. The card's
// "View Form Packet Details" button opens them (js/packet-details.js).
//   forms     one row per form the interview fills, copies folded together (NC-110 for "your name"
//             and children 1-4 is one blank NC-110), read from the page's __PROJECT_FORMS__, with
//             MC-025 when the card says the packet uses it for more space
//   flowchart /flowchart/<project id>; the website forwards that to the tools server's read-only view
const FORMS_DIR = path.join(PUBLIC, 'Forms');
const folderOf = (form) => ((form.url || '').match(/^\/Forms\/([^/]+)\//) || [])[1] || '';
/** A JSON value assigned in a page's script (`window.NAME = [...]`), read without running the page. */
function pageValue(html, name) {
  const m = new RegExp(`${name}\\s*=\\s*`).exec(html);
  if (!m) return null;
  let i = m.index + m[0].length, depth = 0, str = false;
  const start = i;
  for (; i < html.length; i++) {
    const ch = html[i];
    if (str) { if (ch === '\\') i++; else if (ch === '"') str = false; continue; }
    if (ch === '"') str = true;
    else if (ch === '[' || ch === '{') depth++;
    else if (ch === ']' || ch === '}') { if (--depth === 0) break; }
  }
  try { return JSON.parse(html.slice(start, i + 1)); } catch (e) { return null; }
}
// "(child 2)", "(children 4 and 5)", "- witness 2": which copy, not which form.
const COPY_NOTE = /\s*(?:\((?:your name|child(?:ren)?\b|more children|witness\b)[^)]*\)|-\s*witness\s*\d+)\s*$/i;
const MC025 = { code: 'MC-025', title: 'Attachment (for more space)', file: '/blank-forms/mc025.pdf', pages: 1 };
// Blank forms and information sheets a packet's papers are served or handed over with (data/packet-extras.json,
// owner's request, December 1, 2026): in its packet details and Includes links too, marked by their kind.
const EXTRAS = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data', 'packet-extras.json'), 'utf8'));
function packetOf(form) {
  const folder = folderOf(form);
  const dir = path.join(FORMS_DIR, folder);
  if (!folder || !fs.existsSync(path.join(dir, 'live-site.json'))) return null;
  const site = JSON.parse(fs.readFileSync(path.join(dir, 'live-site.json'), 'utf8'));
  const page = ['question.html', 'section.html'].map((f) => path.join(dir, f)).find((f) => fs.existsSync(f));
  const listed = (page && pageValue(fs.readFileSync(page, 'utf8'), '__PROJECT_FORMS__')) || [];
  const forms = [];
  const seen = new Set();
  listed.forEach((f) => {
    const key = String(f.name || '').split(' (')[0].trim();
    if (!key || seen.has(key) || !f.pdfFile || !fs.existsSync(path.join(dir, f.pdfFile))) return;
    seen.add(key);
    const full = String(f.pdfName || f.name);
    // The form number is the name's first word, less the punctuation that only joins it to the words after it: SC-136's
    // served blanks are one file, "SC-133, EJ-155, EJ-156 and EJ-140-INFO (blank copies to serve)", whose code was
    // "SC-133," here and in tools/tests/scenario-lib.js readPdf (December 15, 2026; tools/tests/scenario-form-code.test.js).
    const first = full.split(' ')[0];
    const code = first.replace(/[,;:.]+$/, '');
    forms.push({ code, title: full.slice(first.length).replace(COPY_NOTE, '').trim(), file: `/Forms/${folder}/${f.pdfFile}`, pages: f.pdfPages || null });
  });
  // A one-form interview names no packet forms: its PDFs are the forms.
  if (!forms.length) (site.pdfs || []).forEach((pdf) => {
    if (fs.existsSync(path.join(dir, pdf))) forms.push({ code: form.code, title: form.title, file: `/Forms/${folder}/${pdf}`, pages: null });
  });
  if ((form.includes || []).some((t) => /\bMC-025\b/.test(t)) && !seen.has('MC-025')) forms.push(MC025);
  // A blank copy to serve is its own document, even when the packet fills the same form (the DV packet's FL-150).
  (EXTRAS[folder] || []).forEach((x) => { forms.push({ code: x.code, title: x.title + ' (blank copy)', file: x.file, pages: null, kind: x.kind }); });
  return { code: form.code, title: form.title, flowchart: site.projectId ? `/flowchart/${encodeURIComponent(site.projectId)}` : '', forms };
}
const packets = {};
cats.forEach((cat) => cat.forms.forEach((form) => {
  if (form.status !== 'live' || !form.url || form.chooser) return;
  const p = packetOf(form);
  if (p && (p.forms.length || p.flowchart)) packets[folderOf(form)] = p;
}));
// A card that asks first: every blank form its interviews fill, once, and each interview's flowchart.
const allForms = cats.flatMap((c) => c.forms);
const membersOf = (card) => allForms.filter((f) => f.shownIn === card.id);
allForms.filter((f) => f.chooser).forEach((card) => {
  const forms = [];
  const seen = new Set();
  const flowcharts = [];
  membersOf(card).forEach((m) => {
    const p = packets[folderOf(m)];
    if (!p) return;
    p.forms.forEach((x) => { if (!seen.has(x.code)) { seen.add(x.code); forms.push(x); } });
    if (p.flowchart) flowcharts.push({ code: m.code, title: m.title, url: p.flowchart });
  });
  // Two interviews with one form number (GC-310, a new or the next conservator): each by its own name.
  flowcharts.forEach((f) => { f.name = flowcharts.filter((g) => g.code === f.code).length > 1 ? `${f.code} (${f.title})` : f.code; });
  if (forms.length || flowcharts.length) packets[card.id] = { code: card.code, title: card.title, flowchart: '', flowcharts, forms };
});
const packetKey = (form) => (form.chooser ? form.id : folderOf(form));
{
  const file = path.join(PUBLIC, 'data', 'packets.json');
  const text = JSON.stringify(packets, null, 1) + '\n';
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) { writeWhole(file, text); console.log(`updated: data/packets.json (${Object.keys(packets).length} packets)`); }
}
const PACKET_SCRIPT = '<script src="/js/packet-details.js" defer></script>';

/* ---- Form cards ------------------------------------------------------------------------------ */
// One line of a card's "Includes": each form code kept on one line, and a link to its blank form when
// the card's packet has it. A code is capitals, then dash-parts, maybe a "(A)": never the start of a
// longer code ("FW-001" inside "FW-001-GC").
// Two numbers for one form ("WG-007/EJ-165") are one link.
const CODE_IN_TEXT = /(?<![A-Za-z0-9-])[A-Z]{1,5}(?:-[A-Z0-9]+)+(?:\([A-Z0-9]+\))?(?:\/[A-Z]{1,5}(?:-[A-Z0-9]+)+(?:\([A-Z0-9]+\))?)*(?![A-Za-z0-9(-])/g;
function linkCodes(text, pk) {
  // One blank form can carry two numbers ("FL-105/GC-120"): each finds it.
  const byCode = new Map();
  (pk ? pk.forms : []).forEach((f) => String(f.code).split('/').forEach((c) => {
    const k = c.trim().replace(/[,;.]+$/, '');
    if (k && !byCode.has(k)) byCode.set(k, f);
  }));
  let out = '';
  let last = 0;
  for (const m of String(text).matchAll(CODE_IN_TEXT)) {
    out += esc(text.slice(last, m.index));
    const f = m[0].split('/').map((c) => byCode.get(c)).find(Boolean);
    out += f
      ? `<a class="fs-includes__form" href="${esc(f.file)}" target="_blank" rel="noopener" data-form-preview data-code="${esc(String(f.code).replace(/[,;.]+$/, ''))}" data-title="${esc(f.title)}">${esc(m[0])}</a>`
      : `<span class="fs-nowrap">${esc(m[0])}</span>`;
    last = m.index + m[0].length;
  }
  return out + esc(text.slice(last));
}
// The blank forms a card's packet now carries (data/packet-extras.json), said under "Includes" from that one list,
// so the card never needs its own copy of them: "blank DV-120 and DV-120-INFO to serve", "POS-030 for the person
// who serves", and those that depend on the answers after "as your answers need".
function extrasText(form, pk) {
  const list = [];
  (form.chooser ? membersOf(form) : [form]).map(folderOf).filter(Boolean)
    .forEach((f) => (EXTRAS[f] || []).forEach((x) => { if (!list.some((y) => y.code === x.code)) list.push(x); }));
  if (!list.length) return '';
  // Each code links to its blank copy, not to a filled form of the same number.
  const blanks = { forms: list.map((x) => ({ code: x.code, title: x.title + ' (blank copy)', file: x.file })) };
  const and = (xs) => xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1];
  // A blank form is "blank"; an information sheet (DV-120-INFO) goes with it; a proof of service is for the server.
  // Each kind but the two served together says its codes the way packet-extras.json "_kinds" card says ("blank {codes}
  // if you need a witness or papers"), so a new kind needs no line here (December 31, 2026: the SC-107 subpoena kind).
  // A kind with no card words is left out, and scripts/check-extras.js fails the card that doesn't name its code.
  const KINDS = EXTRAS._kinds || {};
  const say = (xs, tail) => {
    const codes = (kind) => xs.filter((x) => x.kind === kind).map((x) => x.code);
    const blank = codes('serve-blank'), info = codes('serve-info');
    const serve = [blank.length ? 'blank ' + and(blank) + ' to serve' : '', info.length ? (blank.length ? 'with ' + and(info) : and(info) + ' to serve with your papers') : ''].filter(Boolean);
    const others = Object.keys(KINDS).filter((k) => !k.startsWith('_') && k !== 'serve-blank' && k !== 'serve-info')
      .map((k) => { const c = codes(k); return c.length && KINDS[k].card ? KINDS[k].card.replace('{codes}', and(c)) + tail : ''; });
    return [serve.length ? serve.join(', ') + (tail && serve.length > 1 ? ',' : '') + tail : ''].concat(others).filter(Boolean).join(', ');
  };
  const always = list.filter((x) => !x.if);
  const maybe = list.filter((x) => x.if);
  return [always.length ? say(always, '') : '', maybe.length ? say(maybe, ' if your answers call for them') : ''].filter(Boolean).map((t, k) => (k ? '' : 'plus ') + linkCodes(t, blanks)).join(', ');
}
function formCard(form, cat) {
  const live = form.status === 'live' && !!form.url;
  const free = isFree(form, cat);
  // A card that can be started says so with its Start button; "Available" and "Free" pills were taken
  // off at the owner's request (November 19, 2026). Only a form still on the way gets a pill.
  void free;
  const pills = live ? '' : '<span class="fs-pill fs-pill--soon">Coming soon</span>';
  const meta = form.who ? `\n  <ul class="fs-form-card__meta"><li>${icon('i-check')}${esc(form.who)}</li></ul>` : '';
  // Each form code stays on one line ("DV-110", never "DV-" / "110"). A code whose blank form is in the
  // card's packet is a link to it, which js/packet-details.js opens in the preview, with arrows to the
  // card's other forms (owner's request, December 1, 2026).
  const pk = live ? packets[packetKey(form)] : null;
  const extra = live ? extrasText(form, pk) : '';
  const includes = form.includes ? `\n  <p class="fs-form-card__includes"><strong>Includes</strong> ${form.includes.map((c) => linkCodes(c, pk)).concat(extra ? [extra] : []).join(', ')}</p>` : '';
  const details = live && packets[packetKey(form)]
    ? `<button class="fs-btn fs-btn--secondary fs-btn--block fs-packet-btn" type="button" data-packet="${esc(packetKey(form))}">View Form Packet Details</button>\n    `
    : '';
  // "Start", on every card (owner's request, December 1, 2026: not "Start FS-RLT"), to the card's intro page,
  // whose Ready opens the questions (or a card that asks first, its questions).
  const foot = live
    ? `${details}<a class="fs-btn fs-btn--block" href="${esc(guides[form.id] ? introHref(form) : form.url)}">Start ${icon('i-arrow')}</a>`
    : `<p class="fs-form-card__soon">${icon('i-clock')}Coming soon</p>`;
  // The interviews the card stands for, for js/approvals.js (its links can't say: the form numbers under
  // "Includes" link into /Forms/ too). A card that asks first stands for each interview behind it.
  // Behind a card that asks first, each also says what it is, for the approvals menu's "i" (owner's
  // request, December 1, 2026): its title, summary, forms and address.
  const stands = !live ? [] : (form.chooser ? membersOf(form) : [form]).map((m, i, all) => Object.assign({ folder: folderOf(m), code: m.code, name: all.filter((x) => x.code === m.code).length > 1 ? m.title : undefined },
    form.chooser ? { title: m.title, about: m.summary, includes: Array.isArray(m.includes) ? m.includes.join(', ') : (m.includes || undefined), url: m.url } : {})).filter((x) => x.folder);
  const dataForms = stands.length ? ` data-forms="${esc(JSON.stringify(stands))}"` : '';
  return `<li class="fs-form-card fs-accent-${cat.color}${live ? '' : ' is-soon'}" data-category="${cat.id}"${dataForms}>
  <div class="fs-form-card__head"><span class="fs-icon-tile fs-icon-tile--accent">${icon(cat.icon)}</span><span class="fs-form-card__code">${esc(form.code)}</span><span class="fs-form-card__pills">${pills}</span></div>
  <h3>${esc(form.title)}</h3>
  <p>${esc(form.summary)}</p>${meta}${includes}
  <div class="fs-form-card__foot">
    ${foot}
  </div>
</li>`;
}

/* ---- Category pages -------------------------------------------------------------------------- */
// Who to ask for help, as each card's guide says ("referral", data/destinations.json; scripts/destination-rules.js):
// a court's self-help center helps with court cases only, so the living trust, the USCIS forms and the job forms name
// their own (independent review, December 1, 2026). A category page names the one its cards share (or their group's),
// and the courts' otherwise.
const SELF_HELP_LEAD = 'FormStar can’t tell you which form to use or what to write. ';
function selfHelp(cat) {
  const refs = shown(cat).filter((f) => f.status === 'live' && f.url && guides[f.id]).map((f) => DESTINATIONS.referral[guides[f.id].referral]).filter(Boolean);
  const kinds = [...new Set(refs)];
  const groups = [...new Set(refs.map((r) => r.group || 'court'))];
  const html = kinds.length === 1 ? kinds[0].html
    : groups.length === 1 && DESTINATIONS.groups && DESTINATIONS.groups[groups[0]] ? DESTINATIONS.groups[groups[0]].html
    : DESTINATIONS.referral.court.html;
  return SELF_HELP_LEAD + html;
}
// Safety pages (domestic violence): a button that leaves the site at once, on the category page and on
// its cards that ask first.
const QUICK_EXIT = `
    <a class="fs-quick-exit" href="https://www.google.com/search?q=weather" rel="noreferrer" onclick="event.preventDefault(); window.open('https://www.google.com/search?q=weather', '_blank'); window.location.replace('https://www.google.com/search?q=weather');">Quick exit</a>`;
function categoryPage(cat) {
  const live = isLive(cat) || cat.dynamic;
  // No "Available now" / "Free" tags in the page head (taken off at the owner's request, November 19,
  // 2026); a category with nothing to start yet still says "Coming soon".
  const tags = !live ? '<span class="fs-pill fs-pill--soon">Coming soon</span>' : '';
  const forms = cat.dynamic
    ? `<ul class="fs-form-grid" id="more-forms-list"><li class="fs-empty">Loading forms&hellip;</li></ul>`
    : shown(cat).length
      ? `<ul class="fs-form-grid">\n${shown(cat).map((f) => formCard(f, cat)).join('\n')}\n</ul>`
      : `<div class="fs-empty"><p><strong>These forms are on the way.</strong></p><p>In the meantime, see the forms you can start today.</p><a class="fs-btn fs-mt-4" href="/Pages/forms.html">Browse forms</a></div>`;
  const notes = [cat.safety ? null : cat.note, selfHelp(cat)].filter(Boolean).map((n) => `<div class="fs-notice fs-mt-4">${icon('i-info')}<div>${n}</div></div>`).join('\n');
  // Safety pages (domestic violence): a quick-exit button leaves the site at once. The "Your safety comes first"
  // notice with its call buttons was taken off at the owner's request (December 1, 2026).
  const safetyNote = '';
  const quickExit = cat.safety ? QUICK_EXIT : '';
  const prepare = cat.prepare ? `
    <section class="fs-section fs-section--white" aria-labelledby="ready-title">
      <div class="fs-container fs-split fs-split--top">
        <div>
          <span class="fs-eyebrow">Before you start</span>
          <h2 id="ready-title">Have these ready</h2>
          <p class="fs-lead">You can stop and come back anytime. If you're signed in, your answers save as you go.</p>
        </div>
        <ul class="fs-checklist">
${cat.prepare.map((p) => `          <li>${esc(p)}</li>`).join('\n')}
        </ul>
      </div>
    </section>` : '';
  const others = listed.filter((c) => c.id !== cat.id);
  const related = `
    <section class="fs-section" aria-labelledby="more-title">
      <div class="fs-container">
        <div class="fs-catalog__grouphead"><h2 id="more-title" class="fs-mb-0">Other kinds of forms</h2><p><a href="/Pages/forms.html">See all forms &rarr;</a></p></div>
        <ul class="fs-soon-list">
${others.map(soonItem).join('\n').replace(/^/gm, '          ')}
        </ul>
      </div>
    </section>`;
  const dynamicScript = cat.dynamic ? `
    <script>
    (function () {
        // Every public form in Firestore that isn't already in another category of data/catalog.json.
        var known = ${JSON.stringify(cats.flatMap((c) => c.forms.map((f) => f.start).filter(Boolean)))};
        var list = document.getElementById('more-forms-list');
        var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
        firebase.firestore().collection('forms').get().then(function (snap) {
            var forms = [];
            snap.forEach(function (d) { var f = d.data(); f.id = d.id; if (String(f.status || '').toLowerCase() !== 'archived' && known.indexOf(f.id) === -1) forms.push(f); });
            if (!forms.length) {
                list.innerHTML = '<li class="fs-empty"><p><strong>New forms will appear here as soon as they\\u2019re ready.</strong></p><p>Right now you can start <a href="/Pages/smallclaims.html">small claims</a> forms and the free <a href="/Pages/FreeForm.html">fee waiver</a>.</p></li>';
                return;
            }
            list.innerHTML = forms.map(function (f) {
                return '<li class="fs-form-card fs-accent-${cat.color}"><div class="fs-form-card__head"><span class="fs-icon-tile fs-icon-tile--accent"><svg aria-hidden="true"><use href="#${cat.icon}"/></svg></span><span class="fs-form-card__code">Court form</span><span class="fs-form-card__pills"><span class="fs-pill fs-pill--live">Available</span></span></div>' +
                    '<h3>' + esc(f.name) + '</h3><p>' + esc(f.description || 'Official California court form.') + '</p>' +
                    '<div class="fs-form-card__foot"><button class="fs-btn fs-btn--block" type="button" data-start="' + esc(f.id) + '">Start this form</button></div></li>';
            }).join('');
            list.querySelectorAll('[data-start]').forEach(function (b) { b.addEventListener('click', function () { FormStarStart.start(b.getAttribute('data-start')); }); });
        }).catch(function () { list.innerHTML = '<li class="fs-empty">We couldn\\u2019t load the forms. Please refresh the page.</li>'; });
    })();
    </script>` : '';
  const startScripts = (false ? `
    <script src="/CountyLookup/zipData.js"></script>
    <script src="/js/start-form.js"></script>` : '') + (cat.forms.some((f) => packets[packetKey(f)]) ? `
    ${PACKET_SCRIPT}` : '');
  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${esc(cat.title)} | FormStar</title>
    <meta name="description" content="${esc(cat.intro)}">
    <meta property="og:title" content="${esc(cat.title)} | FormStar">
    <meta property="og:image" content="${img(cat.image, 1600)}">
    <!-- fs:head -->
    <!-- /fs:head -->
</head>
<body class="fs" data-page="forms">
    <!-- generated by scripts/build-catalog.js from data/catalog.json: edit those, not this page -->
    <!-- fs:header -->
    <!-- /fs:header -->

    <main id="main">
    <section class="fs-page-head fs-accent-${cat.color}">
      <div class="fs-container fs-page-head__grid">
        <div>
          <ol class="fs-crumbs"><li><a href="/index.html">Home</a></li><li><a href="/Pages/forms.html">Forms</a></li><li aria-current="page">${esc(cat.name)}</li></ol>
          <h1>${esc(cat.title)}</h1>
          <p>${esc(cat.intro)}</p>
${tags ? `          <div class="fs-page-head__tags">${tags}</div>\n` : ''}        </div>
        <div class="fs-photo"><img src="${img(cat.image)}" srcset="${img(cat.image)} 800w, ${img(cat.image, 1600)} 1600w" sizes="(max-width: 860px) 100vw, 460px" alt="${esc(cat.imageAlt || '')}" width="800" height="600"></div>
      </div>
    </section>

    <section class="fs-section" aria-labelledby="forms-title">
      <div class="fs-container">
        <div class="fs-catalog__grouphead"><h2 id="forms-title" class="fs-mb-0">${live ? 'Choose a form' : 'What\u2019s coming'}</h2></div>
${(safetyNote + forms).replace(/^/gm, '        ')}
${notes.replace(/^/gm, '        ')}
      </div>
    </section>${prepare}${related}
    </main>${quickExit}

    <!-- fs:footer -->
    <!-- /fs:footer -->
    <!-- fs:scripts -->
    <!-- /fs:scripts -->${startScripts}${dynamicScript}
</body>
</html>
`;
}
for (const cat of cats) {
  const file = path.join(PUBLIC, 'Pages', cat.page);
  const html = categoryPage(cat);
  const synced = () => { delete require.cache[require.resolve('./sync-layout.js')]; return require('./sync-layout.js').applyLayout(html, path.join('Pages', cat.page)); };
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (before !== synced()) { writeWhole(file, html); console.log(`built: Pages/${cat.page}`); }
}

/* ---- Cards that ask first: one page of plain questions per chooser --------------------------- */
// The rule every answer keeps (business/FINDING-FORMS-PLAN.md) is checked in scripts/check-choosers.js;
// the build stops on any problem, so no page can lead somewhere without a reason.
{
  const problems = require('./check-choosers').checkChoosers(choosers, catalog);
  if (problems.length) throw new Error('data/choosers.json breaks the rule for cards that ask first:\n  ' + problems.join('\n  '));
}
const SELF_HELP_SHORT = 'For free help deciding, visit the <a href="https://selfhelp.courts.ca.gov/" target="_blank" rel="noopener">California Courts Self-Help Guide</a> or your court’s self-help center.';
// A source's name on the intro page, each form number kept on one line ("Form G-1055" split as "G-" / "1055" on a
// phone, December 2, 2026), one-letter USCIS numbers (I-765, G-1055, N-400) too.
const sourceName = (t) => esc(t).replace(/\b([A-Z]{1,6}-\d[A-Z0-9]*(?:-[A-Z0-9]+)*(?:\([A-Z0-9-]+\))?)/g, '<span class="fs-nowrap">$1</span>');
// A card's own: its intro page and the page that asks first (selfHelp, above).
function helpFor(card) {
  const g = guides[card.id] || {};
  const folders = (card.chooser ? membersOf(card) : [card]).map(folderOf).filter(Boolean);
  const court = !folders.length || folders.some((f) => rules.finishFor(DESTINATIONS, g, f, (g.checklists || {})[f]).court);
  return rules.referralFor(DESTINATIONS, g, { court }).html;
}
function chooserPage(id, ch) {
  const card = allForms.find((f) => f.id === ch.card);
  const cat = cats.find((c) => c.forms.includes(card));
  const formById = (fid) => allForms.find((f) => f.id === fid);
  const back = (label) => `<button class="fs-btn fs-btn--secondary fs-ask__back" type="button" data-back>${icon('i-arrow', 'fs-ask__backicon')}${label}</button>`;
  // The first question's Back leaves the page: to the page of this site the person came from (js/chooser.js),
  // or else the card's category page (owner's request, December 1, 2026).
  const leave = `<a class="fs-btn fs-btn--secondary fs-ask__back" href="${pageHref(cat)}" data-leave>${icon('i-arrow', 'fs-ask__backicon')}Back</a>`;
  const start = (f) => `<a class="fs-btn" href="${esc(f.url)}">Start ${esc(f.code)} ${icon('i-arrow')}</a>`;
  const results = [];
  const steps = Object.entries(ch.steps).map(([sid, st]) => {
    const answers = st.answers.map((a, i) => {
      let go = a.next;
      if (!a.next) {
        go = `${sid}-${i + 1}`;
        let inner;
        if (a.form) {
          const f = formById(a.form);
          inner = `<p class="fs-eyebrow">Based on your answers</p>
<h2 id="ask-${go}-h" tabindex="-1">${esc(f.title)} <span class="fs-badge fs-badge--code">${esc(f.code)}</span></h2>
<p class="fs-lead">${esc(f.summary)}</p>${a.note ? `\n<p>${esc(a.note)}</p>` : ''}
<figure class="fs-ask__quote"><blockquote><p>“${esc(a.why.quote)}”</p></blockquote><figcaption>${esc(a.why.form)}, in the court’s own words</figcaption></figure>
<div class="fs-ask__nav">${back('Change my answers')}${start(f)}</div>`;
        } else if (a.choose) {
          // Each form side by side, with its card summary and its own words (and an attorney-approved line,
          // if one is ever given); the person picks.
          inner = `<p class="fs-eyebrow">Based on your answers</p>
<h2 id="ask-${go}-h" tabindex="-1">More than one form fits. You choose.</h2>
<ul class="fs-ask__options">${a.choose.map((c) => { const f = formById(c.form); return `<li class="fs-card"><h3>${esc(f.title)} <span class="fs-badge fs-badge--code">${esc(f.code)}</span></h3><p>${esc(f.summary)}</p>${c.approved ? `<p>${esc(c.approved)}</p>` : ''}
<figure class="fs-ask__quote"><blockquote><p>“${esc(c.why.quote)}”</p></blockquote><figcaption>${esc(c.why.form)}, in the court’s own words</figcaption></figure>${start(f)}</li>`; }).join('')}</ul>
<div class="fs-ask__nav">${back('Change my answers')}</div>`;
        } else {
          inner = `<p class="fs-eyebrow">Based on your answers</p>
<h2 id="ask-${go}-h" tabindex="-1">${esc(a.none.title || 'FormStar doesn’t have this form yet')}</h2>
<p class="fs-lead">${esc(a.none.text)}</p>
<div class="fs-ask__nav">${back('Change my answers')}${a.none.form ? start(formById(a.none.form)) : ''}</div>`;
          // "none.form" (small claims audit, December 30, 2026): a dead end that still has a form for the person, on
          // another card. "My own claim" can't be appealed, but a wrong amount or the wrong law can be fixed (SC-108).
        }
        results.push(`<section class="fs-ask__step fs-ask__result" data-step="${go}" aria-labelledby="ask-${go}-h" hidden>
${inner}
<p class="fs-help fs-ask__selfhelp">${helpFor(card)}</p>
</section>`);
      }
      return `<button class="fs-choice fs-ask__answer" type="button" data-go="${esc(go)}"><span class="fs-ask__text"><span class="fs-ask__label">${esc(a.label)}</span>${a.detail ? `<span class="fs-ask__detail">${esc(a.detail)}</span>` : ''}</span>${icon('i-arrow', 'fs-ask__go')}</button>`;
    }).join('\n');
    return `<section class="fs-ask__step" data-step="${sid}" aria-labelledby="ask-${sid}-h" hidden>
<h2 id="ask-${sid}-h" tabindex="-1">${esc(st.question)}</h2>${st.help ? `\n<p class="fs-ask__help">${esc(st.help)}</p>` : ''}
<div class="fs-ask__answers">
${answers}
</div>
<details class="fs-ask__unsure"><summary>I’m not sure</summary><div><p>${esc(st.notSure)}</p><p>${helpFor(card)}</p></div></details>
<div class="fs-ask__nav">${sid === ch.first ? leave : back('Back')}</div>
</section>`;
  });
  // Without scripts, each form is listed with its own Start.
  const plain = membersOf(card).map((f) => `<li><a href="${esc(f.url)}">${esc(f.code)}: ${esc(f.title)}</a></li>`).join('');
  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${esc(card.title)} | FormStar</title>
    <meta name="description" content="${esc(card.summary)}">
    <meta property="og:title" content="${esc(card.title)} | FormStar">
    <!-- fs:head -->
    <!-- /fs:head -->
</head>
<body class="fs" data-page="forms">
    <!-- generated by scripts/build-catalog.js from data/choosers.json and data/catalog.json: edit those, not this page -->
    <!-- fs:header -->
    <!-- /fs:header -->

    <main id="main">
    <section class="fs-page-head fs-page-head--ask fs-accent-${cat.color}">
      <div class="fs-container">
        <ol class="fs-crumbs"><li><a href="/index.html">Home</a></li><li><a href="/Pages/forms.html">Forms</a></li><li><a href="${pageHref(cat)}">${esc(cat.name)}</a></li><li aria-current="page">${esc(card.title)}</li></ol>
        <h1>${esc(card.title)}</h1>
        <p>${esc(card.summary)}</p>
      </div>
    </section>

    <section class="fs-section fs-section--tight">
      <div class="fs-container">
        <div class="fs-card fs-ask" data-chooser="${esc(id)}" data-first="${esc(ch.first)}" aria-live="polite">
<noscript><p>Choose the form to start:</p><ul>${plain}</ul></noscript>
${steps.concat(results).join('\n')}
        </div>
        <p class="fs-ask__private">${icon('i-shield')}Your answers here stay on this page. FormStar doesn’t save or send them.</p>
      </div>
    </section>
    </main>${cat.safety ? QUICK_EXIT : ''}

    <!-- fs:footer -->
    <!-- /fs:footer -->
    <!-- fs:scripts -->
    <!-- /fs:scripts -->
    <script src="/js/chooser.js" defer></script>
</body>
</html>
`;
}
Object.entries(choosers).filter(([k]) => !k.startsWith('_')).forEach(([id, ch]) => {
  const html = chooserPage(id, ch);
  const rel = path.join('Pages', ch.page);
  const file = path.join(PUBLIC, rel);
  const synced = () => { delete require.cache[require.resolve('./sync-layout.js')]; return require('./sync-layout.js').applyLayout(html, rel); };
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (before !== synced()) { writeWhole(file, html); console.log(`built: ${rel}`); }
});

/* ---- Intro pages: what a packet does and how the process goes, before its questions --------- */
// Owner's request, December 1, 2026: Start "takes them to a page which explains what the process is and how
// it works and what the user can expect ... confirm that we are on the same page so they don't start
// something without knowing what's going on. At the bottom of the page will be a Ready button which will
// lead them into the questions." Words: data/guides/<card id>.json (plain language, official sources;
// scripts/check-guides.js). Back (js/intro.js) returns to the page the person came from.
const FEE_CARD = 'fee-waivers-ask';
function introPage(card, cat, g) {
  const i = g.intro;
  const byId = (id) => allForms.find((f) => f.id === id);
  const not = (i.notForYou || []).map((n) => { const c = n.card && byId(n.card); const live = c && c.status === 'live' && c.url && !c.shownIn;
    return `<li><span>${esc(n.text)}</span>${live ? ` <a href="${esc(guides[c.id] ? introHref(c) : c.url)}">${esc(c.title)} ${icon('i-arrow')}</a>` : ''}</li>`; }).join('\n');
  const fee = card.id !== FEE_CARD && /fee waiver|waive/i.test(i.cost) && byId(FEE_CARD) ? ` <a href="${introHref(byId(FEE_CARD))}">Ask the court to waive its fees</a>.` : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${esc(i.title)} | FormStar</title>
    <meta name="description" content="${esc(i.lead)}">
    <meta property="og:title" content="${esc(i.title)} | FormStar">
    <!-- fs:head -->
    <!-- /fs:head -->
</head>
<body class="fs" data-page="forms">
    <!-- generated by scripts/build-catalog.js from data/guides/${esc(card.id)}.json and data/catalog.json: edit those, not this page -->
    <!-- fs:header -->
    <!-- /fs:header -->

    <main id="main">
    <section class="fs-page-head fs-page-head--intro fs-accent-${cat.color}">
      <div class="fs-container">
        <ol class="fs-crumbs"><li><a href="/index.html">Home</a></li><li><a href="/Pages/forms.html">Forms</a></li><li><a href="${pageHref(cat)}">${esc(cat.name)}</a></li><li aria-current="page">${esc(card.code)}</li></ol>
        <span class="fs-eyebrow">${esc(card.code)}</span>
        <h1>${esc(i.title)}</h1>
        <p>${esc(i.lead)}</p>
      </div>
    </section>

    <section class="fs-section fs-section--tight">
      <div class="fs-container fs-intro">
        <div class="fs-card fs-intro__card">
          <div class="fs-intro__fit">
            <section aria-labelledby="intro-fit"><h2 id="intro-fit">This is for you if</h2>
              <ul class="fs-checklist">${i.forYou.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></section>
${not ? `            <section aria-labelledby="intro-not" class="fs-intro__not"><h2 id="intro-not">It’s not the right one if</h2>
              <ul>${not}</ul></section>` : ''}
          </div>
          <section class="fs-intro__how" aria-labelledby="intro-how"><h2 id="intro-how">How it works</h2>
            <ol class="fs-intro__steps">${i.steps.map((st, k) => `<li><span class="fs-intro__n" aria-hidden="true">${k + 1}</span><div><h3>${esc(st.title)}</h3><p>${esc(st.text)}</p></div></li>`).join('')}</ol></section>
          <section class="fs-intro__ready" aria-labelledby="intro-have"><h2 id="intro-have">Have these ready</h2>
            <ul class="fs-checklist">${i.have.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></section>
          <dl class="fs-intro__facts">
            <div><dt>${icon('i-clock')}How long</dt><dd>${esc(i.time)}</dd></div>
            <div><dt>${icon('i-tag')}What it costs</dt><dd>${esc(i.cost)}${fee}</dd></div>
          </dl>
          <div class="fs-intro__actions">
            <a class="fs-btn fs-btn--secondary fs-intro__back" href="${pageHref(cat)}" data-leave>${icon('i-arrow', 'fs-intro__backicon')}Back</a>
            <a class="fs-btn fs-intro__go" href="${esc(card.url)}">Ready ${icon('i-arrow')}</a>
          </div>
        </div>
        <p class="fs-intro__sources">Based on ${i.sources.map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${sourceName(x.name)}</a>`).join(', ')}. ${helpFor(card)}</p>
      </div>
    </section>
    </main>${cat.safety ? QUICK_EXIT : ''}

    <!-- fs:footer -->
    <!-- /fs:footer -->
    <!-- fs:scripts -->
    <!-- /fs:scripts -->
    <script src="/js/intro.js" defer></script>
</body>
</html>
`;
}
// The second format (owner, December 1, 2026, on the living trust's page: "the main goal of this page is to identify
// what the FS-RLT is for, how it works, and what to expect once you have your paperwork filled out. by how it works
// i dont mean how formstar works. i mean how does the process of getting a revocable living trust work ... imagine
// a friend sends me this link"): what it is and does, how the real process goes, the papers you'll get, what to do
// with them, then one line on who it's for. A guide with "format": 2 gets it; the others keep the first until the
// owner approves this one for all.
// Words, escaped, with each form number kept on one line ("BOE-502-A", never "BOE-" / "502-A").
const keepCodes = (t) => esc(t).replace(/\b([A-Z]{2,6}-[A-Z0-9]+(?:-[A-Z0-9]+)*(?:\([A-Z0-9-]+\))?)/g, '<span class="fs-nowrap">$1</span>');
function introPage2(card, cat, g) {
  const i = g.intro;
  const h = Object.assign({ benefits: 'What it does', process: 'How it works', papers: 'What you’ll get', after: 'Once your papers are ready' }, i.headings || {});
  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${esc(i.title)} | FormStar</title>
    <meta name="description" content="${esc(i.lead)}">
    <meta property="og:title" content="${esc(i.title)} | FormStar">
    <!-- fs:head -->
    <!-- /fs:head -->
</head>
<body class="fs" data-page="forms">
    <!-- generated by scripts/build-catalog.js from data/guides/${esc(card.id)}.json and data/catalog.json: edit those, not this page -->
    <!-- fs:header -->
    <!-- /fs:header -->

    <main id="main">
    <section class="fs-page-head fs-page-head--intro fs-page-head--intro2 fs-accent-${cat.color}">
      <div class="fs-container">
        <ol class="fs-crumbs"><li><a href="/index.html">Home</a></li><li><a href="/Pages/forms.html">Forms</a></li><li><a href="${pageHref(cat)}">${esc(cat.name)}</a></li><li aria-current="page">${esc(card.code)}</li></ol>
        <span class="fs-eyebrow">${esc(card.code)}</span>
        <h1>${esc(i.title)}</h1>
        <p>${keepCodes(i.lead)}</p>
      </div>
    </section>

    <section class="fs-section fs-section--tight">
      <div class="fs-container fs-intro fs-intro--2 fs-accent-${cat.color}">
        <section class="fs-intro2__does" aria-labelledby="intro-does">
          <h2 id="intro-does">${esc(h.benefits)}</h2>
          <ul class="fs-intro2__benefits">${i.benefits.map((b) => `<li class="fs-card"><span class="fs-intro2__tick">${icon('i-check')}</span><h3>${esc(b.title)}</h3><p>${keepCodes(b.text)}</p></li>`).join('')}</ul>
        </section>
        <div class="fs-card fs-intro__card fs-intro2__card">
          <section aria-labelledby="intro-how"><h2 id="intro-how">${esc(h.process)}</h2>
            <ol class="fs-intro2__flow">${i.process.map((st, k) => `<li><span class="fs-intro__n" aria-hidden="true">${k + 1}</span><h3>${esc(st.title)}</h3><p>${keepCodes(st.text)}</p></li>`).join('')}</ol></section>
          <section aria-labelledby="intro-papers"><h2 id="intro-papers">${esc(h.papers)}</h2>
            <ul class="fs-intro2__papers">${i.papers.map((pp) => `<li><span class="fs-intro2__doc">${icon('i-file')}</span><div><h3>${esc(pp.name)}</h3><p>${keepCodes(pp.text)}</p></div></li>`).join('')}</ul></section>
          <section aria-labelledby="intro-after"><h2 id="intro-after">${esc(h.after)}</h2>
            <ol class="fs-intro2__after">${i.after.map((st) => `<li><h3>${esc(st.title)}</h3><p>${keepCodes(st.text)}</p></li>`).join('')}</ol></section>
          <dl class="fs-intro__facts">
            <div><dt>${icon('i-clock')}How long</dt><dd>${keepCodes(i.time)}</dd></div>
            <div><dt>${icon('i-tag')}What it costs</dt><dd>${keepCodes(i.cost)}</dd></div>
          </dl>
          <p class="fs-intro2__fit">${icon('i-info')}<span>${keepCodes(i.fit)}</span></p>
          <div class="fs-intro__actions">
            <a class="fs-btn fs-btn--secondary fs-intro__back" href="${pageHref(cat)}" data-leave>${icon('i-arrow', 'fs-intro__backicon')}Back</a>
            <a class="fs-btn fs-intro__go" href="${esc(card.url)}">Ready ${icon('i-arrow')}</a>
          </div>
        </div>
        <p class="fs-intro__sources">Based on ${i.sources.map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${sourceName(x.name)}</a>`).join(', ')}. ${helpFor(card)}</p>
      </div>
    </section>
    </main>${cat.safety ? QUICK_EXIT : ''}

    <!-- fs:footer -->
    <!-- /fs:footer -->
    <!-- fs:scripts -->
    <!-- /fs:scripts -->
    <script src="/js/intro.js" defer></script>
</body>
</html>
`;
}
// The third format (owner, December 1, 2026, on the living trust's page: "it explains how to create a living trust
// before it adequately explains why someone would want one ... Someone should be able to arrive at this page with
// absolutely zero legal knowledge and leave understanding what problem a living trust solves ... i like images like
// these two"): the page is the questions an ordinary person has, each answered in its own card, with diagrams
// (with and without, a container, an example, a comparison) where a picture explains it best. Its blocks:
// p, container, cards, flow, example, compare, two, list, terms, papers, steps. "On this page" leads to each.
function introBlock(b) {
  const tone = (t) => (t ? ` is-${t}` : '');
  switch (b.type) {
    case 'p': return `<p class="fs-intro3__p">${keepCodes(b.text)}</p>`;
    case 'container': return `<figure class="fs-intro3__box"><div class="fs-intro3__boxin"><p class="fs-intro3__boxtitle">${icon('i-shield')}${esc(b.title)}</p>
      <ul class="fs-intro3__boxitems">${b.items.map((x) => `<li><span class="fs-intro3__ico">${icon(x.icon)}</span>${esc(x.label)}</li>`).join('')}</ul></div>
      <figcaption><span><b>Now</b>${esc(b.now)}</span><span><b>Later</b>${esc(b.later)}</span></figcaption></figure>`;
    case 'cards': return `${b.title ? `<p class="fs-intro3__label">${esc(b.title)}</p>` : ''}<ul class="fs-intro3__cards">${b.items.map((x) => `<li><h3>${esc(x.title)}</h3><p>${keepCodes(x.text)}</p></li>`).join('')}</ul>`;
    case 'flow': return `<figure class="fs-intro3__flow"><div class="fs-intro3__flowcols">${b.columns.map((c) => `<div class="fs-intro3__flowcol"><p class="fs-intro3__flowtitle">${esc(c.title)}</p><ol>${c.steps.map((st, k) => `${k ? `<li class="fs-intro3__arrow" aria-hidden="true">${icon('i-arrow')}</li>` : ''}<li class="fs-intro3__node${tone(st.tone)}${st.small ? ' is-small' : ''}">${st.icon ? `<span class="fs-intro3__nodeico">${icon(st.icon)}</span>` : ''}<span class="fs-intro3__nodelabel">${esc(st.label)}</span>${st.items ? `<span class="fs-intro3__nodeitems" aria-hidden="true">${st.items.map((i) => icon(i)).join('')}</span>` : ''}${st.note ? `<span class="fs-intro3__nodenote">${esc(st.note)}</span>` : ''}</li>`).join('')}</ol></div>`).join('')}</div>${b.foot ? `<figcaption>${keepCodes(b.foot)}</figcaption>` : ''}</figure>`;
    case 'example': return `<div class="fs-intro3__example"><p class="fs-intro3__p">${esc(b.who)}</p><ul class="fs-intro3__assets">${b.assets.map((a) => `<li><span class="fs-intro3__ico">${icon(a.icon)}</span><span><b>${esc(a.value)}</b>${esc(a.label)}</span></li>`).join('')}</ul>
      <div class="fs-intro3__outcomes">${b.outcomes.map((o) => `<div class="fs-intro3__outcome${tone(o.tone)}"><h3>${icon(o.tone === 'good' ? 'i-check' : 'i-landmark')}${esc(o.title)}</h3><p>${esc(o.text)}</p></div>`).join('')}</div>${b.foot ? `<p class="fs-intro3__foot">${esc(b.foot)}</p>` : ''}</div>`;
    case 'compare': {
      // "mark": a column number (1 or 2) to tint as this page's own subject (the living trust beside a will). None by
      // default: a side-by-side of two choices tints neither, so the page never seems to pick one.
      const cell = (v) => { const [k, note] = String(v).split('|'); if (k === 'yes') return `<span class="fs-intro3__yes">${icon('i-check')}Yes</span>${note ? `<small>${esc(note)}</small>` : ''}`; if (k === 'no') return `<span class="fs-intro3__no">${icon('i-close')}No</span>`; return esc(v); };
      return `<div class="fs-intro3__tablewrap"><table class="fs-intro3__compare"><thead><tr>${b.head.map((h, k) => k ? `<th scope="col"${b.mark === k ? ' class="is-mark"' : ''}>${esc(h)}</th>` : '<td></td>').join('')}</tr></thead><tbody>${b.rows.map((r) => `<tr><th scope="row">${esc(r[0])}</th>${r.slice(1).map((c) => `<td>${cell(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${b.note ? `<p class="fs-intro3__foot">${keepCodes(b.note)}</p>` : ''}`;
    }
    case 'two': return `<div class="fs-intro3__two">${b.columns.map((c) => `<div class="fs-intro3__col${tone(c.tone)}"><h3>${esc(c.title)}</h3><ul>${c.items.map((x) => `<li>${icon(c.tone === 'good' ? 'i-check' : 'i-arrow')}<span>${keepCodes(x)}</span></li>`).join('')}</ul></div>`).join('')}</div>`;
    case 'list': return `<ul class="fs-intro3__list${tone(b.tone)}">${b.items.map((x) => `<li>${icon(b.tone === 'muted' ? 'i-info' : 'i-check')}<span>${keepCodes(x)}</span></li>`).join('')}</ul>`;
    case 'terms': return `<dl class="fs-intro3__terms">${b.items.map((x) => `<div><dt>${esc(x.term)}${x.also ? ` <small>${esc(x.also)}</small>` : ''}</dt><dd>${keepCodes(x.means)}</dd></div>`).join('')}</dl>`;
    case 'papers': return `<ul class="fs-intro3__papers">${b.items.map((x) => `<li><span class="fs-intro3__ico">${icon('i-file')}</span><div><h3>${esc(x.name)}</h3><p>${keepCodes(x.text)}</p></div></li>`).join('')}</ul>${b.note ? `<p class="fs-intro3__foot">${keepCodes(b.note)}</p>` : ''}`;
    case 'steps': return `<ol class="fs-intro3__steps">${b.items.map((x) => `<li><h3>${esc(x.title)}</h3><p>${keepCodes(x.text)}</p></li>`).join('')}</ol>${b.foot ? `<p class="fs-intro3__foot">${keepCodes(b.foot)}</p>` : ''}`;
    default: throw new Error('intro block type ' + b.type);
  }
}
function introPage3(card, cat, g) {
  const i = g.intro;
  const r = i.ready;
  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${esc(i.title)} | FormStar</title>
    <meta name="description" content="${esc(i.lead)}">
    <meta property="og:title" content="${esc(i.title)} | FormStar">
    <!-- fs:head -->
    <!-- /fs:head -->
</head>
<body class="fs" data-page="forms">
    <!-- generated by scripts/build-catalog.js from data/guides/${esc(card.id)}.json and data/catalog.json: edit those, not this page -->
    <!-- fs:header -->
    <!-- /fs:header -->

    <main id="main">
    <section class="fs-page-head fs-page-head--intro fs-page-head--intro3 fs-accent-${cat.color}">
      <div class="fs-container">
        <ol class="fs-crumbs"><li><a href="/index.html">Home</a></li><li><a href="/Pages/forms.html">Forms</a></li><li><a href="${pageHref(cat)}">${esc(cat.name)}</a></li><li aria-current="page">${esc(card.code)}</li></ol>
        <span class="fs-eyebrow">${esc(card.code)}</span>
        <h1>${esc(i.title)}</h1>
        <p>${keepCodes(i.lead)}</p>
      </div>
    </section>

    <section class="fs-section fs-section--tight">
      <div class="fs-container fs-intro fs-intro3 fs-accent-${cat.color}">
        <nav class="fs-intro3__toc" aria-label="On this page"><p>On this page</p><ol>${i.sections.map((x) => `<li><a href="#${esc(x.id)}">${esc(x.q)}</a></li>`).join('')}</ol></nav>
${i.sections.map((x) => `        <section class="fs-card fs-intro3__sec" id="${esc(x.id)}" aria-labelledby="${esc(x.id)}-h"><h2 id="${esc(x.id)}-h">${esc(x.q)}</h2>
          ${x.blocks.map(introBlock).join('\n          ')}
        </section>`).join('\n')}
        <section class="fs-card fs-intro3__ready" aria-labelledby="ready-h"><h2 id="ready-h">${esc(r.title)}</h2>
          <dl class="fs-intro__facts">
            <div><dt>${icon('i-clock')}How long</dt><dd>${keepCodes(r.time)}</dd></div>
            <div><dt>${icon('i-tag')}What it costs</dt><dd>${keepCodes(r.cost)}</dd></div>
            <div><dt>${icon('i-users')}Who it's for</dt><dd>${keepCodes(r.fit)}</dd></div>
          </dl>
          <div class="fs-intro__actions">
            <a class="fs-btn fs-btn--secondary fs-intro__back" href="${pageHref(cat)}" data-leave>${icon('i-arrow', 'fs-intro__backicon')}Back</a>
            <a class="fs-btn fs-intro__go" href="${esc(card.url)}">Ready ${icon('i-arrow')}</a>
          </div>
        </section>
        <p class="fs-intro__sources">Based on ${i.sources.map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${sourceName(x.name)}</a>`).join(', ')}. ${helpFor(card)}</p>
      </div>
    </section>
    </main>${cat.safety ? QUICK_EXIT : ''}

    <!-- fs:footer -->
    <!-- /fs:footer -->
    <!-- fs:scripts -->
    <!-- /fs:scripts -->
    <script src="/js/intro.js" defer></script>
</body>
</html>
`;
}
// The standard intro page (format 4; owner, December 1, 2026: "is this a format we can really standardize on for
// all the other form info pages? we need to build this with scalability in mind", and "it feels like theres a lot
// of content"). The same slots, in the same order, on every card; a slot without content is left out:
//   what    What it is: a few sentences and a picture (blocks)
//   why     Why it matters: a with/without picture (blocks; optional)
//   fit     Is it right for you? { yes: [...], no: [{ text, card }] }
//   how     How it works: the real process, 3-5 steps across [{ title, text }]
//   papers  What you'll get [{ name, text }] (+ papersNote)
//   after   After your papers are ready [{ title, text }] (+ afterNote)
//   faq     Common questions, each closed until opened [{ q, blocks }]
//   ready   time, cost, who, have: [...], then Back and Ready
// headings may rename a slot ("What is a living trust?"). scripts/check-guides.js holds each slot to its length.
const SLOTS = { what: 'What it is', why: 'Why it matters', fit: 'Is it right for you?', how: 'How it works', papers: 'What you’ll get', after: 'After your papers are ready', faq: 'Common questions' };
function introPage4(card, cat, g) {
  const i = g.intro;
  const h = Object.assign({}, SLOTS, i.headings || {});
  const byId = (id) => allForms.find((f) => f.id === id);
  const sec = (id, body, cls = '') => body ? `        <section class="fs-card fs-intro4__sec${cls}" id="${id}" aria-labelledby="${id}-h"><h2 id="${id}-h">${esc(h[id])}</h2>
          ${body}
        </section>` : '';
  const blocks = (list) => (list || []).map(introBlock).join('\n          ');
  const fit = i.fit ? `<div class="fs-intro3__two"><div class="fs-intro3__col is-good"><h3>It fits if</h3><ul>${i.fit.yes.map((x) => `<li>${icon('i-check')}<span>${keepCodes(x)}</span></li>`).join('')}</ul></div>
          <div class="fs-intro3__col is-muted"><h3>It may not fit if</h3><ul>${(i.fit.no || []).map((n) => { const c = n.card && byId(n.card); const go = c && c.status === 'live' && c.url && !c.shownIn;
            return `<li>${icon('i-arrow')}<span>${keepCodes(n.text)}${go ? ` <a href="${esc(guides[c.id] ? introHref(c) : c.url)}">${esc(c.title)}</a>` : ''}</span></li>`; }).join('')}</ul></div></div>` : '';
  const how = (i.how || []).length ? `<ol class="fs-intro4__how">${i.how.map((st, k) => `<li><span class="fs-intro__n" aria-hidden="true">${k + 1}</span><h3>${esc(st.title)}</h3><p>${keepCodes(st.text)}</p></li>`).join('')}</ol>` : '';
  const papers = (i.papers || []).length ? introBlock({ type: 'papers', items: i.papers, note: i.papersNote }) : '';
  const after = (i.after || []).length ? introBlock({ type: 'steps', items: i.after, foot: i.afterNote }) : '';
  const faq = (i.faq || []).length ? `<div class="fs-intro4__faq">${i.faq.map((f, k) => `<details${k ? '' : ''}><summary><span>${esc(f.q)}</span>${icon('i-chev')}</summary><div class="fs-intro4__ans">${blocks(f.blocks)}</div></details>`).join('')}</div>` : '';
  const r = i.ready;
  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${esc(i.title)} | FormStar</title>
    <meta name="description" content="${esc(i.lead)}">
    <meta property="og:title" content="${esc(i.title)} | FormStar">
    <!-- fs:head -->
    <!-- /fs:head -->
</head>
<body class="fs" data-page="forms">
    <!-- generated by scripts/build-catalog.js from data/guides/${esc(card.id)}.json and data/catalog.json: edit those, not this page -->
    <!-- fs:header -->
    <!-- /fs:header -->

    <main id="main">
    <section class="fs-page-head fs-page-head--intro fs-page-head--intro3 fs-page-head--intro4 fs-accent-${cat.color}">
      <div class="fs-container">
        <ol class="fs-crumbs"><li><a href="/index.html">Home</a></li><li><a href="/Pages/forms.html">Forms</a></li><li><a href="${pageHref(cat)}">${esc(cat.name)}</a></li><li aria-current="page">${esc(card.code)}</li></ol>
        <span class="fs-eyebrow">${esc(card.code)}</span>
        <h1>${esc(i.title)}</h1>
        <p>${keepCodes(i.lead)}</p>
      </div>
    </section>

    <section class="fs-section fs-section--tight">
      <div class="fs-container fs-intro fs-intro3 fs-intro4 fs-accent-${cat.color}">
${'' /* The Ready box first (owner, December 1, 2026: "so an experienced user doesn't have to scroll through a bunch of stuff"); Back and Ready again at the end. */}        <section class="fs-card fs-intro3__ready fs-intro4__ready" aria-labelledby="ready-h"><h2 id="ready-h">${esc(r.title)}</h2>
          <dl class="fs-intro4__facts">
            <div><dt>${icon('i-clock')}How long</dt><dd>${keepCodes(r.time)}</dd></div>
            <div><dt>${icon('i-tag')}What it costs</dt><dd>${keepCodes(r.cost)}</dd></div>
            <div><dt>${icon('i-users')}Who it’s for</dt><dd>${keepCodes(r.who)}</dd></div>
          </dl>
          ${(r.have || []).length ? `<div class="fs-intro4__have"><p class="fs-intro3__label">Have these ready</p>${introBlock({ type: 'list', items: r.have })}</div>` : ''}
          <div class="fs-intro__actions">
            <a class="fs-btn fs-btn--secondary fs-intro__back" href="${pageHref(cat)}" data-leave>${icon('i-arrow', 'fs-intro__backicon')}Back</a>
            <a class="fs-btn fs-intro__go" href="${esc(card.url)}">Ready ${icon('i-arrow')}</a>
          </div>
        </section>
${[sec('what', blocks(i.what)), sec('why', blocks(i.why)), sec('fit', fit), sec('how', how), sec('papers', papers), sec('after', after), sec('faq', faq, ' fs-intro4__faqsec')].filter(Boolean).join('\n')}
        <div class="fs-intro4__end"><p>${esc(r.title)}</p><div class="fs-intro__actions">
          <a class="fs-btn fs-btn--secondary fs-intro__back" href="${pageHref(cat)}" data-leave>${icon('i-arrow', 'fs-intro__backicon')}Back</a>
          <a class="fs-btn fs-intro__go" href="${esc(card.url)}">Ready ${icon('i-arrow')}</a>
        </div></div>
        <p class="fs-intro__sources">Based on ${i.sources.map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${sourceName(x.name)}</a>`).join(', ')}. ${helpFor(card)}</p>
      </div>
    </section>
    </main>${cat.safety ? QUICK_EXIT : ''}

    <!-- fs:footer -->
    <!-- /fs:footer -->
    <!-- fs:scripts -->
    <!-- /fs:scripts -->
    <script src="/js/intro.js" defer></script>
</body>
</html>
`;
}
const checklistIndex = {};
cats.forEach((cat) => shown(cat).filter((f) => f.status === 'live' && f.url && guides[f.id]).forEach((card) => {
  const g = guides[card.id];
  const html = ({ 4: introPage4, 3: introPage3, 2: introPage2 }[g.intro.format] || introPage)(card, cat, g);
  const rel = path.join('Pages', 'start-' + card.id + '.html');
  const file = path.join(PUBLIC, rel);
  const synced = () => { delete require.cache[require.resolve('./sync-layout.js')]; return require('./sync-layout.js').applyLayout(html, rel); };
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (before !== synced()) { writeWhole(file, html); console.log(`built: ${rel}`); }
  Object.entries(g.checklists || {}).forEach(([folder, steps]) => {
    const f = (card.chooser ? membersOf(card) : [card]).find((m) => folderOf(m) === folder) || card;
    // The packet's form numbers, to tell which a person's finished packet has (a step's "if": anyForms).
    const codes = ((packets[folder] || {}).forms || []).map((x) => x.code);
    // Where its forms go (the line under "Your forms are ready", which scripts/sync-layout.js writes into the page)
    // and who to ask for help (the footer of "Your Filing Checklist.pdf", js/my-documents.js).
    const finish = rules.finishFor(DESTINATIONS, g, folder, steps);
    const referral = rules.referralFor(DESTINATIONS, g, finish);
    // A finish line that follows the answers (guide "destinationWhen", December 15, 2026): js/my-documents.js shows the
    // first whose "if" holds instead of the one sync-layout.js writes into the page (MC-031's witness).
    const when = rules.variantsFor(DESTINATIONS, g, folder);
    checklistIndex[folder] = { card: card.id, code: f.code, title: f.title, codes, steps,
      finish: Object.assign({ kind: finish.kind, line: finish.line, court: finish.court }, when.length ? { when } : {}), referral: { kind: referral.kind, text: referral.text } };
  });
}));
{
  const rel = path.join('data', 'checklists.json');
  const text = JSON.stringify(checklistIndex, null, 1) + '\n';
  const file = path.join(PUBLIC, rel);
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) { writeWhole(file, text); console.log('built: ' + rel); }
}

/* ---- The menu's form search (js/site.js): every live form, by its name and number ------------------------ */
// A form behind a card that asks first is found under its own name and number, and goes to that card.
{
  const entries = [];
  cats.forEach((cat) => cat.forms.filter((f) => f.status === 'live' && f.url).forEach((f) => {
    const card = f.shownIn ? allForms.find((c) => c.id === f.shownIn) : f;
    if (!card || card.status !== 'live') return;
    const href = guides[card.id] ? introHref(card) : card.url;
    entries.push({ code: f.code, title: f.title, cat: cat.name, href, via: f.shownIn ? card.title : undefined, words: [f.summary || '', (f.includes || []).join(' '), (f.chooser ? membersOf(f) : [f]).map(folderOf).map((k) => (EXTRAS[k] || []).map((x) => x.code).join(' ')).join(' ')].join(' ') });
  }));
  const rel = path.join('data', 'search.json');
  const text = JSON.stringify(entries) + '\n';
  const file = path.join(PUBLIC, rel);
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) { writeWhole(file, text); console.log('built: ' + rel); }
}

/* ---- Forms page: category filters and coming-soon forms ------------------------------------- */
const filterCats = listed;
const filters = `<ul class="fs-filter-list">
  <li><button class="fs-filter" type="button" data-filter="" aria-pressed="true"><span class="fs-filter__dot"></span>All forms</button></li>
${filterCats.map((c) => `  <li><button class="fs-filter fs-accent-${c.color}" type="button" data-filter="${c.id}" aria-pressed="false"><span class="fs-filter__dot"></span>${esc(c.name)}<span class="fs-filter__count">${shown(c).length}</span></button></li>`).join('\n')}
</ul>`;
const liveForms = filterCats.flatMap((c) => shown(c).filter((f) => f.status === 'live' && f.url).map((f) => formCard(f, c))).join('\n');
const soonForms = filterCats.flatMap((c) => shown(c).filter((f) => !(f.status === 'live' && f.url)).map((f) => formCard(f, c))).join('\n');
edit('Pages/forms.html', (t) => replaceBlock(replaceBlock(replaceBlock(t, 'filters', filters), 'soon', `<ul class="fs-form-grid" id="soon-forms-list">\n${soonForms}\n</ul>`),
  'live', `<ul class="fs-form-grid" id="live-forms-list">\n${liveForms || '<li class="fs-empty">The first forms are on their way. See what\u2019s coming below.</li>'}\n</ul>`)
  // The live cards' "View Form Packet Details" buttons need the dialog's script.
  .replace(/(<!-- \/fs:scripts -->)(?![\s\S]*packet-details\.js)/, `$1\n    ${PACKET_SCRIPT}`));

/* ---- Then copy the header and footer into every page ---------------------------------------- */
// --skip-forms: every page but the interviews (public/Forms/), for a build while interviews are being republished.
// --changed (December 15, 2026): only the pages whose layout inputs or file changed since the last sync (sync-layout.js
// keeps a record), not all 474 pages and 609 MB of interviews every publish (61 s). --forms <folder>: an interview
// whose pages were just replaced (publish-interview.js) or put back (the pipeline) is done whatever the record says.
// --full: every page, as before.
{
  const arg = (n) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null; };
  const syncArgs = process.argv.includes('--skip-forms') ? ['--skip-forms'] : process.argv.includes('--full') ? [] : ['--changed'];
  if (arg('--forms')) syncArgs.push('--forms', arg('--forms'));
  execFileSync(process.execPath, [path.join(__dirname, 'sync-layout.js')].concat(syncArgs), { stdio: 'inherit', env: LOCK.childEnv() });
}
