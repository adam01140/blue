/* Your documents, from the finish screen of every interview (public/Forms/<folder>/).
 *
 * When a signed-in filer reaches "Your forms are ready", their finished forms are made the way
 * "Download my forms" makes them, and a copy of each is saved to their account: Firebase Storage
 * users/<uid>/documents/<id>.pdf and Firestore users/<uid>/documents/<id>, the list My Forms shows
 * under "Your documents" (forms.js renderMyDocuments). The finish screen says what happened:
 * saving, saved (with a link to Your documents), or that it couldn't, with Try again. A filer who
 * isn't signed in is offered "Sign in or create an account today" and Continue: the account page in this
 * tab, then My Forms, where the case shows at once and saves itself (forms.js fsPendingSave opens this
 * copy in a hidden frame, which saves it here; owner's request, December 1, 2026).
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

  /* ---- One finish screen, signed in or out ----------------------------------------------- */
  // Owner's request, December 1, 2026: "make this screen more unified ... cohesive", signed in or out.
  // Top to bottom, the same in every state: the heading; Preview my forms, then Download my forms (both
  // solid; greyed while a copy saves, since the page makes one set of forms at a time, never moved); one
  // My Forms card whose words and button follow where things stand (sign in, saving, saved, a problem);
  // the filing checklist; then Back and Start over, side by side.
  var downloadBtn = document.getElementById('downloadPdfBtn');
  var previewBtn = document.getElementById('previewPdfsBtn');
  var actions = document.getElementById('pdfDevTools');
  var checklist = document.getElementById('checklistDisplay');
  if (actions && previewBtn && downloadBtn) actions.insertBefore(previewBtn, downloadBtn);
  if (actions && checklist) thanks.insertBefore(actions, checklist);
  var note = document.createElement('div');
  note.className = 'fs-docs-note';
  note.setAttribute('role', 'status');
  note.setAttribute('aria-live', 'polite');
  note.hidden = true;
  thanks.insertBefore(note, checklist || (actions ? actions.nextSibling : null));
  var more = document.createElement('div');
  more.className = 'fs-finish-more';
  ['backFromThankYouBtn', 'restartFormBtn'].forEach(function (id) { var b = document.getElementById(id); if (b) more.appendChild(b); });
  if (more.children.length) thanks.appendChild(more);

  // The finish screen's class while saving. Set only when it changes: this page watches that element's
  // class (check, below), and setting it, even to what it was, counts as a change, so an unguarded set
  // there called check again forever and hung the page.
  function saving(on) { if (thanks.classList.contains('fs-docs-saving') !== on) thanks.classList.toggle('fs-docs-saving', on); }
  function say(kind, text, action, rowClass, sub) {
    note.hidden = false;
    note.className = 'fs-docs-note fs-docs-note--' + kind;
    saving(kind === 'busy');
    note.innerHTML = '';
    var p = document.createElement('p');
    p.className = 'fs-docs-note__text';
    p.textContent = text;
    // A quieter line under it.
    if (sub) { var small = document.createElement('span'); small.className = 'fs-docs-note__sub'; small.textContent = sub; p.appendChild(small); }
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
  // The account page, then My Forms' list (account.html takes ?next= a page of /Pages/).
  function accountHref() {
    var root = location.pathname.replace(/\/Forms\/.*$/, '/');
    return root + 'Pages/account.html?next=' + encodeURIComponent('forms.html#portfolio-section');
  }
  // In My Forms' hidden frame (js/interview.js SAVE_HERE): say how saving went.
  function tellParent(ok) {
    if (!(window.FormStarCopy && window.FormStarCopy.saveHere)) return;
    try { window.parent.postMessage({ type: 'fs-save', copy: caseId(), ok: ok }, location.origin); } catch (e) {}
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
  /* ---- Your filing checklist ------------------------------------------------------------------ */
  // Owner's request, December 1, 2026: "all interviews have a 'Your filing checklist' at the end to make it
  // easy for users to understand what's next in the process. also as part of their form packet, a 'Your
  // Filing Checklist.pdf' document should be included at the very end so that they always have access."
  // The steps: this interview's guide (data/checklists.json, built from data/guides/<card>.json by
  // scripts/build-catalog.js; plain words, official sources, scripts/check-guides.js), each step kept or
  // left out by the forms this packet has; an interview without one keeps the checklist its own form makes.
  // Shown on the finish screen, and made into "Your Filing Checklist.pdf", the packet's last document
  // (makeForms, below: Download, Preview and My Forms all get it).
  var ROOT = location.pathname.replace(/\/Forms\/.*$/, '/');
  var guideSteps = null;   // a promise: this interview's guide entry, or null
  var guideReady = false;  // the fetch has answered (drawChecklist holds the finish line back until it has)
  function guide() {
    if (!guideSteps) {
      guideSteps = fetch(ROOT + 'data/checklists.json', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : {}; })
        .then(function (all) { return all[FOLDER] || null; }, function () { return null; })
        .then(function (g) { guideReady = true; return g; });
    }
    return guideSteps;
  }
  // A document is a form's when its name starts with the form's number and the number ends there: "NC-130 Decree"
  // is NC-130's, "NC-130G Decree" and "FL-105(A) Attachment" are not NC-130's or FL-105's (December 13, 2026: a step
  // only for NC-130 showed in a guardian's NC-130G-only packet, because the number was matched as any start of the
  // name; name change scenarios, tools/tests/checklist-form-numbers.test.js).
  function namedFor(name, code) {
    name = String(name || ''); code = String(code || '');
    return !!code && name.indexOf(code) === 0 && !/^[A-Za-z0-9(]/.test(name.slice(code.length));
  }
  // The forms this packet has, by their numbers (a form named "FL-105/GC-120" under either), from the page's
  // own list of its documents; a page drawn for more space counts as MC-025.
  async function packetHas() {
    var list = await packetList();
    var g = await guide();
    var has = {};
    var codes = ((g && g.codes) || []).slice();
    list.forEach(function (e) { var m = String(e.displayName || '').match(/^([A-Z]{1,5}-[A-Z0-9]{2,6}(?:\([A-Z0-9-]+\))?)/); if (m) codes.push(m[1]); });
    codes.forEach(function (code) {
      var parts = String(code).split('/');
      var shown = list.some(function (e) { var n = String(e.displayName || ''); return parts.some(function (c) { return namedFor(n, c); }); });
      if (shown) { has[code] = true; parts.forEach(function (c) { has[c] = true; }); }
    });
    if (list.some(function (e) { return e.attachmentPage || e.tier === 3 && /,\s/.test(e.displayName || ''); })) has['MC-025'] = true;
    return has;
  }
  // A step may also speak of this person's own answers (December 2, 2026: the living trust's deed steps name the
  // county the property is in and its assessor's website). "{{name}}" in a step is the answer the page holds under
  // that name (a box's words, a dropdown's choice, a worked-out line), and a step with a blank one is left out.
  // "if": { "ticked": [names] } keeps a step only when one of those boxes is ticked or answered (a dropdown's choice
  // ticks a box named for that answer, such as has_beneficiary_accounts_yes). Both are checked by
  // scripts/check-guides.js; a step with neither reads exactly as before.
  function answerOf(name) {
    var el = document.getElementById(name);
    if (!el) return '';
    // An answer on a question that later answers hid counts for nothing, as in the filled forms: FW-001's checklist
    // still told a person to attach an earlier fee waiver request after they switched "Have you asked before?" back
    // to No, because the hidden follow-up kept its value on the page (fee waiver scenarios, December 12, 2026;
    // tests/checklist-hidden-answers.test.js).
    var holder = el.closest ? el.closest('.question-container') : null;
    if (holder && holder.classList.contains('hidden')) return '';
    if (el.type === 'checkbox' || el.type === 'radio') return el.checked ? 'Yes' : '';
    return String(el.value || '').trim();
  }
  // "answer": { "<question name>": ["<answer>", ...] } - that question's answer is one of these; "answerNot": none of
  // these (December 10, 2026: ADOPT-203's checklist was the same for every family, because its steps could only follow
  // which forms the packet has; now they follow the other parent's answer, the investigator chosen and the county).
  // An answer ending in "*" matches any answer that starts with the words before it.
  function answerMatches(want, v) {
    return [].concat(want).some(function (w) { w = String(w); return w.slice(-1) === '*' ? v.indexOf(w.slice(0, -1)) === 0 : v === w; });
  }
  function answersHold(cond) {
    if (cond.answer && !Object.keys(cond.answer).every(function (n) { return answerMatches(cond.answer[n], answerOf(n)); })) return false;
    if (cond.answerNot && Object.keys(cond.answerNot).some(function (n) { var v = answerOf(n); return !!v && answerMatches(cond.answerNot[n], v); })) return false;
    // "answerAny": at least one of these questions has one of its answers (a relative adoption asks about the mother
    // and the father separately: either one who has died, say).
    if (cond.answerAny && !Object.keys(cond.answerAny).some(function (n) { var v = answerOf(n); return !!v && answerMatches(cond.answerAny[n], v); })) return false;
    return true;
  }
  // A date answer reads as a date in words in a step: "December 14, 2026", not the date box's "2026-12-14"
  // (January 1, 2027: FL-115's new mailing step and the divorce judgment's end date printed year first;
  // tests/checklist-step-dates.test.js).
  function stepDate(v) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (!m) return v;
    var months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    var month = months[Number(m[2]) - 1];
    var day = Number(m[3]);
    return month && day >= 1 && day <= 31 ? month + ' ' + day + ', ' + m[1] : v;
  }
  function stepText(text) {
    var blank = false;
    var out = String(text).replace(/\{\{([A-Za-z0-9_]+)\}\}/g, function (m, name) { var v = answerOf(name); if (!v) blank = true; return stepDate(v); });
    return blank ? '' : out;
  }
  // The steps for this packet: a step with "if": { anyForms } only when the packet has one of those forms.
  async function checklistSteps() {
    var g = await guide();
    if (!g) {   // the interview's own (its form's checklist), as the page drew it
      return Array.prototype.map.call(document.querySelectorAll('#checklistItems label'), function (l) { return l.textContent; }).filter(Boolean);
    }
    var has = await packetHas();
    var steps = g.steps.filter(function (st) { return stepHolds(st.if, has); }).map(function (st) { return stepText(st.text); }).filter(Boolean);
    return withDatedStep(steps);
  }
  // Whether a checklist step's "if" (or a finish line's, below) holds for this person: "ticked", "answer",
  // "answerNot", "answerAny" and "anyForms" (has: packetHas()).
  function stepHolds(cond, has) {
    if (!cond) return true;
    if (cond.ticked && !cond.ticked.some(function (n) { return !!answerOf(n); })) return false;
    if (!answersHold(cond)) return false;
    if (!cond.anyForms) return true;
    return cond.anyForms.some(function (c) { return has[c] || String(c).split('/').some(function (x) { return has[x]; }); });
  }

  /* ---- The line under "Your forms are ready", by the answers --------------------------------------------- */
  // scripts/sync-layout.js writes the interview's own line into the page (data/checklists.json "finish"). A guide may
  // give another for some answers ("destinationWhen", December 15, 2026: MC-031's witness was told "print, sign and
  // file them with the court" while her checklist said "You don't file it yourself"). The first whose "if" holds is
  // shown, read as a checklist step's "if" is; with none, the page's own line. Drawn each time the finish screen opens,
  // so Back, a changed answer and Finish again redraw it. tools/tests/content-lint.test.js holds each saved scenario's
  // line to that person's own checklist.
  var finishSpan = null;
  for (var fc = 0; fc < thanks.children.length && !finishSpan; fc++) { if (thanks.children[fc].tagName === 'SPAN') finishSpan = thanks.children[fc]; }
  var finishOwn = finishSpan ? { line: finishSpan.textContent, kind: finishSpan.getAttribute('data-fs-finish') || '' } : null;
  async function drawFinishLine() {
    if (!finishSpan || !finishOwn) return;
    var g = await guide();
    var when = (g && g.finish && Array.isArray(g.finish.when)) ? g.finish.when : [];
    var pick = null;
    if (when.length) {
      var needsForms = when.some(function (v) { return v && v.if && v.if.anyForms; });
      var has = needsForms ? await packetHas() : {};
      for (var i = 0; i < when.length && !pick; i++) { if (when[i] && when[i].line && when[i].if && stepHolds(when[i].if, has)) pick = when[i]; }
    }
    var line = pick ? pick.line : finishOwn.line;
    var kind = pick ? (pick.kind || '') : finishOwn.kind;
    if (finishSpan.textContent !== line) finishSpan.textContent = line;
    if (finishSpan.getAttribute('data-fs-finish') !== kind) finishSpan.setAttribute('data-fs-finish', kind);
  }
  // Papers dated today (owner's decision, December 14, 2026): a signature date the page fills is today's date, since
  // most people sign when they finish; a paper signed later (before a notary or a judge, or by someone else) prints it
  // blank (generate.js fwSignedLaterEntry). Sixteen guides said so in their signing step and 68 did not, so a person who
  // signed days later had nothing telling them to fix the date. Whenever a paper made holds today's date in a box and
  // no step says so, the step goes in right after the first step about signing. tests/checklist-dated-today.test.js.
  // Worded for whoever signs: on a proof of service the server signs, not the person filling in the interview (family
  // proof of service, December 14, 2026). Guides that already say it their own way keep theirs.
  var DATED_TODAY = 'The papers are dated today. Whoever signs one on a later day crosses out the date and writes the day they sign.';
  // Read from the papers made, not the page: the page works out a date for every form it might make (the contract
  // answer's Case Questionnaire and verification) and prints only the ones in the packet. Set by makeForms.
  var papersDatedToday = false;
  function todayOnPage() {
    var t = document.getElementById('current_date');
    return t ? String(t.value || '').trim() : '';
  }
  // Today's date as papers print it: the page's own current_date, and the usual shapes a paper's date box is filled in
  // (PLD-050's date is filled on the PDF, never in a page box, so the papers alone are read; general denial,
  // December 14, 2026).
  function todaysShapes() {
    var d = new Date();
    var mm = ('0' + (d.getMonth() + 1)).slice(-2), dd = ('0' + d.getDate()).slice(-2), yyyy = String(d.getFullYear());
    var months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    var out = [mm + '-' + dd + '-' + yyyy, mm + '/' + dd + '/' + yyyy, yyyy + '-' + mm + '-' + dd, months[d.getMonth()] + ' ' + d.getDate() + ', ' + yyyy,
      (d.getMonth() + 1) + '/' + d.getDate() + '/' + yyyy];
    var page = todayOnPage();
    if (page) out.push(page);
    return out;
  }
  async function anyPaperDatedToday(files) {
    var shapes = todaysShapes();
    if (!window.PDFLib) await load(ROOT + 'vendor/pdf-lib/pdf-lib.min.js');
    for (var i = 0; i < files.length; i++) {
      if (!/\.pdf$/i.test(files[i].name || '')) continue;
      var doc;
      try { doc = await window.PDFLib.PDFDocument.load(await files[i].blob.arrayBuffer(), { ignoreEncryption: true }); } catch (e) { continue; }
      var fields = doc.getForm().getFields();
      for (var j = 0; j < fields.length; j++) {
        var v = '';
        try { v = typeof fields[j].getText === 'function' ? String(fields[j].getText() || '').trim() : ''; } catch (e) { v = ''; }
        if (v && shapes.indexOf(v) !== -1) return true;
      }
    }
    return false;
  }
  function predatesSignatures() { return papersDatedToday; }
  function withDatedStep(steps) {
    if (!steps.length || !predatesSignatures() || steps.some(function (s) { return /dated today/i.test(s); })) return steps;
    var at = -1;
    for (var i = 0; i < steps.length; i++) { if (/\bsign/i.test(steps[i])) { at = i; break; } }
    var out = steps.slice();
    if (at >= 0) out.splice(at + 1, 0, DATED_TODAY); else out.push(DATED_TODAY);
    return out;
  }
  async function drawChecklist() {
    var box = document.getElementById('checklistDisplay');
    var items = document.getElementById('checklistItems');
    if (!box || !items) return;
    // The line under "Your forms are ready" may follow the answers (drawFinishLine): held back, unseen, until the guide
    // has come, so nobody reads the interview's own line and sees it change (MC-031's witness saw "file them with the
    // court" for about a second at a tablet width, December 15, 2026). Shown anyway after 4 s.
    var hold = !!finishSpan && !guideReady;
    var shown = function () { if (hold && finishSpan) finishSpan.style.visibility = ''; hold = false; };
    if (hold) { finishSpan.style.visibility = 'hidden'; setTimeout(shown, 4000); }
    var g;
    try {
      g = await guide();
      if (g) { try { await drawFinishLine(); } catch (e) { /* the page's own line stays */ } }
    } finally { shown(); }
    if (!g) return;   // the interview's own stays
    var steps = await checklistSteps();
    items.innerHTML = '';
    steps.forEach(function (text, i) {
      var row = document.createElement('div');
      row.className = 'checklist-item';
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.id = 'checklistItem' + i;
      var label = document.createElement('label');
      label.htmlFor = cb.id;
      label.textContent = text;
      row.appendChild(cb);
      row.appendChild(label);
      items.appendChild(row);
    });
    var h = box.querySelector('h3');
    if (h) h.textContent = 'Your filing checklist';
    // Not shown on the finish screen (owner's request, December 1, 2026: "theres no need to display this ...
    // since we already include it as a pdf"): the steps live in Your Filing Checklist.pdf, the packet's last
    // document. They stay in the page, unseen, as the PDF's source.
    box.style.display = 'none';
  }
  // "Your Filing Checklist.pdf": the steps, a box to tick by each, on letter pages (pdf-lib, served by
  // server.js at /vendor/pdf-lib).
  var CHECKLIST_NAME = 'Your Filing Checklist.pdf';
  async function checklistPdf() {
    var steps = await checklistSteps();
    if (!steps.length) return null;
    if (!window.PDFLib) await load(ROOT + 'vendor/pdf-lib/pdf-lib.min.js');
    var L = window.PDFLib;
    var info = await formInfo();
    var named = [];
    try { if (typeof getAllPdfsList === 'function') named = (await getAllPdfsList()) || []; } catch (e) { named = []; }
    var code = packetCodeOf(info, named);
    var doc = await L.PDFDocument.create();
    doc.setTitle('Your Filing Checklist' + (code ? ': ' + code : ''));
    doc.setProducer('FormStar');
    var font = await doc.embedFont(L.StandardFonts.Helvetica);
    var bold = await doc.embedFont(L.StandardFonts.HelveticaBold);
    var W = 612, H = 792, M = 60, size = 11.5, lead = 16, box = 11, gap = 10;
    var navy = L.rgb(0.06, 0.15, 0.32), gray = L.rgb(0.36, 0.42, 0.5), line = L.rgb(0.8, 0.84, 0.89);
    // Helvetica draws plain Latin text: anything else becomes its closest plain letter.
    var safe = function (t) { return String(t).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...').replace(/[^\x20-\x7E\xA0-\xFF]/g, ''); };
    var wrap = function (text, f, sz, width) {
      var out = [], cur = '';
      // A word wider than the line (a county assessor's web address, December 2, 2026) is broken after a slash or
      // where it must be, so it never runs off the page.
      var words = [];   // [piece, joined to the piece before it with no space]
      safe(text).split(/\s+/).forEach(function (w) {
        var rest = false;
        while (w && f.widthOfTextAtSize(w, sz) > width) {
          var n = w.length;
          while (n > 1 && f.widthOfTextAtSize(w.slice(0, n), sz) > width) n--;
          var cut = w.lastIndexOf('/', n - 1);
          if (cut < n / 2) cut = n; else cut += 1;
          words.push([w.slice(0, cut), rest]);
          w = w.slice(cut);
          rest = true;
        }
        if (w) words.push([w, rest]);
      });
      words.forEach(function (piece) {
        var w = piece[0];
        var tryLine = cur ? cur + (piece[1] ? '' : ' ') + w : w;
        if (f.widthOfTextAtSize(tryLine, sz) <= width || !cur) cur = tryLine; else { out.push(cur); cur = w; }
      });
      if (cur) out.push(cur);
      return out;
    };
    // The footer: not legal advice, and who to ask for help. The help is this interview's own ("referral" in
    // data/checklists.json, from its guide and data/destinations.json): a court's self-help center only for a court
    // case (it said so on every checklist, the living trust's and the USCIS forms' too: independent review,
    // December 1, 2026). Wrapped beside the page number, at the foot of every page; the steps stop above it.
    var g0 = await guide();
    var help = (g0 && g0.referral && g0.referral.text) || '';
    var foot = wrap('FormStar - general information about the process, not legal advice.', font, 8.5, W - 2 * M - 62).concat(help ? wrap(help, font, 8.5, W - 2 * M - 62) : []);
    var FOOT_Y = 30, FOOT_LEAD = 10.5;
    var footTop = FOOT_Y + (foot.length - 1) * FOOT_LEAD + 8.5;
    var page = null, y = 0;
    var newPage = function () { page = doc.addPage([W, H]); y = H - M; };
    newPage();
    page.drawText('Your Filing Checklist', { x: M, y: y - 22, size: 22, font: bold, color: navy });
    y -= 42;
    wrap([code, info.title].filter(Boolean).join(' - '), font, 12, W - 2 * M).forEach(function (l) { page.drawText(l, { x: M, y: y, size: 12, font: font, color: gray }); y -= 16; });
    page.drawText(safe('Made ' + new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) + ' by FormStar. What to do next with your forms, step by step.'), { x: M, y: y - 2, size: 10, font: font, color: gray });
    y -= 24;
    page.drawLine({ start: { x: M, y: y }, end: { x: W - M, y: y }, thickness: 1, color: line });
    y -= 24;
    steps.forEach(function (text, i) {
      var lines = wrap(text, font, size, W - 2 * M - box - 10 - 26);
      var need = lines.length * lead + gap;
      if (y - need < footTop + 14) newPage();   // the footer's top line sits at footTop
      // The number right-aligned in its own column (10 and on, two digits, met the box: checked Dec 1, 2026).
      var num = String(i + 1) + '.';
      page.drawText(num, { x: M + 20 - bold.widthOfTextAtSize(num, size), y: y - size + 2, size: size, font: bold, color: navy });
      page.drawRectangle({ x: M + 26, y: y - size + 1, width: box, height: box, borderColor: navy, borderWidth: 1 });
      lines.forEach(function (l, k) { page.drawText(l, { x: M + 26 + box + 10, y: y - size + 2 - k * lead, size: size, font: font, color: navy }); });
      y -= need + 4;
    });
    var pages = doc.getPages();
    pages.forEach(function (pg, i) {
      foot.forEach(function (l, k) { pg.drawText(l, { x: M, y: FOOT_Y + (foot.length - 1 - k) * FOOT_LEAD, size: 8.5, font: font, color: gray }); });
      var num = 'Page ' + (i + 1) + ' of ' + pages.length;
      pg.drawText(num, { x: W - M - font.widthOfTextAtSize(num, 8.5), y: FOOT_Y, size: 8.5, font: font, color: gray });
    });
    return new Blob([await doc.save()], { type: 'application/pdf' });
  }

  /* ---- Blank forms to serve ---------------------------------------------------------------------- */
  // Forms and information sheets the papers must be served or handed over with, blank (data/packet-extras.json;
  // owner's request, December 1, 2026): the packet's download, My Forms and the document list get each, after
  // the forms FormStar fills and before Your Filing Checklist.pdf. One with "if" only when its condition holds
  // (anyForms: the packet has one of those forms; ticked: one of those answers is given).
  var extrasList = null;
  function extras() {
    if (!extrasList) {
      extrasList = fetch(ROOT + 'data/packet-extras.json', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : {}; })
        .then(async function (all) {
          // Each kind's file-name words come from the file's own list ("_kinds"), the one every reader uses.
          if (all && all._kinds) Object.keys(all._kinds).forEach(function (k) { if (all._kinds[k] && all._kinds[k].file) EXTRA_SUFFIX[k] = all._kinds[k].file; });
          var mine = all[FOLDER] || [];
          if (!mine.some(function (x) { return x.if; })) return mine;
          var has = await packetHas();
          // "if": { "anyForms": [...] } - the packet has one of those forms; { "ticked": [...] } - one of those answers
          // is given (December 8, 2026: NC-121 only when a child's name is changed). Both, when both are there.
          return mine.filter(function (x) {
            if (!x.if) return true;
            if (x.if.ticked && !x.if.ticked.some(function (n) { return !!answerOf(n); })) return false;
            if (x.if.anyForms && !x.if.anyForms.some(function (c) { return has[c]; })) return false;
            if (!answersHold(x.if)) return false;
            return !!(x.if.ticked || x.if.anyForms || x.if.answer || x.if.answerNot || x.if.answerAny);
          });
        }, function () { return []; });
    }
    return extrasList;
  }
  // The words a blank's file name ends with, by kind: data/packet-extras.json "_kinds" (read in extras(), above). Only
  // filled in from there, so a kind added to the list is named right without a copy here (December 31, 2026: a new kind
  // was written into five copies of this table; one was missed). A kind the file doesn't name ends in "blank".
  var EXTRA_SUFFIX = {};
  function extraName(x) { return x.code + ' ' + x.title.replace(/[\\/:*?"<>|]+/g, '') + ' - ' + (EXTRA_SUFFIX[x.kind] || 'blank') + '.pdf'; }
  function extraOf(name) {
    return extrasList ? extrasList.then(function (l) { return l.filter(function (x) { return extraName(x) === name; })[0] || null; }) : Promise.resolve(null);
  }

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
    // No form made (the fill server down): nothing else either, so the blank forms and the checklist are never
    // handed over alone as if they were the packet (tools/tests/finish-download.test.js).
    if (!files.length) return files;
    // Blank forms to serve (above), as the court's own files.
    try {
      var xs = await extras();
      for (var xi = 0; xi < xs.length; xi++) {
        var r = await fetch(ROOT + xs[xi].file.replace(/^\//, ''));
        if (!r.ok) throw new Error(xs[xi].file + ': ' + r.status);
        files.push({ name: extraName(xs[xi]), blob: await r.blob() });
        if (onFile) { try { onFile(files.length); } catch (e) {} }
      }
    } catch (err) { console.error('A blank form to serve couldn’t be added', err); }
    // Whether a paper made carries today's date (the dated-today step, above), then the checklist drawn again with it.
    try { papersDatedToday = await anyPaperDatedToday(files); } catch (e) { papersDatedToday = false; }
    try { await drawChecklist(); } catch (e) { /* the screen's copy is hidden; the PDF below is the one handed over */ }
    // The packet's last document: what to do next (Your filing checklist, above).
    try {
      var list = await checklistPdf();
      if (list) { files.push({ name: CHECKLIST_NAME, blob: list }); if (onFile) { try { onFile(files.length); } catch (e) {} } }
    } catch (err) { console.error('Your Filing Checklist.pdf couldn’t be made', err); }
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
  // The forms, made once for Preview, Download and saving alike (the page makes one set at a time).
  var making = null;
  function formsMade(onFile) {
    if (madeForms) return Promise.resolve(madeForms);
    if (!making) {
      making = makeForms(onFile).then(function (files) { madeForms = files.length ? files : null; making = null; return files; },
        function (err) { making = null; throw err; });
    }
    return making;
  }
  // Where each made file sits in the packet: the page's own list of its documents (getAllPdfsList: main
  // forms first, then attachments and added forms, then other files), matched by name (a page drawn for
  // more space is made as "MC-025 Attachment, <its name>").
  // A made file is named by generate.js downloadNameFor, which turns / : * ? " < > | into "-"; the list keeps the page's own
  // name ("CH-120, Item 6c(2) (Orders or Laws: Yes)"). Compare them the same way, or that row gets no picture and no
  // page count, and My Forms can't group it (December 2, 2026).
  function bare(name) { return String(name || '').replace(/\.pdf$/i, '').replace(/^MC-025 Attachment,\s*/i, '').replace(/[\/:*?"<>|]+/g, '-').replace(/ +/g, ' ').trim().toLowerCase(); }
  function groupOfTier(t) { return t === 1 ? 'main' : t === 4 ? 'other' : 'added'; }
  // The packet's form number, for the Preview heading, Your Filing Checklist and My Forms: the card's (catalog.json
  // "code") when any of the packet's main forms is that form; otherwise the main form that starts the case (a
  // request, petition, application, complaint or claim), and only then the first main form. One card can stand for
  // packets that don't all file its form: the adoption card is ADOPT-203, the stepparent request, and a relative
  // adoption files ADOPT-200 (December 2, 2026). Until December 10, 2026 only the first main form was compared, and
  // the adoption packet's first is the Adoption Agreement, so a stepparent's preview and checklist were headed
  // "ADOPT-210" (outside review of ADOPT-203); tests/my-documents.test.js "main forms first".
  function packetCodeOf(info, list) {
    var mains = (list || []).filter(function (x) { return x && x.tier === 1 && x.displayName; });
    if (!mains.length) return info.code;
    var label = function (x) { return String(x.displayName).replace(/\.pdf$/i, ''); };
    var codes = String(info.code || '').split('/').filter(Boolean);
    if (mains.some(function (x) { var l = label(x); return codes.some(function (c) { return l === c || l.indexOf(c + ' ') === 0; }); })) return info.code;
    var starts = mains.filter(function (x) { return /\b(Request|Petition|Application|Complaint|Claim)\b/i.test(label(x)); })[0];
    return label(starts || mains[0]).split(' ')[0];
  }
  async function packetList() {
    if (typeof fwTakeBackBeforePosting === 'function') { try { fwTakeBackBeforePosting(); } catch (e) {} }
    var list;
    try { list = (typeof getAllPdfsList === 'function' ? await getAllPdfsList() : []) || []; } catch (e) { return []; }
    try { return leadFirst(list, packetCodeOf(await formInfo(), list)); } catch (e) { return list; }
  }
  // The form the packet is known by leads its main forms (Preview my forms, My Forms): the request people file, not
  // the Adoption Agreement signed at the hearing that the adoption flowchart happens to start with (outside review
  // of ADOPT-203, December 10, 2026: "Lead with the Request: it's the form people file").
  function leadFirst(list, code) {
    var isMain = function (x) { return x && x.tier === 1 && x.displayName; };
    var first = -1, lead = -1;
    list.forEach(function (x, i) {
      if (!isMain(x)) return;
      if (first < 0) first = i;
      var l = String(x.displayName).replace(/\.pdf$/i, '');
      if (lead < 0 && code && (l === code || l.indexOf(code + ' ') === 0)) lead = i;
    });
    if (lead <= first) return list;
    var out = list.slice();
    out.splice(first, 0, out.splice(lead, 1)[0]);
    return out;
  }
  function placeOf(list, name) {
    var key = bare(name);
    for (var i = 0; i < list.length; i++) {
      if (bare(list[i].displayName) === key) return { label: list[i].displayName.replace(/\.pdf$/i, ''), group: groupOfTier(list[i].tier), goesWith: list[i].parent || '', order: i };
    }
    return null;
  }
  // Preview my forms (the page's button calls showPreviewPdfsModal() by name): the packet's documents in
  // the site's one list (js/fs-preview.js), the same as My Forms' Preview all, made as they're needed.
  window.showPreviewPdfsModal = async function () {
    var b = previewBtn;
    try {
      if (!window.FormStarPreview) await load(beside('fs-preview.js'));
      var list = await packetList();
      var info = await formInfo();
      var made = formsMade();
      made.catch(function () {});
      var bytes = function (match) {
        return made.then(function (fs) {
          var f = fs.filter(function (x) { return bare(x.name) === match; })[0];
          if (!f) throw new Error('not made: ' + match);
          return f.blob.arrayBuffer();
        }).then(function (ab) { return new Uint8Array(ab); });
      };
      var files = list.map(function (entry, i) {
        var key = bare(entry.displayName);
        return { name: entry.displayName, label: entry.displayName.replace(/\.pdf$/i, ''), group: groupOfTier(entry.tier), goesWith: entry.parent || '', order: i,
          load: function () { return bytes(key); } };
      });
      // Blank forms to serve, in their own group.
      if (files.length) (await extras()).forEach(function (x, k) {
        var nm = extraName(x);
        files.push({ name: nm, label: x.code + ' ' + x.title, group: 'serve', note: x.note, order: 50000 + k, load: function () { return bytes(bare(nm)); } });
      });
      // The packet's last document, Your Filing Checklist.pdf (made with the forms), when there is a checklist.
      if (files.length && (await checklistSteps()).length) {
        files.push({ name: CHECKLIST_NAME, label: 'Your Filing Checklist', group: 'other', order: 100000, load: function () { return bytes(bare(CHECKLIST_NAME)); } });
      }
      if (!files.length) {   // the page has no list of its own: the files themselves, once made
        files = (await made).map(function (f) { var key = bare(f.name); return { name: f.name, load: function () { return bytes(key); } }; });
      }
      window.FormStarPreview.open({ code: packetCodeOf(info, list), title: info.title, files: files, view: 'list', from: b, loading: 'Making your forms…' });
    } catch (err) {
      console.error('Preview my forms failed', err);
      problem('We couldn’t show your forms just now. Check your connection, then press Preview my forms again.');
    }
  };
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
          files = await formsMade(function (n) { show('Making your forms: ' + n + (total ? ' of ' + Math.max(total, n) : '') + '…'); });
        }
        if (!files.length) throw new Error('no forms were made');
        var info = await formInfo();
        var named = [];
        try { if (typeof getAllPdfsList === 'function') named = (await getAllPdfsList()) || []; } catch (e) { named = []; }
        await window.FormStarFiles.save(files, [packetCodeOf(info, named), info.title].filter(Boolean).join(' '));
      } catch (err) {
        console.error('Download my forms failed', err);
        // Our fill engine down (December 31, 2026: suspended for hours on Render) is not the person's connection.
        var down = false;
        try { down = (await (await fetch('/api/fill-engine', { cache: 'no-store' })).json()).up === false; } catch (e) { down = false; }
        problem(down ? 'Our form filler is down right now, so your forms couldn’t be made. Your answers are still on this page: keep it open and press Download my forms again in a few minutes.'
          : 'We couldn’t make your forms just now. Check your connection, then press Download my forms again.');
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
    // Signed out: Continue opens the account page in this tab, then My Forms once signed in or signed up
    // (account.html ?next=), where this case shows at once and saves itself (forms.js fsPendingSave, from
    // the answers this tab keeps, js/interview.js). Nothing to come back here for.
    var signIn = function () {
      var go = link('Continue', accountHref());
      go.className = 'fs-btn fs-btn--sm fs-docs-continue';
      go.addEventListener('click', function () {
        if (window.FormStarCopy && window.FormStarCopy.comeBack) window.FormStarCopy.comeBack();
        var m = location.pathname.match(/\/Forms\/([^/]+)\/([A-Za-z0-9_-]+\.html)$/);
        var title = '';
        try { title = (document.getElementById('fs-interview-title') || {}).textContent || ''; } catch (e) {}
        try { sessionStorage.setItem('fs_pending_save', JSON.stringify({ folder: FOLDER, copy: caseId(), page: m ? m[2] : 'section.html', title: title.trim(), at: Date.now() })); } catch (e) {}
      });
      say('info', 'Sign in or create an account today', go);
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
      if (!user) { signIn(); tellParent(false); return; }
      say('busy', 'Saving a copy of your forms to My Forms…');
      var total = 0;
      try { if (typeof getAllPdfsList === 'function') total = ((await getAllPdfsList()) || []).length; } catch (e) { total = 0; }
      bar = progress(total);
      var info = await formInfo();
      var files = await formsMade(function (n) { bar.grow(n * 2); bar.step(); });
      var list = await packetList();
      if (!files.length) throw new Error('no forms were made');
      madeForms = files;   // Download my forms uses these while this finish screen stays open
      bar.grow(files.length * 2);
      var db = fb.firestore();
      var storage = fb.storage();
      var base = caseId();
      var docs = db.collection('users').doc(user.uid).collection('documents');
      var when = fb.firestore.FieldValue.serverTimestamp();
      var made = new Set();
      var place = null, xplace = null;
      await extras();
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
          // Its place in the packet (main forms first, then attachments and added forms, then other files),
          // its shown name, and the form it goes with: My Forms lists, previews and zips them so, in the site's
          // one list (js/fs-preview.js). Made order (i) for a file the page's list doesn't name.
          order: (place = f.name === CHECKLIST_NAME ? { label: 'Your Filing Checklist', group: 'other', goesWith: '', order: 100000 }
            : (xplace = await extraOf(f.name)) ? { label: xplace.code + ' ' + xplace.title, group: 'serve', goesWith: '', order: 50000 + i, note: xplace.note }
            : placeOf(list, f.name)) ? place.order : 1000 + i,
          note: place && place.note ? place.note : null,
          label: place ? place.label : f.name.replace(/\.pdf$/i, ''),
          group: place ? place.group : null,
          goesWith: place ? place.goesWith : null,
          caseId: base,
          portfolioId: base,
          formId: FOLDER,
          originalFormId: FOLDER,
          packetCode: packetCodeOf(info, list),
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
      open.className = 'fs-btn fs-btn--secondary fs-btn--sm fs-docs-open';
      say('done', 'Saved to My Forms', open, null, 'Download them again any time, from any device.');
      tellParent(true);
    } catch (err) {
      if (bar) bar.end(false);
      console.error('Saving to Your documents failed', err);
      say('error', 'We couldn’t save a copy to My Forms just now. Your forms are still ready: download them below.',
        button('Try again', function () { run(); }));
      tellParent(false);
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
    // In My Forms' hidden frame the person has just signed in: save without asking.
    if (shown && !wasShown) { drawChecklist().catch(function () {}); run(!!(window.FormStarCopy && window.FormStarCopy.saveHere)); }
    if (!shown) { note.hidden = true; saving(false); madeForms = null; clearProblem(); }
    wasShown = shown;
  }
  new MutationObserver(check).observe(thanks, { attributes: true, attributeFilter: ['style', 'class'] });
  check();
  // The guide fetched while the person answers, so the finish screen's line is ready when it opens (drawChecklist).
  setTimeout(function () { guide(); }, 2000);
  // checklist: "Your Filing Checklist.pdf" as the download makes it, for tools/tests/content-audit.js.
  window.FormStarDocuments = { save: run, makeForms: makeForms, download: downloadForms, checklist: checklistPdf, answerOf: answerOf, namedFor: namedFor /* tests */ };
})();
