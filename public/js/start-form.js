/* Starting a form from a category page (Pages/*.html):
     1. Which county? (ZIP code -> county, checked against the counties the form is offered in)
     2. Who is the other party? (only for forms that ask, "defendant": "YES" in Firestore)
     3. Signed in: save it to "Your forms" (users/{uid}/forms) so it can be picked up later.
     4. Open the interview with the county, ZIP and other party in its address.
   Use:  <button onclick="FormStarStart.start('sc100')">  (needs firebase-init.js; CountyLookup
   scripts make the ZIP lookup better but are optional). */
(function () {
  'use strict';

  var db = (typeof firebase !== 'undefined' && firebase.apps.length) ? firebase.firestore() : null;
  var auth = (typeof firebase !== 'undefined' && firebase.apps.length) ? firebase.auth() : null;
  var formsCache = null;
  var zipMap = null;
  var state = {};

  var KNOWN = {
    sc100: { name: "SC-100 Plaintiff's Claim and Order to Go to Small Claims Court", url: '../Forms/SC-100/sc-100.html?formId=sc100' },
    sc120: { name: "SC-120 Defendant's Claim and Order to Go to Small Claims Court", url: '../Forms/SC-120/sc-120.html?formId=sc120' },
    sc500: { name: 'SC-500 COVID-19 Small Claims Dispute Resolution', url: '../Forms/SC-500/sc-500.html?formId=sc500' },
    'fee-waiver': { name: 'FW-001 Request to Waive Court Fees', url: '../Forms/Fee-Waiver/feewaiver.html?formId=fee-waiver' }
  };

  function loadForms() {
    if (formsCache) return Promise.resolve(formsCache);
    if (!db) return Promise.resolve([]);
    return db.collection('forms').get().then(function (snap) {
      formsCache = [];
      snap.forEach(function (doc) { var d = doc.data(); d.id = doc.id; formsCache.push(d); });
      return formsCache;
    }).catch(function () { return []; });
  }
  function formById(id) { return loadForms().then(function (all) { return all.filter(function (f) { return f.id === id; })[0] || null; }); }

  function countyForZip(zip) {
    if (typeof getCountyFromZip === 'function') {
      var c = getCountyFromZip(zip);
      if (c) return Promise.resolve(c);
    }
    var load = zipMap ? Promise.resolve(zipMap) : fetch('../JSON/county-zips.json').then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
    return load.then(function (map) {
      zipMap = map;
      for (var county in map) {
        // county-zips.json keys have no spaces ("SanDiego"); the forms' county lists do.
        if (map[county].indexOf(zip) !== -1) return county.replace(/([a-z])([A-Z])/g, '$1 $2');
      }
      return null;
    });
  }

  function formUrl(form, id) {
    var url = form && form.url ? String(form.url).trim() : (KNOWN[id] ? KNOWN[id].url : '');
    if (!url) url = id + '.html';
    if (!/^https?:\/\//i.test(url)) {
      url = url.replace(/^\/?(Pages\/)?Forms\//i, '').replace(/^\.\.\/Forms\//, '');
      if (url.indexOf('../') !== 0 && url.charAt(0) !== '/') url = '../Forms/' + url.replace(/^\/+/, '');
    }
    if (!/[?&]formId=/i.test(url)) url += (url.indexOf('?') === -1 ? '?' : '&') + 'formId=' + encodeURIComponent(id);
    return url;
  }

  /* ---- The two dialogs ------------------------------------------------------------------ */
  function el(html) { var d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; }
  var county = el(
    '<div class="modal" id="fs-county-modal" role="dialog" aria-modal="true" aria-labelledby="fs-county-title"><div class="modal-content">' +
    '<span class="close-modal" role="button" tabindex="0" aria-label="Close" data-close>&times;</span>' +
    '<h2 id="fs-county-title">Which county are you filing in?</h2>' +
    '<p id="fs-county-msg">Enter your ZIP code and we’ll find your county, so your forms go to the right court.</p>' +
    '<div id="fs-county-ask"><label class="fs-visually-hidden" for="fs-county-zip">ZIP code</label>' +
    '<input class="fs-input" id="fs-county-zip" type="text" inputmode="numeric" maxlength="5" autocomplete="postal-code" placeholder="ZIP code"></div>' +
    '<div class="fs-modal-error" id="fs-county-error" role="alert"></div>' +
    '<div class="fs-modal-actions" id="fs-county-actions"><button class="fs-btn fs-btn--secondary" type="button" data-close>Cancel</button>' +
    '<button class="fs-btn" type="button" id="fs-county-next">Continue</button></div>' +
    '<div class="fs-modal-actions" id="fs-county-confirm" hidden><button class="fs-btn fs-btn--secondary" type="button" id="fs-county-no">No, change it</button>' +
    '<button class="fs-btn" type="button" id="fs-county-yes">Yes, that’s right</button></div>' +
    '</div></div>');
  var party = el(
    '<div class="modal" id="fs-party-modal" role="dialog" aria-modal="true" aria-labelledby="fs-party-title"><div class="modal-content">' +
    '<span class="close-modal" role="button" tabindex="0" aria-label="Close" data-close>&times;</span>' +
    '<h2 id="fs-party-title">Who is the other party?</h2>' +
    '<p>Enter the full name of the person or business you’re filing against. You can add more details in the form.</p>' +
    '<label class="fs-visually-hidden" for="fs-party-name">Other party’s name</label>' +
    '<input class="fs-input" id="fs-party-name" type="text" autocomplete="off" placeholder="Full name">' +
    '<div class="fs-modal-error" id="fs-party-error" role="alert"></div>' +
    '<div class="fs-modal-actions"><button class="fs-btn fs-btn--secondary" type="button" data-close>Cancel</button>' +
    '<button class="fs-btn" type="button" id="fs-party-next">Continue</button></div>' +
    '</div></div>');
  document.body.appendChild(county);
  document.body.appendChild(party);

  var $ = function (id) { return document.getElementById(id); };
  var lastFocus = null;
  function show(modal, focusId) { lastFocus = lastFocus || document.activeElement; modal.style.display = 'block'; document.body.classList.add('fs-locked'); setTimeout(function () { var f = $(focusId); if (f) f.focus(); }, 30); }
  function hide(modal) { modal.style.display = 'none'; if (county.style.display !== 'block' && party.style.display !== 'block') { document.body.classList.remove('fs-locked'); if (lastFocus && lastFocus.focus) lastFocus.focus(); lastFocus = null; } }
  function error(id, msg) { var e = $(id); e.textContent = msg || ''; e.style.display = msg ? 'block' : 'none'; }
  function busy(btn, on) { btn.disabled = on; btn.setAttribute('aria-busy', on ? 'true' : 'false'); }

  [county, party].forEach(function (m) {
    m.addEventListener('click', function (e) { if (e.target === m || e.target.closest('[data-close]')) { state = {}; hide(m); } });
    m.addEventListener('keydown', function (e) { if (e.key === 'Escape') { state = {}; hide(m); } });
  });

  function askZip() {
    $('fs-county-title').textContent = 'Which county are you filing in?';
    $('fs-county-msg').textContent = 'Enter your ZIP code and we’ll find your county, so your forms go to the right court.';
    $('fs-county-ask').hidden = false;
    $('fs-county-actions').hidden = false;
    $('fs-county-confirm').hidden = true;
    error('fs-county-error', '');
  }
  $('fs-county-zip').addEventListener('input', function () { this.value = this.value.replace(/\D/g, '').slice(0, 5); });
  $('fs-county-zip').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('fs-county-next').click(); } });
  $('fs-party-name').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('fs-party-next').click(); } });

  $('fs-county-next').addEventListener('click', function () {
    var zip = $('fs-county-zip').value.trim();
    if (!/^\d{5}$/.test(zip)) return error('fs-county-error', 'Please enter a 5-digit ZIP code.');
    var btn = this;
    busy(btn, true);
    Promise.all([countyForZip(zip), formById(state.id)]).then(function (r) {
      busy(btn, false);
      var name = r[0];
      var form = r[1];
      if (!name) return error('fs-county-error', 'We couldn’t find that ZIP code in California. Please check it and try again.');
      if (form && Array.isArray(form.counties) && form.counties.indexOf(name) === -1) {
        return error('fs-county-error', 'This form isn’t available for ' + name + ' County yet. Try a different ZIP code.');
      }
      state.zip = zip;
      state.county = name;
      state.form = form;
      $('fs-county-title').textContent = 'Confirm your county';
      $('fs-county-msg').textContent = 'You’re filing in ' + name + ' County. Is that right?';
      $('fs-county-ask').hidden = true;
      $('fs-county-actions').hidden = true;
      $('fs-county-confirm').hidden = false;
      error('fs-county-error', '');
      $('fs-county-yes').focus();
    });
  });
  $('fs-county-no').addEventListener('click', function () { askZip(); $('fs-county-zip').focus(); });
  $('fs-county-yes').addEventListener('click', function () {
    hide(county);
    if (state.form && String(state.form.defendant || '').toUpperCase() === 'YES') {
      $('fs-party-name').value = '';
      error('fs-party-error', '');
      show(party, 'fs-party-name');
    } else {
      go();
    }
  });
  $('fs-party-next').addEventListener('click', function () {
    var name = $('fs-party-name').value.trim();
    if (!name) return error('fs-party-error', 'Please enter the other party’s name.');
    state.party = name;
    hide(party);
    go();
  });

  function go() {
    var s = state;
    var url = formUrl(s.form, s.id);
    var extra = '&county=' + encodeURIComponent(s.county) + (s.party ? '&defendantName=' + encodeURIComponent(s.party) : '') + (s.zip ? '&zipCode=' + encodeURIComponent(s.zip) : '');
    var user = auth && auth.currentUser;
    if (!user || !db) { window.location.href = url + extra; return; }
    var ref = db.collection('users').doc(user.uid).collection('forms').doc();
    var entry = {
      originalFormId: s.id,
      name: (s.form && s.form.name) || s.name,
      url: url,
      countyName: s.county,
      addedAt: firebase.firestore.FieldValue.serverTimestamp(),
      lastOpened: firebase.firestore.FieldValue.serverTimestamp(),
      zipCode: s.zip
    };
    if (s.party) entry.defendantName = s.party;
    ref.set(entry).then(function () {
      window.location.href = url + extra + '&portfolioId=' + encodeURIComponent(ref.id);
    }).catch(function () {
      window.location.href = url + extra;
    });
  }

  window.FormStarStart = {
    start: function (id, name) {
      state = { id: id, name: name || (KNOWN[id] && KNOWN[id].name) || id };
      $('fs-county-zip').value = '';
      askZip();
      show(county, 'fs-county-zip');
      loadForms();
    }
  };
})();
