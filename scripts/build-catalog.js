#!/usr/bin/env node
/**
 * Builds everything the forms catalog drives, from public/data/catalog.json:
 *
 *   public/Pages/<category page>   one page per category (its forms, what to have ready, related)
 *   partials/header.html           the Forms menu (desktop and phone)   <!-- catalog:menu|mobile -->
 *   partials/footer.html           the Forms links                      <!-- catalog:footer -->
 *   index.html                     the "What do you need to file?" grid <!-- catalog:home -->
 *   Pages/forms.html               category filters, coming-soon forms  <!-- catalog:filters|soon -->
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

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const isLive = (cat) => cat.forms.some((f) => f.status === 'live' && f.url);
const FREE = catalog.pricing === 'free'; // every form free for now: "Free" on every card, no prices
const isFree = (form, cat) => FREE || form.free || cat.free;
const listed = cats.filter((c) => c.listed !== false && !c.dynamic);
const liveCats = listed.filter(isLive);
const soonCats = listed.filter((c) => !isLive(c));
const pageHref = (cat) => `/Pages/${cat.page}`;
const img = (key, w = 800) => `/Images/photos/${key}-${w}.webp`;
const codes = (cat) => cat.forms.map((f) => f.code).filter(Boolean).slice(0, 3).join(', ');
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
const desktopMenu = `<div class="fs-menu fs-menu--mega" id="fs-forms-menu">
  ${desktopCols}
  <a class="fs-menu__all" href="/Pages/forms.html"><span>Go to My Forms</span>${icon('i-arrow')}</a>
</div>`;
const mobileMenu = `<div class="fs-mobile__group">
  <p class="fs-mobile__label">${soonCats.length ? 'Available now' : 'Forms'}</p>
${liveCats.map(menuItem).join('\n').replace(/^/gm, '  ')}${soonCats.length ? `
  <p class="fs-mobile__label">Coming soon</p>
${soonCats.map(menuItem).join('\n').replace(/^/gm, '  ')}` : ''}
  <a class="fs-menu__all" href="/Pages/forms.html"><span>Go to My Forms</span>${icon('i-arrow')}</a>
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

/* ---- Form cards ------------------------------------------------------------------------------ */
function formCard(form, cat) {
  const live = form.status === 'live' && !!form.url;
  const free = isFree(form, cat);
  // A card that can be started says so with its Start button; "Available" and "Free" pills were taken
  // off at the owner's request (November 19, 2026). Only a form still on the way gets a pill.
  void free;
  const pills = live ? '' : '<span class="fs-pill fs-pill--soon">Coming soon</span>';
  const meta = form.who ? `\n  <ul class="fs-form-card__meta"><li>${icon('i-check')}${esc(form.who)}</li></ul>` : '';
  // Each form code stays on one line ("DV-110", never "DV-" / "110").
  const includes = form.includes ? `\n  <p class="fs-form-card__includes"><strong>Includes</strong> ${form.includes.map((c) => (/^[A-Z0-9()-]+$/.test(c) ? `<span class="fs-nowrap">${esc(c)}</span>` : esc(c))).join(', ')}</p>` : '';
  const foot = live
    ? `<a class="fs-btn fs-btn--block" href="${esc(form.url)}">Start ${esc(form.code)} ${icon('i-arrow')}</a>`
    : `<p class="fs-form-card__soon">${icon('i-clock')}Coming soon</p>`;
  return `<li class="fs-form-card fs-accent-${cat.color}${live ? '' : ' is-soon'}" data-category="${cat.id}">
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
function categoryPage(cat) {
  const live = isLive(cat) || cat.dynamic;
  // No "Available now" / "Free" tags in the page head (taken off at the owner's request, November 19,
  // 2026); a category with nothing to start yet still says "Coming soon".
  const tags = !live ? '<span class="fs-pill fs-pill--soon">Coming soon</span>' : '';
  const forms = cat.dynamic
    ? `<ul class="fs-form-grid" id="more-forms-list"><li class="fs-empty">Loading forms&hellip;</li></ul>`
    : cat.forms.length
      ? `<ul class="fs-form-grid">\n${cat.forms.map((f) => formCard(f, cat)).join('\n')}\n</ul>`
      : `<div class="fs-empty"><p><strong>These forms are on the way.</strong></p><p>In the meantime, see the forms you can start today.</p><a class="fs-btn fs-mt-4" href="/Pages/forms.html">Browse forms</a></div>`;
  const notes = [cat.safety ? null : cat.note, SELF_HELP].filter(Boolean).map((n) => `<div class="fs-notice fs-mt-4">${icon('i-info')}<div>${n}</div></div>`).join('\n');
  // Safety pages (domestic violence): the safety line comes first, and a quick-exit button leaves the site at once.
  const calls = (cat.calls || []).map((c) => `<a class="fs-btn fs-btn--sm ${c.urgent ? 'fs-btn--urgent' : 'fs-btn--secondary'}" href="tel:${esc(c.tel)}">${esc(c.label)}</a>`).join('');
  const safetyNote = cat.safety && cat.note ? `<div class="fs-notice fs-notice--warn fs-mb-8" role="note">${icon('i-shield')}<div><strong>Your safety comes first.</strong> ${cat.note}${calls ? `<div class="fs-notice__actions">${calls}</div>` : ''}</div></div>\n` : '';
  const quickExit = cat.safety ? `
    <a class="fs-quick-exit" href="https://www.google.com/search?q=weather" rel="noreferrer" onclick="event.preventDefault(); window.open('https://www.google.com/search?q=weather', '_blank'); window.location.replace('https://www.google.com/search?q=weather');">Quick exit</a>` : '';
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
  const startScripts = false ? `
    <script src="/CountyLookup/zipData.js"></script>
    <script src="/js/start-form.js"></script>` : '';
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

/* ---- Forms page: category filters and coming-soon forms ------------------------------------- */
const filterCats = listed;
const filters = `<ul class="fs-filter-list">
  <li><button class="fs-filter" type="button" data-filter="" aria-pressed="true"><span class="fs-filter__dot"></span>All forms</button></li>
${filterCats.map((c) => `  <li><button class="fs-filter fs-accent-${c.color}" type="button" data-filter="${c.id}" aria-pressed="false"><span class="fs-filter__dot"></span>${esc(c.name)}<span class="fs-filter__count">${c.forms.length}</span></button></li>`).join('\n')}
</ul>`;
const liveForms = filterCats.flatMap((c) => c.forms.filter((f) => f.status === 'live' && f.url).map((f) => formCard(f, c))).join('\n');
const soonForms = filterCats.flatMap((c) => c.forms.filter((f) => !(f.status === 'live' && f.url)).map((f) => formCard(f, c))).join('\n');
edit('Pages/forms.html', (t) => replaceBlock(replaceBlock(replaceBlock(t, 'filters', filters), 'soon', `<ul class="fs-form-grid" id="soon-forms-list">\n${soonForms}\n</ul>`),
  'live', `<ul class="fs-form-grid" id="live-forms-list">\n${liveForms || '<li class="fs-empty">The first forms are on their way. See what\u2019s coming below.</li>'}\n</ul>`));

/* ---- Then copy the header and footer into every page ---------------------------------------- */
execFileSync(process.execPath, [path.join(__dirname, 'sync-layout.js')], { stdio: 'inherit' });
