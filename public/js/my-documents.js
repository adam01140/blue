/* Your documents, from the finish screen of every interview (public/Forms/<folder>/).
 *
 * When a signed-in filer reaches "Your forms are ready", their finished forms are made the way
 * "Download my forms" makes them, and a copy of each is saved to their account: Firebase Storage
 * users/<uid>/documents/<id>.pdf and Firestore users/<uid>/documents/<id>, the list My Forms shows
 * under "Your documents" (forms.js renderMyDocuments). The finish screen says what happened:
 * saving, saved (with a link to Your documents), or that it couldn't, with Try again. A filer who
 * isn't signed in can sign in in a new tab (this page keeps no draft, so leaving it would lose the
 * answers) and press Save to My Forms.
 *
 * Why it's here (owner's request, November 25, 2026): the finish screen offered Download, Preview
 * and Start over, and nothing was kept. The interviews are free, so the only thing that wrote
 * Your documents was the old checkout (Pages/cart.js), and interview pages don't load Firebase at
 * all. Firebase is loaded here, and only once the finish screen shows: loaded with the page, it
 * would also wake the generator's old account autosave and restore (formAnswers), which the
 * navigation checks never run with.
 *
 * Which copies: one set per case. A case is the copy of the form in the address (?portfolioId=: every
 * start of a form is its own copy, interview.js "Which copy"; a "Your forms" entry opens its own), else
 * one this page keeps in localStorage until Start over begins a new one.
 * Finishing again replaces the case's copies (same ids) and drops any form the answers no longer
 * call for. Loaded by scripts/sync-layout.js on every interview; tested by tests/my-documents.test.js.
 */
(function () {
  'use strict';
  var thanks = document.getElementById('thankYouMessage');
  if (!thanks || typeof processAllPdfs !== 'function') return;

  var SDK = 'https://www.gstatic.com/firebasejs/9.23.0/';
  // Scripts beside this one, by this one's own address: right on every host, the Tailscale share's
  // /formstar/ prefix included.
  var HERE = (document.currentScript && document.currentScript.src) || '';
  function beside(name) { return HERE ? HERE.replace(/[^/]*(\?.*)?$/, name) : '/js/' + name; }
  var FOLDER = (location.pathname.match(/\/Forms\/([^/]+)\//) || [])[1] || 'form';
  var CASE_KEY = 'fs_case_' + FOLDER;
  var params = new URLSearchParams(location.search);

  /* ---- The note on the finish screen ------------------------------------------------- */
  var note = document.createElement('div');
  note.className = 'fs-docs-note';
  note.setAttribute('role', 'status');
  note.setAttribute('aria-live', 'polite');
  note.hidden = true;
  var anchor = document.getElementById('checklistDisplay') || document.getElementById('pdfDevTools');
  thanks.insertBefore(note, anchor || null);

  // Download my forms and Preview my forms: hidden while saving (the page makes one set of forms at a
  // time), then, once saved, in the note with Open My Forms (owner's request, November 29, 2026). Anywhere
  // else they stay where the page has them.
  var downloadBtn = document.getElementById('downloadPdfBtn');
  var previewBtn = document.getElementById('previewPdfsBtn');
  var homes = [downloadBtn, previewBtn].filter(Boolean).map(function (b) { return { b: b, parent: b.parentNode, next: b.nextSibling }; });
  // The finish screen's class while saving. Set only when it changes: this page watches that element's
  // class (check, below), and setting it, even to what it was, counts as a change, so an unguarded set
  // there called check again forever and hung the page.
  function saving(on) { if (thanks.classList.contains('fs-docs-saving') !== on) thanks.classList.toggle('fs-docs-saving', on); }
  function formButtonsHome() {
    homes.forEach(function (h) { if (h.b.parentNode !== h.parent) h.parent.insertBefore(h.b, h.next); });
  }
  function say(kind, text, action, rowClass) {
    note.hidden = false;
    note.className = 'fs-docs-note fs-docs-note--' + kind;
    saving(kind === 'busy');
    formButtonsHome();
    note.innerHTML = '';
    var p = document.createElement('p');
    p.className = 'fs-docs-note__text';
    p.textContent = text;
    note.appendChild(p);
    var row = document.createElement('div');
    row.className = 'fs-docs-note__actions' + (rowClass ? ' ' + rowClass : '');
    [].concat(action || []).forEach(function (a) { row.appendChild(a); });
    if (row.children.length) note.appendChild(row);
  }

  /* ---- How far saving has got --------------------------------------------------------- */
  // A bar under "Saving a copy…": each form made, then each one stored, with about how long is left. The
  // time left is the larger of two guesses: at the pace so far, and what saving this form took last time
  // in this browser (the first time, a guess from the number of forms). The pace alone guessed far too
  // little: the packet's main form, made last, takes the longest.
  var HISTORY = 'fs_docs_save_ms:' + FOLDER;
  function progress(total) {
    var wrap = document.createElement('div');
    wrap.className = 'fs-docs-progress' + (total ? '' : ' is-unknown');
    wrap.setAttribute('role', 'progressbar');
    wrap.setAttribute('aria-label', 'Saving to My Forms');
    wrap.setAttribute('aria-valuemin', '0');
    wrap.setAttribute('aria-valuemax', '100');
    var bar = document.createElement('div');
    bar.className = 'fs-docs-progress__bar';
    wrap.appendChild(bar);
    var eta = document.createElement('p');
    eta.className = 'fs-docs-progress__eta';
    note.appendChild(wrap);
    note.appendChild(eta);
    var last = 0;
    try { last = Number(localStorage.getItem(HISTORY)) || 0; } catch (e) {}
    var t0 = Date.now();
    var state = { done: 0, units: total ? total * 2 : 0, what: 'Making your forms' };
    function draw() {
      var elapsed = Date.now() - t0;
      var frac = state.units ? Math.min(1, state.done / state.units) : 0;
      if (state.units) { bar.style.width = Math.round(frac * 100) + '%'; wrap.setAttribute('aria-valuenow', String(Math.round(frac * 100))); }
      var left = state.done && state.units ? (elapsed / state.done) * (state.units - state.done) : 0;
      // Never less than what it took last time here, or, the first time, about 1.3 s a form (made on the
      // server, then stored) and 4 s for the packet's main form, made last and much the biggest:
      // measured on FW-001-GC, 12 forms, November 29, 2026.
      left = Math.max(left, (last || (total ? total * 1300 + 4000 : 0)) - elapsed);
      var s = Math.ceil(left / 1000);
      var when = !left && !state.units ? '' : s <= 3 ? 'Almost done' : s < 60 ? 'About ' + (s > 10 ? Math.ceil(s / 5) * 5 : s) + ' seconds left' : 'About ' + Math.ceil(s / 60) + ' minute' + (s > 60 ? 's' : '') + ' left';
      eta.textContent = state.what + (state.units ? ': ' + Math.min(state.done, state.units) + ' of ' + state.units + ' steps' : '') + (when ? '. ' + when + '.' : '…');
    }
    draw();
    var tick = setInterval(draw, 1000);
    return {
      step: function (what) { state.done++; if (what) state.what = what; if (state.units && state.done > state.units) state.units = state.done; draw(); },
      grow: function (n) { if (state.units) { state.units = Math.max(state.units, n); draw(); } },
      end: function (ok) {
        clearInterval(tick);
        if (ok) { try { localStorage.setItem(HISTORY, String(Date.now() - t0)); } catch (e) {} }
      }
    };
  }
  function link(text, href) {
    var a = document.createElement('a');
    a.className = 'fs-btn fs-btn--secondary fs-btn--sm';
    a.href = href;
    a.textContent = text;
    return a;
  }
  function button(text, onClick) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'fs-btn fs-btn--secondary fs-btn--sm';
    b.textContent = text;
    b.addEventListener('click', onClick);
    return b;
  }

  /* ---- Firebase, loaded on the finish screen only ------------------------------------- */
  function load(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = function () { reject(new Error('could not load ' + src.split('/').pop())); };
      document.head.appendChild(s);
    });
  }
  var firebaseReady = null;
  function startFirebase() {
    if (!firebaseReady) {
      firebaseReady = (async function () {
        if (typeof firebase === 'undefined') await load(SDK + 'firebase-app-compat.js');
        if (!firebase.auth) await load(SDK + 'firebase-auth-compat.js');
        if (!firebase.firestore) await load(SDK + 'firebase-firestore-compat.js');
        if (!firebase.storage) await load(SDK + 'firebase-storage-compat.js');
        if (!firebase.apps.length) await load('/js/firebase-init.js');
        return firebase;
      })();
      firebaseReady.catch(function () { firebaseReady = null; });
    }
    return firebaseReady;
  }
  function signedInUser(fb) {
    return new Promise(function (resolve) {
      var off = fb.auth().onAuthStateChanged(function (user) { off(); resolve(user); });
    });
  }

  /* ---- The forms, made the way "Download my forms" makes them, kept instead of downloaded -- */
  // processAllPdfs fills each form on the server and hands each file to a download link. While it
  // runs for this, each file is kept rather than downloaded.
  async function makeForms(onFile) {
    var files = [];
    var blobs = new Map();
    var create = URL.createObjectURL;
    var click = HTMLAnchorElement.prototype.click;
    URL.createObjectURL = function (obj) {
      var url = create.call(URL, obj);
      if (obj instanceof Blob) blobs.set(url, obj);
      return url;
    };
    HTMLAnchorElement.prototype.click = function () {
      if (this.hasAttribute('download') && blobs.has(this.href)) {
        files.push({ name: this.getAttribute('download') || 'form.pdf', blob: blobs.get(this.href) });
        if (onFile) { try { onFile(files.length); } catch (e) {} }
        return;
      }
      return click.apply(this, arguments);
    };
    try { await processAllPdfs(); } finally {
      URL.createObjectURL = create;
      HTMLAnchorElement.prototype.click = click;
    }
    return files;
  }

  /* ---- Which case, which form ------------------------------------------------------------ */
  function caseId() {
    // The copy of the form this is (interview.js, "Which copy"): read now, as Start over begins a new one.
    var p = new URLSearchParams(location.search).get('portfolioId');
    if (p) return p;
    var id = null;
    try { id = localStorage.getItem(CASE_KEY); } catch (e) {}
    if (!id) {
      id = FOLDER + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      try { localStorage.setItem(CASE_KEY, id); } catch (e) {}
    }
    return id;
  }
  // Start over begins a new case: its forms are saved beside the last one's, not over them.
  if (typeof window.restartForm === 'function') {
    var restart = window.restartForm;
    window.restartForm = function () {
      try { localStorage.removeItem(CASE_KEY); } catch (e) {}
      return restart.apply(this, arguments);
    };
  }
  var catalogEntry = null;
  async function formInfo() {
    if (catalogEntry) return catalogEntry;
    catalogEntry = { code: '', title: document.title.replace(/\s*\|.*$/, '') };
    try {
      var cat = await (await fetch('/data/catalog.json', { cache: 'no-cache' })).json();
      (cat.categories || []).some(function (c) {
        return (c.forms || []).some(function (f) {
          // Without the leading slash: the Tailscale share rewrites '/Forms/' in scripts to
          // '/formstar/Forms/', and the catalog's addresses aren't rewritten (audit, November 30, 2026).
          if ((f.url || '').indexOf('Forms/' + FOLDER + '/') === -1) return false;
          catalogEntry = { code: f.code || '', title: f.title || catalogEntry.title };
          return true;
        });
      });
    } catch (e) { /* the page's own title will do */ }
    return catalogEntry;
  }
  function countyName() {
    try {
      var c = (typeof courtLookups !== 'undefined' && courtLookups[0]) ? document.getElementById(courtLookups[0].county) : null;
      if (c && String(c.value || '').trim()) return String(c.value).trim();
    } catch (e) {}
    return params.get('county') || null;
  }
  function docId(base, fileName) {
    return (base + '__' + fileName.replace(/\.pdf$/i, '')).replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 140);
  }

  /* ---- Download my forms: one PDF, or one .zip ---------------------------------------- */
  // The page saved each form by clicking a download link in code, one after another (until November
  // 30, 2026). Chrome lets a click start one download and asks "Download multiple files?" for the rest:
  // a filer who missed it or picked Block got only the first form, and Chrome remembers Block. An iPhone
  // asks once per file. And if one form failed, the rest never came and nothing said so. Now one form
  // is saved as its PDF, several as one .zip named after the packet (js/fs-zip.js, as My Forms' Download
  // all does), and a failure says so. The forms the save to My Forms just made are used again, so
  // nothing is made twice. Test: tools/tests/finish-download.test.js.
  var madeForms = null;   // (save() has its own "made", the ids it stored)
  var downloading = null;
  function clearProblem() { var p = document.getElementById('fs-download-problem'); if (p) p.remove(); }
  function problem(text) {
    clearProblem();
    var p = document.createElement('p');
    p.id = 'fs-download-problem';
    p.className = 'fs-docs-problem';
    p.setAttribute('role', 'alert');
    p.textContent = text;
    if (downloadBtn && downloadBtn.parentNode) downloadBtn.parentNode.insertBefore(p, downloadBtn.nextSibling);
    else thanks.appendChild(p);
  }
  function downloadForms() {
    if (downloading) return downloading;
    var b = downloadBtn;
    if (b && !b.dataset.label) b.dataset.label = b.textContent;
    var show = function (t) { if (b) b.textContent = t; };
    clearProblem();
    downloading = (async function () {
      if (b) b.disabled = true;
      try {
        if (!window.FormStarFiles) await load(beside('fs-zip.js'));
        var files = madeForms;
        if (!files) {
          var total = 0;
          try { if (typeof getAllPdfsList === 'function') total = ((await getAllPdfsList()) || []).length; } catch (e) { total = 0; }
          show('Making your forms…');
          files = await makeForms(function (n) { show('Making your forms: ' + n + (total ? ' of ' + Math.max(total, n) : '') + '…'); });
        }
        if (!files.length) throw new Error('no forms were made');
        var info = await formInfo();
        await window.FormStarFiles.save(files, [info.code, info.title].filter(Boolean).join(' '));
      } catch (err) {
        console.error('Download my forms failed', err);
        problem('We couldn’t make your forms just now. Check your connection, then press Download my forms again.');
      } finally {
        show(b ? b.dataset.label : '');
        if (b) b.disabled = false;
        downloading = null;
      }
    })();
    return downloading;
  }
  // The page's button calls downloadAllPdfs() by name.
  window.downloadAllPdfs = downloadForms;

  /* ---- Save ---------------------------------------------------------------------------- */
  var running = null;
  async function save(force) {
    madeForms = null;
    var buttons = ['downloadPdfBtn', 'previewPdfsBtn', 'restartFormBtn', 'backFromThankYouBtn']
      .map(function (id) { return document.getElementById(id); }).filter(Boolean);
    // The interviews keep no draft, so leaving this page would lose the answers: sign-in opens in a
    // new tab (Firebase shares the sign-in with this one), then Save to My Forms runs this again.
    var signIn = function () {
      var go = link('Sign in', '/Pages/account.html');
      go.target = '_blank';
      go.rel = 'noopener';
      say('info', 'Want a copy kept in My Forms? Sign in (it opens in a new tab, so your answers stay here), then press Save to My Forms.',
        [go, button('Save to My Forms', function () { run(true); })]);
    };
    // site.js remembers whether this browser is signed in: no need to load Firebase to say "sign in".
    var hint = null;
    try { hint = localStorage.getItem('fs_auth'); } catch (e) {}
    if (hint === 'out' && !force) { signIn(); return; }
    // The page makes one set of forms at a time: Download waits until this set is saved.
    buttons.forEach(function (b) { b.disabled = true; });
    var bar = null;
    try {
      var fb = await startFirebase();
      var user = await signedInUser(fb);
      if (!user) { signIn(); return; }
      say('busy', 'Saving a copy of your forms to My Forms…');
      var total = 0;
      try { if (typeof getAllPdfsList === 'function') total = ((await getAllPdfsList()) || []).length; } catch (e) { total = 0; }
      bar = progress(total);
      var info = await formInfo();
      var files = await makeForms(function (n) { bar.grow(n * 2); bar.step(); });
      if (!files.length) throw new Error('no forms were made');
      madeForms = files;   // Download my forms uses these while this finish screen stays open
      bar.grow(files.length * 2);
      var db = fb.firestore();
      var storage = fb.storage();
      var base = caseId();
      var docs = db.collection('users').doc(user.uid).collection('documents');
      var when = fb.firestore.FieldValue.serverTimestamp();
      var made = new Set();
      for (var i = 0; i < files.length; i++) {
        var f = files[i];
        var id = docId(base, f.name);
        if (made.has(id)) id += '-' + i;
        made.add(id);
        var ref = storage.ref().child('users/' + user.uid + '/documents/' + id + '.pdf');
        await ref.put(f.blob, { contentType: 'application/pdf', customMetadata: { uploadedBy: user.uid } });
        await docs.doc(id).set({
          kind: 'finished',
          name: f.name.replace(/\.pdf$/i, ''),
          fileName: f.name,
          order: i,   // My Forms lists, previews and zips them in this order (main forms first)
          caseId: base,
          portfolioId: base,
          formId: FOLDER,
          originalFormId: FOLDER,
          packetCode: info.code,
          packetTitle: info.title,
          countyName: countyName(),
          defendantName: params.get('defendantName') || null,
          page: location.pathname,
          purchaseDate: when,
          finishedAt: when,
          downloadUrl: await ref.getDownloadURL()
        });
        bar.step('Saving them to My Forms');
      }
      // A form an earlier finish of this case made that these answers no longer call for.
      var earlier = await docs.where('caseId', '==', base).get();
      for (var j = 0; j < earlier.docs.length; j++) {
        var d = earlier.docs[j];
        if (made.has(d.id)) continue;
        await d.ref.delete();
        try { await storage.ref().child('users/' + user.uid + '/documents/' + d.id + '.pdf').delete(); } catch (e) { /* already gone */ }
      }
      bar.end(true);
      var open = link('Open My Forms', '/Pages/forms.html#portfolio-section');
      open.className = 'fs-docs-open';
      say('done', 'Saved to My Forms. Your finished forms are there, ready to download any time from any device.',
        [downloadBtn, previewBtn, open].filter(Boolean), 'fs-docs-note__actions--forms');
    } catch (err) {
      if (bar) bar.end(false);
      console.error('Saving to Your documents failed', err);
      say('error', 'We couldn’t save a copy to My Forms just now. Your forms are still ready: download them below.',
        button('Try again', function () { run(); }));
    } finally {
      buttons.forEach(function (b) { b.disabled = false; });
    }
  }

  // Each time the finish screen opens (Finish, or Back and Finish again with changed answers).
  function run(force) {
    if (!running) running = save(force).finally(function () { running = null; });
    return running;
  }
  var wasShown = false;
  function check() {
    var shown = thanks.style.display === 'block' || (thanks.style.display !== 'none' && thanks.offsetParent !== null);
    if (shown && !wasShown) run();
    if (!shown) { note.hidden = true; saving(false); formButtonsHome(); madeForms = null; clearProblem(); }
    wasShown = shown;
  }
  new MutationObserver(check).observe(thanks, { attributes: true, attributeFilter: ['style', 'class'] });
  check();
  window.FormStarDocuments = { save: run, makeForms: makeForms, download: downloadForms };
})();
