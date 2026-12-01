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
 * then runs sync-layout.js so every page has the new header and footer.
 *
 *   node scripts/build-catalog.js
 *
 * To add a form: add it to its category in catalog.json (status "soon" until it's ready). To make it
 * startable: publish the interview to public/Forms/<FORM>/, add Firestore forms/<id> (admin console),
 * set the form's "start" to that id and "status" to "live", and run this script.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const PUBLIC = path.join(__dirname, '..', 'public');
const catalog = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data', 'catalog.json'), 'utf8'));
const cats = catalog.categories;
// Cards that ask first (business/FINDING-FORMS-PLAN.md, December 1, 2026). A card with "chooser" opens a
// page of plain questions (data/choosers.json, built below into Pages/<page>) that leads to one of its
// forms. Those forms ("shownIn": the card's id) stay their own interviews, unchanged, with their own
// catalog entries (the interview's page head, My Forms, packet details), but get no card of their own.
const choosers = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data', 'choosers.json'), 'utf8'));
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
  if (after !== before) { fs.writeFileSync(file + '.tmp', after); fs.renameSync(file + '.tmp', file); console.log(`updated: ${rel}`); }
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
const desktopMenu = `<div class="fs-menu fs-menu--mega" id="fs-forms-menu">
  ${myFormsLink}
  ${desktopCols}
</div>`;
const mobileMenu = `<div class="fs-mobile__group">
  ${myFormsLink}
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
    const code = full.split(' ')[0];
    forms.push({ code, title: full.slice(code.length).replace(COPY_NOTE, '').trim(), file: `/Forms/${folder}/${f.pdfFile}`, pages: f.pdfPages || null });
  });
  // A one-form interview names no packet forms: its PDFs are the forms.
  if (!forms.length) (site.pdfs || []).forEach((pdf) => {
    if (fs.existsSync(path.join(dir, pdf))) forms.push({ code: form.code, title: form.title, file: `/Forms/${folder}/${pdf}`, pages: null });
  });
  if ((form.includes || []).some((t) => /\bMC-025\b/.test(t)) && !seen.has('MC-025')) forms.push(MC025);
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
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) { fs.writeFileSync(file, text); console.log(`updated: data/packets.json (${Object.keys(packets).length} packets)`); }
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
  const includes = form.includes ? `\n  <p class="fs-form-card__includes"><strong>Includes</strong> ${form.includes.map((c) => linkCodes(c, pk)).join(', ')}</p>` : '';
  const details = live && packets[packetKey(form)]
    ? `<button class="fs-btn fs-btn--secondary fs-btn--block fs-packet-btn" type="button" data-packet="${esc(packetKey(form))}">View Form Packet Details</button>\n    `
    : '';
  // A card that asks first starts with its questions, not one form: "Start", not "Start FW-001".
  const foot = live
    ? `${details}<a class="fs-btn fs-btn--block" href="${esc(form.url)}">Start${form.chooser ? '' : ` ${esc(form.code)}`} ${icon('i-arrow')}</a>`
    : `<p class="fs-form-card__soon">${icon('i-clock')}Coming soon</p>`;
  // The interviews the card stands for, for js/approvals.js (its links can't say: the form numbers under
  // "Includes" link into /Forms/ too). A card that asks first stands for each interview behind it.
  const stands = !live ? [] : (form.chooser ? membersOf(form) : [form]).map((m, i, all) => ({ folder: folderOf(m), code: m.code, name: all.filter((x) => x.code === m.code).length > 1 ? m.title : undefined })).filter((x) => x.folder);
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
const SELF_HELP = 'FormStar can’t tell you which form to use or what to write. For free help deciding, visit the <a href="https://selfhelp.courts.ca.gov/" target="_blank" rel="noopener">California Courts Self-Help Guide</a> or your court’s self-help center.';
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
  const notes = [cat.safety ? null : cat.note, SELF_HELP].filter(Boolean).map((n) => `<div class="fs-notice fs-mt-4">${icon('i-info')}<div>${n}</div></div>`).join('\n');
  // Safety pages (domestic violence): the safety line comes first, and a quick-exit button leaves the site at once.
  const calls = (cat.calls || []).map((c) => `<a class="fs-btn fs-btn--sm ${c.urgent ? 'fs-btn--urgent' : 'fs-btn--secondary'}" href="tel:${esc(c.tel)}">${esc(c.label)}</a>`).join('');
  const safetyNote = cat.safety && cat.note ? `<div class="fs-notice fs-notice--warn fs-mb-8" role="note">${icon('i-shield')}<div><strong>Your safety comes first.</strong> ${cat.note}${calls ? `<div class="fs-notice__actions">${calls}</div>` : ''}</div></div>\n` : '';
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
  if (before !== synced()) { fs.writeFileSync(file + '.tmp', html); fs.renameSync(file + '.tmp', file); console.log(`built: Pages/${cat.page}`); }
}

/* ---- Cards that ask first: one page of plain questions per chooser --------------------------- */
// The rule every answer keeps (business/FINDING-FORMS-PLAN.md) is checked in scripts/check-choosers.js;
// the build stops on any problem, so no page can lead somewhere without a reason.
{
  const problems = require('./check-choosers').checkChoosers(choosers, catalog);
  if (problems.length) throw new Error('data/choosers.json breaks the rule for cards that ask first:\n  ' + problems.join('\n  '));
}
const SELF_HELP_SHORT = 'For free help deciding, visit the <a href="https://selfhelp.courts.ca.gov/" target="_blank" rel="noopener">California Courts Self-Help Guide</a> or your court’s self-help center.';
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
<div class="fs-ask__nav">${back('Change my answers')}</div>`;
        }
        results.push(`<section class="fs-ask__step fs-ask__result" data-step="${go}" aria-labelledby="ask-${go}-h" hidden>
${inner}
<p class="fs-help fs-ask__selfhelp">${SELF_HELP_SHORT}</p>
</section>`);
      }
      return `<button class="fs-choice fs-ask__answer" type="button" data-go="${esc(go)}"><span class="fs-ask__text"><span class="fs-ask__label">${esc(a.label)}</span>${a.detail ? `<span class="fs-ask__detail">${esc(a.detail)}</span>` : ''}</span>${icon('i-arrow', 'fs-ask__go')}</button>`;
    }).join('\n');
    return `<section class="fs-ask__step" data-step="${sid}" aria-labelledby="ask-${sid}-h" hidden>
<h2 id="ask-${sid}-h" tabindex="-1">${esc(st.question)}</h2>${st.help ? `\n<p class="fs-ask__help">${esc(st.help)}</p>` : ''}
<div class="fs-ask__answers">
${answers}
</div>
<details class="fs-ask__unsure"><summary>I’m not sure</summary><div><p>${esc(st.notSure)}</p><p>${SELF_HELP_SHORT}</p></div></details>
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
  if (before !== synced()) { fs.writeFileSync(file + '.tmp', html); fs.renameSync(file + '.tmp', file); console.log(`built: ${rel}`); }
});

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
execFileSync(process.execPath, [path.join(__dirname, 'sync-layout.js')], { stdio: 'inherit' });
