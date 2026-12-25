/* FormStar site chrome: the header menus, the cart drawer and badge, and sign-in state.
   Shared by every public page. Page-specific behavior stays in each page. */
(function () {
  'use strict';

  var html = document.documentElement;
  var body = document.body;
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  /* ---- Sign-in state ------------------------------------------------------------------- */
  function setAuth(signedIn) {
    if (signedIn) html.setAttribute('data-auth', 'in'); else html.removeAttribute('data-auth');
    try { localStorage.setItem('fs_auth', signedIn ? 'in' : 'out'); if (!signedIn) localStorage.removeItem('fs_developer'); } catch (e) {}
    markDeveloper();
  }
  // A developer: the approver signed in here. js/approvals.js remembers them in this browser (fs_developer, their
  // email) once the server says they are one, and forgets them when it says they aren't; signing out forgets them
  // too. The page is then html.fs-developer for that account only, on every page, the interviews included (they
  // run without Firebase): the cards' packet details, and the interviews' developer tools (js/interview.js).
  function developerHere() {
    try {
      var dev = localStorage.getItem('fs_developer');
      var u = JSON.parse(localStorage.getItem('fs_user') || 'null');
      return !!dev && localStorage.getItem('fs_auth') === 'in' && !!u && String(u.e || '').toLowerCase() === dev;
    } catch (e) { return false; }
  }
  function markDeveloper() {
    var on = developerHere();
    if (html.classList.contains('fs-developer') !== on) html.classList.toggle('fs-developer', on);
  }
  window.FormStarDeveloper = { refresh: markDeveloper };
  // The account menu in the header: initials, name and email of whoever is signed in.
  function showAccount(user) {
    var name = (user && (user.displayName || (user.email || '').split('@')[0])) || '';
    var initials = name.split(/[\s._-]+/).filter(Boolean).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('') || '•';
    $$('[data-fs-initials]').forEach(function (el) { el.textContent = initials; });
    $$('[data-fs-name]').forEach(function (el) { el.textContent = (user && user.displayName) || 'Your account'; });
    $$('[data-fs-email]').forEach(function (el) { el.textContent = (user && user.email) || ''; });
  }
  // Who is signed in, remembered for the pages that run without Firebase: the form interviews are
  // built without it, so their header showed "Sign in" to someone who had just signed in on the home
  // page. Only the name and email the header shows are kept, in this browser.
  function rememberUser(user) {
    try {
      if (!user) { localStorage.removeItem('fs_user'); return; }
      var was = JSON.parse(localStorage.getItem('fs_user') || 'null') || {};
      var next = { n: user.displayName || '', e: user.email || '' };
      // The account's ZIP and state, kept for the interviews: they pick the court's county from it
      // (js/interview.js; owner's request, November 25, 2026). Not the street. Read again from the
      // account every few hours, and at once when Account settings saves (FormStarAccount.remember).
      if (was.e === next.e && was.z) { next.z = was.z; next.s = was.s || ''; next.zt = was.zt || 0; }
      localStorage.setItem('fs_user', JSON.stringify(next));
      if (!(next.zt > Date.now() - 6 * 3600 * 1000) && window.firebase && firebase.firestore) {
        firebase.firestore().collection('users').doc(user.uid).get().then(function (doc) {
          remember((doc.exists && doc.data().address) || {});
        }).catch(function () {});
      }
    } catch (e) {}
  }
  function remember(address) {
    try {
      var u = JSON.parse(localStorage.getItem('fs_user') || 'null');
      if (!u) return;
      u.z = /^\d{5}$/.test(String(address.zip || '')) ? String(address.zip) : '';
      u.s = String(address.state || '');
      u.zt = Date.now();
      localStorage.setItem('fs_user', JSON.stringify(u));
    } catch (e) {}
  }
  window.FormStarAccount = { remember: remember };
  // Whoever signed in last in this browser: the account menu shows them at once, and Firebase
  // (where the page has it) corrects it when it answers.
  var known = null;
  try { if (localStorage.getItem('fs_auth') === 'in') known = JSON.parse(localStorage.getItem('fs_user') || 'null') || {}; } catch (e) {}
  if (known) showAccount({ displayName: known.n, email: known.e });
  var auth = null;
  if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length && firebase.auth) {
    auth = firebase.auth();
    auth.onAuthStateChanged(function (user) { setAuth(!!user); showAccount(user); rememberUser(user); markDeveloper(); });
    // "Sign out" on a page without Firebase comes here as ?signout=1.
    if (/[?&]signout=1\b/.test(location.search)) {
      auth.signOut().then(function () {
        setAuth(false); rememberUser(null);
        history.replaceState(null, '', location.pathname + location.hash);
      });
    }
  } else if (known) {
    setAuth(true);
  }
  $$('[data-fs-signout]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (!auth) { window.location.href = '/index.html?signout=1'; return; }
      auth.signOut().then(function () {
        rememberUser(null);
        setAuth(false);
        window.location.href = '/index.html';
      }).catch(function (err) { alert('We couldn’t sign you out: ' + err.message); });
    });
  });

  /* ---- Back, before every row of crumbs ------------------------------------------------ */
  // Owner's request, December 24, 2026: the interviews had "Back" before their crumbs (Home / Forms / Court fee
  // waivers / FW-001); the start pages (DV-100's), the category pages and the rest had the crumbs alone. Every row of
  // crumbs now has it, here for every page at once (pages are written by build-catalog.js, sync-layout.js and by hand).
  // It goes to the crumb above this page, or back to the page you came from when that is a page of this site, as the
  // interview's does (js/interview.js leave()). Tested by tools/tests/back-button.test.js.
  function cameFromHere() {
    var ref = null;
    try { ref = document.referrer ? new URL(document.referrer) : null; } catch (err) { ref = null; }
    return !!ref && ref.origin === location.origin && ref.pathname !== location.pathname && window.history.length >= 2;
  }
  Array.prototype.forEach.call(document.querySelectorAll('ol.fs-crumbs'), function (ol) {
    var parent = ol.parentElement;
    if (!parent || parent.querySelector(':scope > .fs-interview-back, :scope > .fs-back')) return;
    var links = ol.querySelectorAll('a[href]');
    var up = links[links.length - 1];
    if (!up) return;
    var nav = document.createElement('div');
    nav.className = 'fs-crumbs-nav';
    var back = document.createElement('a');
    back.className = 'fs-back';
    back.href = up.getAttribute('href');
    back.innerHTML = '<svg aria-hidden="true"><use href="#i-arrow"/></svg>Back';
    back.addEventListener('click', function (e) {
      if (!cameFromHere()) return;
      e.preventDefault();
      window.history.back();
    });
    parent.insertBefore(nav, ol);
    nav.appendChild(back);
    nav.appendChild(ol);
  });

  /* ---- Current page in the menu ------------------------------------------------------- */
  var page = body.getAttribute('data-page');
  if (page) $$('[data-nav="' + page + '"]').forEach(function (a) { a.setAttribute('aria-current', 'page'); });

  /* ---- Forms dropdown ------------------------------------------------------------------ */
  $$('[data-fs-dropdown]').forEach(function (item) {
    var btn = $('button', item);
    var closeTimer = null;
    var byHover = false; // opened by the pointer arriving, not by a click
    function open() { clearTimeout(closeTimer); item.classList.add('is-open'); btn.setAttribute('aria-expanded', 'true'); }
    function close() { byHover = false; item.classList.remove('is-open'); btn.setAttribute('aria-expanded', 'false'); }
    // With a mouse, hovering has already opened the menu by the time the click lands, so that click
    // keeps it open; it used to toggle it shut, and the menu seemed not to answer until a second click.
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (item.classList.contains('is-open') && !byHover) close(); else { byHover = false; open(); }
    });
    if (window.matchMedia('(hover: hover)').matches) {
      item.addEventListener('mouseenter', function () { if (!item.classList.contains('is-open')) byHover = true; open(); });
      // Not while someone is typing in its search (the pointer often wanders off while they do).
      item.addEventListener('mouseleave', function () {
        var typing = document.activeElement && item.contains(document.activeElement) && document.activeElement.matches('input');
        if (!typing) closeTimer = setTimeout(close, 180);
      });
    }
    document.addEventListener('click', function (e) { if (!item.contains(e.target)) close(); });
    item.addEventListener('keydown', function (e) { if (e.key === 'Escape') { close(); btn.focus(); } });
    item.addEventListener('focusout', function (e) { if (!item.contains(e.relatedTarget)) close(); });
  });

  /* ---- Form search, in the Forms menu ---------------------------------------------------------- */
  // Owner's request, December 1, 2026: under "Go to My Forms", a search where typing a form's name or number
  // shows the forms that match, each going to it (its intro page). Every word typed must match the form's
  // number, name, category or summary; a number match comes first, then a name that starts with it. Up and
  // down choose, Enter goes, Escape clears. From data/search.json (scripts/build-catalog.js).
  var searchIndex = null;
  function formIndex() {
    if (!searchIndex) {
      var css = (document.querySelector('link[href*="formstar.css"]') || {}).href || '';
      var base = css ? css.replace(/css\/formstar\.css.*$/, '') : '/';
      searchIndex = fetch(base + 'data/search.json').then(function (r) { return r.ok ? r.json() : []; }).catch(function () { searchIndex = null; return []; });
    }
    return searchIndex;
  }
  function norm(t) { return String(t || '').toLowerCase().replace(/[‘’']/g, '').replace(/\s+/g, ' '); }
  function compact(t) { return norm(t).replace(/[^a-z0-9]/g, ''); }
  // The words typed, without punctuation at either end ("divorce?" is "divorce"; "fl-100" stays whole).
  function wordsOf(q) { return norm(q).split(/[\s,]+/).map(function (w) { return w.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ''); }).filter(Boolean); }
  // One rule for every form search on the site: this menu's and the catalog's own on My Forms
  // (Pages/forms.html), so "fl100", "FL 100" and "fl-100" all find FL-100 in both (December 23, 2026).
  // hay: norm() of the text to search; codes: compact() of the form numbers.
  window.FormStarSearch = {
    norm: norm, compact: compact, words: wordsOf,
    has: function (hay, codes, w) { return hay.indexOf(w) >= 0 || (!!compact(w) && codes.indexOf(compact(w)) >= 0); }
  };
  function findForms(list, q) {
    var words = wordsOf(q);
    if (!words.length) return [];
    var cq = compact(q);
    return list.map(function (f) {
      var hay = norm([f.code, f.title, f.cat, f.via, f.words].join(' '));
      var hayc = compact(f.code);
      if (!words.every(function (w) { return hay.indexOf(w) >= 0 || (compact(w) && hayc.indexOf(compact(w)) >= 0); })) return null;
      var codes = String(f.code).split(/,\s*/).map(compact);
      var t = norm(f.title), nq = norm(q).trim();
      var score = codes.some(function (c) { return c === cq; }) ? 0 : codes.some(function (c) { return cq && c.indexOf(cq) === 0; }) ? 1
        : t.indexOf(nq) === 0 ? 2 : t.indexOf(nq) >= 0 ? 3 : 4;
      return { f: f, score: score };
    }).filter(Boolean).sort(function (a, b) { return a.score - b.score || a.f.title.localeCompare(b.f.title); }).slice(0, 8).map(function (x) { return x.f; });
  }
  $$('[data-fs-form-search]').forEach(function (box) {
    var input = $('input', box);
    var list = $('.fs-menu-search__list', box);
    var at = -1;
    function options() { return $$('.fs-menu-search__opt', list); }
    function choose(i) {
      var o = options();
      at = o.length ? (i + o.length) % o.length : -1;
      o.forEach(function (el, k) { el.setAttribute('aria-selected', k === at ? 'true' : 'false'); });
      if (at >= 0) { input.setAttribute('aria-activedescendant', o[at].id); o[at].scrollIntoView({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant');
    }
    function show(items, q) {
      list.textContent = '';
      at = -1;
      input.removeAttribute('aria-activedescendant');
      if (!q.trim()) { list.hidden = true; input.setAttribute('aria-expanded', 'false'); return; }
      if (!items.length) {
        var none = document.createElement('li');
        none.className = 'fs-menu-search__none';
        none.setAttribute('role', 'presentation');
        none.innerHTML = 'No forms match “' + esc(q.trim()) + '”. <a href="/Pages/forms.html#available-group">See all forms</a>';
        list.appendChild(none);
      }
      items.forEach(function (f, k) {
        var li = document.createElement('li');
        li.setAttribute('role', 'presentation');
        var a = document.createElement('a');
        a.className = 'fs-menu-search__opt';
        a.id = input.id + '-opt-' + k;
        a.href = f.href;
        a.setAttribute('role', 'option');
        a.setAttribute('aria-selected', 'false');
        a.innerHTML = '<span class="fs-menu-search__code">' + esc(f.code) + '</span><span class="fs-menu-search__text"><span class="fs-menu-search__title">' + esc(f.title) + '</span>'
          + '<span class="fs-menu-search__cat">' + esc(f.via ? f.cat + ' · in “' + f.via + '”' : f.cat) + '</span></span>';
        li.appendChild(a);
        list.appendChild(li);
      });
      list.hidden = false;
      input.setAttribute('aria-expanded', 'true');
    }
    var run = 0;
    input.addEventListener('focus', function () { formIndex(); });
    input.addEventListener('input', function () {
      var q = input.value, mine = ++run;
      formIndex().then(function (all) { if (mine === run) show(findForms(all, q), q); });
    });
    input.addEventListener('keydown', function (e) {
      var o = options();
      if (e.key === 'ArrowDown' && o.length) { e.preventDefault(); choose(at + 1); }
      else if (e.key === 'ArrowUp' && o.length) { e.preventDefault(); choose(at - 1); }
      else if (e.key === 'Enter') {
        var go = o[at >= 0 ? at : 0];
        if (go) { e.preventDefault(); window.location.href = go.href; }
      } else if (e.key === 'Escape' && input.value) { e.stopPropagation(); input.value = ''; show([], ''); }
    });
  });

  /* ---- Mobile menu ---------------------------------------------------------------------- */
  var menuBtn = $('[data-fs-menu-toggle]');
  var mobile = $('#fs-mobile');
  function setMenu(open) {
    if (!menuBtn || !mobile) return;
    mobile.classList.toggle('is-open', open);
    menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    menuBtn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    var use = $('use', menuBtn);
    if (use) use.setAttribute('href', open ? '#i-close' : '#i-menu');
    body.classList.toggle('fs-locked', open);
  }
  if (menuBtn && mobile) {
    menuBtn.addEventListener('click', function () { setMenu(!mobile.classList.contains('is-open')); });
    mobile.addEventListener('click', function (e) { if (e.target.closest('a')) setMenu(false); });
    window.addEventListener('resize', function () { if (window.innerWidth > 960) setMenu(false); });
  }

  /* ---- Cart ------------------------------------------------------------------------------- */
  function readCookie(name) {
    var parts = document.cookie.split(';');
    for (var i = 0; i < parts.length; i++) {
      var c = parts[i].replace(/^\s+/, '');
      if (c.indexOf(name + '=') === 0) return c.slice(name.length + 1);
    }
    return null;
  }
  function manager() { return (typeof cartManager !== 'undefined' && cartManager) ? cartManager : null; }
  function readCart() {
    var m = manager();
    if (m && Array.isArray(m.cart)) return m.cart;
    var raw = readCookie('formwiz_cart');
    try { if (!raw) raw = localStorage.getItem('formwiz_cart'); } catch (e) {}
    if (!raw) return [];
    try {
      if (raw.charAt(0) === '%') raw = decodeURIComponent(raw);
      var cart = JSON.parse(raw);
      return Array.isArray(cart) ? cart : [];
    } catch (e) { return []; }
  }
  function writeCart(cart) {
    document.cookie = 'formwiz_cart=' + encodeURIComponent(JSON.stringify(cart)) + ';path=/;max-age=2592000';
    try { localStorage.setItem('formwiz_cart', JSON.stringify(cart)); } catch (e) {}
  }

  var badge = $('#fs-cart-badge');
  function updateBadge() {
    if (!badge) return;
    var n = readCart().length;
    badge.textContent = n > 99 ? '99+' : String(n);
    badge.style.display = n > 0 ? 'inline-flex' : 'none';
    var openBtn = $('[data-fs-cart-open]');
    if (openBtn) openBtn.setAttribute('aria-label', n ? 'Open cart, ' + n + (n === 1 ? ' item' : ' items') : 'Open cart');
  }
  window.updateCartCountBadge = updateBadge;

  var prices = {};
  function price(priceId) {
    if (!priceId) return Promise.resolve(null);
    if (!prices[priceId]) {
      prices[priceId] = fetch('/stripe-price/' + encodeURIComponent(priceId))
        .then(function (r) { return r.ok ? r.json() : null; })
        .catch(function () { return null; });
    }
    return prices[priceId];
  }
  var money = function (cents) { return '$' + (cents / 100).toFixed(2); };
  var titleCase = function (s) { return String(s).split(/\s+/).map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase(); }).join(' '); };

  var drawer = $('#fs-cart');
  var overlay = $('.fs-drawer-overlay');
  var cartBody = $('#fs-cart-body');
  var cartFoot = $('#fs-cart-foot');
  var lastFocus = null;

  function renderCart() {
    if (!cartBody) return;
    var cart = readCart();
    if (!cart.length) {
      cartFoot.hidden = true;
      cartBody.innerHTML =
        '<div class="fs-drawer__empty"><svg aria-hidden="true"><use href="#i-cart"/></svg>' +
        '<h3>Your cart is empty</h3><p>Every form on FormStar is free to fill out and download.</p>' +
        '<a class="fs-btn" href="/Pages/forms.html">Browse forms</a></div>';
      return;
    }
    var groups = [];
    var byKey = {};
    cart.forEach(function (item, index) {
      var key = item && item.portfolioId ? String(item.portfolioId) : '_';
      if (!byKey[key]) { byKey[key] = { items: [] }; groups.push(byKey[key]); }
      byKey[key].items.push({ item: item, index: index });
    });
    var total = 0;
    var htmlOut = '';
    var jobs = [];
    groups.forEach(function (g, gi) {
      var named = g.items.filter(function (e) { return e.item && e.item.formData && e.item.formData.formName; })[0];
      var name = named ? named.item.formData.formName : (g.items[0].item.title || 'Forms');
      htmlOut += '<section class="fs-cart-group"><h3 class="fs-cart-group__name">' + esc(name) + '</h3>';
      g.items.forEach(function (e) {
        var it = e.item || {};
        var meta = [];
        if (it.countyName) meta.push(esc(it.countyName) + (/county/i.test(it.countyName) ? '' : ' County'));
        if (it.defendantName) meta.push('Other party: ' + esc(titleCase(it.defendantName)));
        htmlOut += '<div class="fs-cart-line"><div class="fs-cart-line__main"><div class="fs-cart-line__title">' + esc(it.title || 'Form') + '</div>' +
          (meta.length ? '<div class="fs-cart-line__meta">' + meta.join(' · ') + '</div>' : '') +
          '</div><div class="fs-cart-line__price" data-price-for="' + e.index + '">…</div>' +
          '<button class="fs-iconbtn" type="button" aria-label="Remove ' + esc(it.title || 'form') + '" data-remove="' + e.index + '"><svg aria-hidden="true"><use href="#i-trash"/></svg></button></div>';
        jobs.push(price(it.priceId).then(function (p) {
          var cell = cartBody.querySelector('[data-price-for="' + e.index + '"]');
          if (p && p.unit_amount != null) { total += p.unit_amount; if (cell) cell.textContent = p.unit_amount === 0 ? 'Free' : money(p.unit_amount); }
          else if (cell) cell.textContent = '';
        }));
      });
      htmlOut += '</section>';
    });
    cartBody.innerHTML = htmlOut;
    cartFoot.hidden = false;
    $('#fs-cart-total').textContent = '…';
    Promise.all(jobs).then(function () { $('#fs-cart-total').textContent = money(total); });
    $$('[data-remove]', cartBody).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var i = parseInt(btn.getAttribute('data-remove'), 10);
        var current = readCart();
        var it = current[i];
        var m = manager();
        var done = (m && it && it.cartItemId) ? Promise.resolve(m.removeFromCart(it.cartItemId)) : Promise.resolve().then(function () {
          current.splice(i, 1);
          writeCart(current);
        });
        done.then(function () { updateBadge(); renderCart(); });
      });
    });
  }

  function openCart() {
    if (!drawer) return;
    lastFocus = document.activeElement;
    renderCart();
    drawer.classList.add('is-open');
    overlay.classList.add('is-open');
    body.classList.add('fs-locked');
    $$('[data-fs-cart-open]').forEach(function (b) { b.setAttribute('aria-expanded', 'true'); });
    var closeBtn = $('.fs-drawer__head [data-fs-cart-close]');
    if (closeBtn) closeBtn.focus();
  }
  function closeCart() {
    if (!drawer || !drawer.classList.contains('is-open')) return;
    drawer.classList.remove('is-open');
    overlay.classList.remove('is-open');
    body.classList.remove('fs-locked');
    $$('[data-fs-cart-open]').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  window.FormStar = { openCart: openCart, closeCart: closeCart, updateCartBadge: updateBadge };

  $$('[data-fs-cart-open]').forEach(function (b) { b.addEventListener('click', function (e) { e.preventDefault(); openCart(); }); });
  $$('[data-fs-cart-close]').forEach(function (b) { b.addEventListener('click', closeCart); });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    closeCart();
    if (mobile && mobile.classList.contains('is-open')) { setMenu(false); if (menuBtn) menuBtn.focus(); }
  });
  if (drawer) drawer.addEventListener('keydown', function (e) {
    if (e.key !== 'Tab') return;
    var f = $$('a[href], button:not([disabled])', drawer).filter(function (el) { return el.offsetParent !== null; });
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  });

  updateBadge();
  setInterval(updateBadge, 3000);
  window.addEventListener('storage', updateBadge);
  document.addEventListener('DOMContentLoaded', updateBadge);
})();
