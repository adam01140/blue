/* FormStar: what the form interviews (Forms/<FORM>/*.html) need beyond their generated code.
   scripts/sync-layout.js loads it on every interview page, after /js/site.js.

   - Progress: how much of the form is behind you, and a bar, in place of the
     generator's stepper (one circle per court form: a lone "1 FW-001" on a one-form interview).
     A back arrow beside it goes one step back in the form, as the form's own Back arrow does
     (owner's request, Nov 25, 2026). On the form's first step (0%), where there's no step behind
     you, it leaves the form the way the page head's "Back" does: to the page you came from
     (owner's request, Dec 1, 2026).
   - The generator's inline colors: it draws boxes and hover states with inline styles (a sky-blue
     border on every address and table box, set !important inline, which no stylesheet can
     override), so they are cleared here and css/formstar-interview.css styles them.
   - A line under the card on what happens to the answers. */
(function () {
  'use strict';
  var form = document.getElementById('customForm');
  var box = document.getElementById('box');
  if (!form || !box) return;

  /* ---- The browser's own form check never blocks Finish -------------------------------- */
  // A dollar amount with cents ("214.10") in a box drawn as a whole-number field fails the
  // browser's built-in check, and when that box sits in an earlier step, which is hidden, the browser
  // refuses to submit and says nothing: the filer pressed Finish and nothing happened (found on SC-220
  // on November 20, 2026). The interview checks its own answers before every step, and the form never
  // relies on the browser's check, so it is turned off here for every interview.
  form.setAttribute('novalidate', '');

  /* ---- Each fill says which interview it is from --------------------------------------- */
  // The website sends an interview's fills to the tools fill engine by the interview's folder. It
  // read the folder from the Referer header alone, which some browsers and extensions strip; the fill
  // then went to the site's old filler instead. Every /edit_pdf request from this page now names the
  // folder in a header too (server.js reads X-FormStar-Interview first).
  // Not anchored: on the Tailscale share the page is /formstar/Forms/<folder>/ (audit, November 30, 2026).
  var ownFolder = (/\/Forms\/([A-Za-z0-9_-]+)\//.exec(location.pathname) || [])[1];
  if (ownFolder && typeof window.fetch === 'function') {
    var pageFetch = window.fetch;
    window.fetch = function (input, init) {
      try {
        var target = new URL(typeof input === 'string' ? input : (input && input.url) || '', location.href);
        if (target.origin === location.origin && /(^|\/)edit_pdf$/.test(target.pathname)) {
          init = Object.assign({}, init);
          var headers = new Headers(init.headers || (typeof input !== 'string' && input.headers) || undefined);
          headers.set('X-FormStar-Interview', ownFolder);
          init.headers = headers;
        }
      } catch (err) { /* an unusual request goes out as it was */ }
      return pageFetch.call(this, input, init);
    };
  }

  /* ---- Progress ------------------------------------------------------------------------ */
  var progress = document.createElement('div');
  progress.className = 'fs-progress';
  progress.setAttribute('aria-live', 'polite');
  progress.innerHTML = '<div class="fs-progress__row"><button type="button" class="fs-progress__back" aria-label="Back to the previous step" title="Back">'
    + '<svg aria-hidden="true"><use href="#i-arrow"/></svg></button><span class="fs-progress__name"></span></div>'
    + '<div class="fs-progress__track" aria-hidden="true"><span class="fs-progress__fill"></span></div>';
  box.insertBefore(progress, box.firstChild);
  var nameEl = progress.querySelector('.fs-progress__name');
  var fillEl = progress.querySelector('.fs-progress__fill');
  var backEl = progress.querySelector('.fs-progress__back');

  // Back, one step: on the finish screen, back to the last page (the finish screen's own Back);
  // in the form, whatever the page's own back arrow does on the step showing (the previous
  // question, or the previous page). On the first step, out of the form, as the page head's Back
  // does (leave(), below). Off anywhere else there's no step behind you.
  function finishShowing() {
    var thanks = document.getElementById('thankYouMessage');
    return !!(thanks && thanks.offsetParent !== null);
  }
  function pageBack() {
    var sec = form.querySelector('.section.active');
    var prev = sec && sec.querySelector('.question-prev');
    if (!prev || prev.disabled) return null;
    var cs = window.getComputedStyle(prev);
    if (cs.display === 'none' || cs.visibility === 'hidden') return null;
    return prev;
  }
  // The first step: the form's first page, with no step behind it on that page.
  function atStart() {
    var active = form.querySelector('.section.active');
    return !pageBack() && (!active || active === form.querySelector('.section'));
  }
  function drawBack() {
    var finish = finishShowing();
    var out = !finish && atStart() && !!headBack;
    var can = finish ? typeof window.backFromThankYou === 'function' : (out || !!pageBack());
    var label = out ? (cameFromHere() ? 'Back to the page you came from' : 'Back to ' + (headBack.textContent || '').replace(/^\s*Back( to)?\s*/i, '').trim() || 'Back')
      : 'Back to the previous step';
    if (backEl.disabled === !can && backEl.getAttribute('aria-label') === label) return;
    backEl.disabled = !can;
    backEl.classList.toggle('is-off', !can);
    backEl.classList.toggle('is-leave', out);
    backEl.setAttribute('aria-label', label);
  }
  backEl.addEventListener('click', function () {
    if (finishShowing()) { if (typeof window.backFromThankYou === 'function') window.backFromThankYou(); return; }
    var prev = pageBack();
    if (prev) prev.click();
    else if (atStart()) leave();
  });

  // Out of the form. Its head Back's link is the form's category page; someone who came here from
  // another page of this site (the home page's grid, the forms page, a category page, a card that asks
  // first) goes back to exactly that page instead, where they were on it.
  var headBack = document.querySelector('.fs-interview-back');
  function cameFromHere() {
    var ref = null;
    try { ref = document.referrer ? new URL(document.referrer) : null; } catch (err) { ref = null; }
    return !!ref && ref.origin === location.origin && ref.pathname !== location.pathname && window.history.length >= 2;
  }
  function leave() {
    if (cameFromHere()) window.history.back();
    else if (headBack) window.location.href = headBack.href;
  }

  function sections() { return Array.prototype.slice.call(form.querySelectorAll('.section')); }

  // How far through the form, by the section you are on. A count of the sections still to come
  // isn't knowable: each question waits on the answer before it, and a packet skips the sections of
  // forms the answers never bring in (DV has 50). So: which step this is and the share of the form
  // already behind you, which jumps ahead when sections are skipped. (A "Step N" label was dropped
  // November 19, 2026, at the owner's request: the section's own title says where you are.)
  var last = '';
  function drawProgress() {
    var thanks = document.getElementById('thankYouMessage');
    var done = thanks && thanks.offsetParent !== null;
    var all = sections();
    var active = form.querySelector('.section.active') || all[0];
    var at = Math.max(0, all.indexOf(active));
    var pct = all.length ? Math.round((at / all.length) * 100) : 0;
    var title = active ? ((active.querySelector('.section-title') || {}).textContent || '').trim() : '';
    var key = done ? 'done' : at + '/' + title;
    if (key === last) return;
    last = key;
    progress.classList.toggle('is-done', !!done);
    nameEl.textContent = done ? '100% complete' : pct + '% complete';
    fillEl.style.width = (done ? 100 : Math.max(pct, 3)) + '%';
  }

  /* ---- An answer we filled in, marked with an "i" ------------------------------------------ */
  // The question's heading gets a small "i"; hovering, focusing or tapping it says where the answer came
  // from and to check it. The answer's own box points at the note (aria-describedby), so a screen reader
  // reads it too. Changing the answer makes it the filer's own, and the "i" goes. First used by the court's
  // county below; the information bank (INFORMATION-BANK.md) is to use it for every answer it fills.
  var noteSeq = 0;
  function markFilled(el, text) {
    var q = el && el.closest('.question-container');
    var head = q && q.querySelector('.question-text, h3');
    if (!head || el.getAttribute('data-fs-filled')) return;
    var id = 'fs-filled-note-' + (++noteSeq);
    var wrap = document.createElement('span');
    wrap.className = 'fs-filled';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'fs-filled__i';
    btn.setAttribute('aria-label', 'Why this is filled in');
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', id);
    btn.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>';
    var note = document.createElement('span');
    note.className = 'fs-filled__note';
    note.id = id;
    note.setAttribute('role', 'tooltip');
    note.textContent = text;
    note.hidden = true;
    wrap.appendChild(btn);
    head.appendChild(wrap);
    // The note goes under the heading, not in it: the page names some boxes from the heading's text
    // (updateHiddenCheckboxes), and the button adds none (its name is an aria-label).
    head.insertAdjacentElement('afterend', note);
    el.setAttribute('data-fs-filled', '1');
    el.setAttribute('aria-describedby', ((el.getAttribute('aria-describedby') || '') + ' ' + id).trim());
    var pinned = false;
    var show = function (on) { note.hidden = !on; btn.setAttribute('aria-expanded', on ? 'true' : 'false'); };
    btn.addEventListener('mouseenter', function () { show(true); });
    btn.addEventListener('mouseleave', function () { if (!pinned) show(false); });
    btn.addEventListener('focus', function () { show(true); });
    btn.addEventListener('blur', function () { pinned = false; show(false); });
    btn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); pinned = !pinned || note.hidden; show(pinned); });
    document.addEventListener('click', function (e) { if (pinned && !wrap.contains(e.target) && !note.contains(e.target)) { pinned = false; show(false); } });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { pinned = false; show(false); } });
    var filled = el.value;
    el.addEventListener('change', function clear() {
      if (el.value === filled) return;   // the page's own events after a fill keep the mark
      wrap.remove();
      note.remove();
      el.removeAttribute('data-fs-filled');
      el.setAttribute('aria-describedby', (el.getAttribute('aria-describedby') || '').replace(id, '').trim());
      el.removeEventListener('change', clear);
    });
  }

  /* ---- The court's county from your account ---------------------------------------------- */
  // Owner's request, November 25, 2026: "Which county is the court in?" starts as the county of the
  // address on the filer's account. js/site.js keeps the account's ZIP in this browser (these pages run
  // without Firebase), CountyLookup/zipData.js gives its county, and the court lookup then fills the
  // court's address as if the filer had picked it. Only an empty county, only signed in, only a
  // California ZIP that lies in one county (a ZIP split between counties picks nothing), and the "i"
  // says where it came from. Tested by tools/tests/account-county.test.js.
  function accountCounty() {
    try {
      if (localStorage.getItem('fs_auth') !== 'in') return null;
      var u = JSON.parse(localStorage.getItem('fs_user') || 'null');
      if (!u || !/^\d{5}$/.test(u.z || '') || (u.s && u.s !== 'CA' && u.s !== 'California')) return null;
      if (typeof window.getCountyFromZip !== 'function') return null;
      var county = window.getCountyFromZip(u.z);
      var parts = typeof window.getCountiesForZip === 'function' ? window.getCountiesForZip(u.z) : [];
      if (parts.length > 1 && !(parts[0].share >= 0.8)) return null;
      var d = window.zipCodeDetails && window.zipCodeDetails[u.z];
      return county ? { county: county, zip: u.z, city: d && d.city } : null;
    } catch (e) { return null; }
  }
  function countyFromAccount() {
    var lookups = (typeof courtLookups !== 'undefined' && Array.isArray(courtLookups)) ? courtLookups : [];
    if (!lookups.length) return;
    var a = accountCounty();
    if (!a) return;
    lookups.forEach(function (cfg) {
      var sel = document.getElementById(cfg.county);
      if (!sel || sel.tagName !== 'SELECT' || String(sel.value || '').trim()) return;
      if (!Array.prototype.some.call(sel.options, function (o) { return o.value === a.county; })) return;
      sel.value = a.county;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      markFilled(sel, 'Filled in from the address on your account: ' + (a.city ? a.city + ', ' : '') + 'ZIP ' + a.zip
        + ' is in ' + a.county + ' County. If your case is in a different county, choose that one.');
    });
  }
  if (document.readyState === 'complete') setTimeout(countyFromAccount, 300);
  else window.addEventListener('load', function () { setTimeout(countyFromAccount, 300); });

  /* ---- A document the filer adds: a PDF, or photos of its pages ------------------------------- */
  // The generator's upload takes PDFs only, and most people have a photo of the paper on their phone.
  // Photos picked together become one PDF, a page each, letter size, before the page sees them; the
  // packet then carries them like any form (downloaded with the forms, saved to My Forms). Owner's
  // request, November 25, 2026 ("a golden portfolio with all the documents"). hint-scripts/attachments.
  function jpegOf(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var scale = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * scale));
        c.height = Math.max(1, Math.round(img.naturalHeight * scale));
        var ctx = c.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) {
          if (!b) return reject(new Error('That picture could not be read.'));
          b.arrayBuffer().then(function (buf) { resolve({ bytes: new Uint8Array(buf), w: c.width, h: c.height }); });
        }, 'image/jpeg', 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('That picture could not be read. Try a JPG or PNG.')); };
      img.src = url;
    });
  }
  // A plain PDF: one letter-size page per picture, the picture fitted inside half-inch margins.
  function pdfOfJpegs(pics) {
    var enc = new TextEncoder();
    var parts = [];
    var size = 0;
    var offsets = [];
    function put(x) { var b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); size += b.length; }
    function obj(n, body) { offsets[n] = size; put(n + ' 0 obj\n'); body(); put('\nendobj\n'); }
    var n = pics.length;
    put('%PDF-1.4\n%âãÏÓ\n');
    obj(1, function () { put('<< /Type /Catalog /Pages 2 0 R >>'); });
    var kids = [];
    for (var i = 0; i < n; i++) kids.push((3 + i * 3) + ' 0 R');
    obj(2, function () { put('<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + n + ' >>'); });
    pics.forEach(function (p, i) {
      var page = 3 + i * 3, image = page + 1, content = page + 2;
      var W = 612, H = 792, m = 36;
      var k = Math.min((W - 2 * m) / p.w, (H - 2 * m) / p.h);
      var dw = (p.w * k).toFixed(2), dh = (p.h * k).toFixed(2);
      var x = ((W - p.w * k) / 2).toFixed(2), y = ((H - p.h * k) / 2).toFixed(2);
      var draw = 'q ' + dw + ' 0 0 ' + dh + ' ' + x + ' ' + y + ' cm /Im0 Do Q';
      obj(page, function () { put('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /XObject << /Im0 ' + image + ' 0 R >> >> /Contents ' + content + ' 0 R >>'); });
      obj(image, function () {
        put('<< /Type /XObject /Subtype /Image /Width ' + p.w + ' /Height ' + p.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + p.bytes.length + ' >>\nstream\n');
        put(p.bytes);
        put('\nendstream');
      });
      obj(content, function () { put('<< /Length ' + draw.length + ' >>\nstream\n' + draw + '\nendstream'); });
    });
    var count = 3 + n * 3;
    var xref = size;
    put('xref\n0 ' + count + '\n0000000000 65535 f \n');
    for (var j = 1; j < count; j++) put(String(offsets[j]).padStart(10, '0') + ' 00000 n \n');
    put('trailer\n<< /Size ' + count + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    return new Blob(parts, { type: 'application/pdf' });
  }
  // Pages built before the generator freed downloaded files a moment later free them at once, and the
  // browser could drop the filer's own document from the download: freed later here, on every page.
  var revokeNow = URL.revokeObjectURL;
  URL.revokeObjectURL = function (u) { setTimeout(function () { revokeNow.call(URL, u); }, 4000); };
  function isPicture(f) { return /^image\//.test(f.type) || /\.(jpe?g|png|gif|webp|heic|heif)$/i.test(f.name || ''); }
  window.FormStarPhotosToPdf = async function (files, name) {
    var pics = [];
    for (var i = 0; i < files.length; i++) pics.push(await jpegOf(files[i]));
    return new File([pdfOfJpegs(pics)], (name || 'Photos') + '.pdf', { type: 'application/pdf' });
  };
  function readyUploads() {
    Array.prototype.forEach.call(document.querySelectorAll('input[type="file"][id^="fileUpload_"]'), function (input) {
      if (input.getAttribute('data-fs-photos')) return;
      input.setAttribute('data-fs-photos', '1');
      input.setAttribute('accept', '.pdf,application/pdf,image/*');
      input.multiple = true;
      var zone = input.closest('.file-upload-container');
      var hint = zone && zone.querySelector('.file-upload-hint');
      if (hint) hint.textContent = 'A PDF, or photos of the pages (pick several at once to make one file)';
    });
  }
  if (typeof window.handleFileUpload === 'function') {
    var upload = window.handleFileUpload;
    window.handleFileUpload = async function (questionId, input) {
      var files = Array.prototype.slice.call((input && input.files) || []);
      var pictures = files.filter(isPicture);
      var pdfs = files.filter(function (f) { return !isPicture(f); });
      var one = function (file) {
        var dt = new DataTransfer();
        dt.items.add(file);
        try { input.files = dt.files; } catch (e) { return upload.call(this, questionId, { files: [file] }); }
        return upload.call(this, questionId, input);
      };
      try {
        if (pictures.length) {
          var titled = (Array.isArray(window.fileUploadQuestions) ? window.fileUploadQuestions : []).filter(function (q) { return String(q.questionId) === String(questionId); })[0];
          await one(await window.FormStarPhotosToPdf(pictures, (titled && titled.fileTitle) || 'Photos'));
        }
        for (var i = 0; i < pdfs.length; i++) await one(pdfs[i]);
      } catch (err) {
        window.alert(err && err.message ? err.message : 'That file could not be added. Try a PDF, JPG or PNG.');
      }
    };
  }
  readyUploads();

  /* ---- Your answers, kept through a reload ---------------------------------------------------- */
  // Owner's request, November 25, 2026: fill half a form, reload, and pick up where you left off. The
  // generator's own draft code runs only with Firebase, which these pages don't load, so they kept
  // nothing. Kept here, in the format the page's recorded fill uses (applyBakedFill: every answer by
  // box id, and which questions show), with the step you were on:
  //   - this tab (sessionStorage): a reload puts it all back by itself;
  //   - this browser (localStorage, 30 days): the copy's own address (Your forms' Continue, a link kept)
  //     gets it back; a new start never does, so a shared computer or a new case starts clean;
  //   - a Quick exit packet (domestic violence and the like) keeps it in this tab only: closing the tab
  //     leaves nothing behind.
  // Start over forgets it. Tested by tools/tests/draft-resume.test.js.
  //
  // Which copy (owner's request, November 29, 2026: a form started from the catalog showed the last
  // one's answers, and "each form instance has to be treated separately"): every start of a form is a
  // copy of its own, named in the address (?portfolioId=, the name Your forms' Continue links and
  // my-documents.js already use, and the page's own keys for uploaded files). A start without one gets
  // a new id from the page head (partials/interview-head.html) before any script reads it. So:
  //   - Start <form> in the catalog: a new copy, empty, asking nothing about other unfinished copies
  //     (until December 1, 2026 it offered to continue one; the owner: "we never need to ask");
  //   - a reload, or the copy's own address (Continue): that copy, its answers put back by themselves;
  //   - Start over: a new copy; the old one's answers are forgotten.
  // The answers are kept under fs_draft:<folder>:<copy>. Before this they were kept under
  // fs_draft:<folder>, one per form, and a later start in the same tab got them back by itself: such a
  // draft is now one more unfinished copy, never applied.
  var FOLDER = (location.pathname.match(/\/Forms\/([^/]+)\//) || [])[1] || location.pathname;
  var DRAFT_PREFIX = 'fs_draft:' + FOLDER + ':';
  function copyId() { try { return new URLSearchParams(location.search).get('portfolioId') || ''; } catch (e) { return ''; } }
  function newCopyId() { return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function setCopy(id) {
    try { var u = new URL(location.href); u.searchParams.set('portfolioId', id); history.replaceState(history.state, '', u.href); } catch (e) {}
    DRAFT_KEY = DRAFT_PREFIX + id;
  }
  if (!copyId()) setCopy(newCopyId());   // the head's script didn't run (an older page)
  var DRAFT_KEY = DRAFT_PREFIX + copyId();
  (function oneDraftPerCopy() {
    try {
      var old = 'fs_draft:' + FOLDER;
      sessionStorage.removeItem(old);
      var kept = localStorage.getItem(old);
      if (kept) { localStorage.removeItem(old); localStorage.setItem(DRAFT_PREFIX + 'earlier' + Date.now().toString(36), kept); }
    } catch (e) {}
  })();
  // Continue on the finish screen (js/my-documents.js, signed out) keeps this copy's answers (comeBack:
  // now, and without "Leave site?", since this tab keeps them, safety packets too) and goes to sign in,
  // then to My Forms. My Forms (forms.js fsPendingSave) opens this copy in a hidden frame with ?fs_save=1:
  // its answers come back by themselves (this tab's), the finish screen opens (restoreDraft), and it
  // saves them to My Forms, the way a signed-in finish does (owner's request, December 1, 2026: "the
  // moment they sign in/create an account, they will see their form entry in Your forms").
  var SAVE_HERE = /[?&]fs_save=1(&|$)/.test(location.search) && window.parent !== window;
  window.FormStarCopy = { id: copyId, key: function () { return DRAFT_KEY; }, saveHere: SAVE_HERE, comeBack: function () {
    if (draftTimer) { clearTimeout(draftTimer); draftTimer = null; }
    saveDraft();
    answered = false;
  } };
  function tellParent(msg) { try { window.parent.postMessage(Object.assign({ type: 'fs-save', copy: copyId() }, msg), location.origin); } catch (e) {} }
  // Read when used: the Quick exit link comes after this script on the page.
  function safety() { return !!document.querySelector('.fs-quick-exit'); }
  var draftReady = false;
  var draftTimer = null;
  // What a new copy's boxes hold before the person does anything (the page fills a few itself, such as
  // today's date): a copy still the same as that is not kept.
  var untouched = null;
  function valuesNow() { var snap = draftSnapshot(); return JSON.stringify(snap ? snap.values : {}); }
  // Off in a browser a program drives (the pipeline's checks open, fill and reload pages by the
  // thousand: a draft carried from one check into the next would change what it sees), unless a test
  // switches it on (localStorage fs_drafts = "on").
  var automated = false;
  try { automated = navigator.webdriver === true && localStorage.getItem('fs_drafts') !== 'on'; } catch (e) { automated = true; }
  function canDraft() { return !automated && typeof window.bakedControls === 'function' && typeof window.bakedSkip === 'function' && typeof window.applyBakedFill === 'function'; }
  function draftSnapshot() {
    var values = {};
    var n = 0;
    window.bakedControls().forEach(function (el) {
      if (window.bakedSkip(el)) return;
      if (el.type === 'checkbox' || el.type === 'radio') { if (el.checked) { values[el.id] = true; n++; } return; }
      var v = String(el.value || '');
      if (v && !(el.tagName === 'SELECT' && el.selectedIndex === 0 && !el.options[0].value)) { values[el.id] = v; n++; }
    });
    if (!n) return null;
    var shown = Array.prototype.map.call(document.querySelectorAll('.question-container:not(.hidden)'), function (c) { return c.id; }).filter(Boolean);
    var active = form.querySelector('.section.active');
    return { v: 1, at: Date.now(), values: values, shown: shown, section: active ? Number(active.id.replace(/\D/g, '')) || 1 : 1, count: n };
  }
  // Whether the answers on screen are kept in this browser (localStorage), so leaving loses nothing:
  // "Leaving with answers", below, asks before the page goes only when they aren't.
  var draftKept = false;
  // Storage full (each uploaded file is kept in localStorage as text, a third bigger than the file,
  // once per copy of the form): drafts stopped saving and nothing said so (audit, November 30, 2026).
  // Room is made from what nobody can get back to: uploads kept for a copy of a form with no draft
  // left in this browser (finished and cleared, or more than 30 days old), largest first.
  function makeRoom() {
    var keep = DRAFT_KEY.slice(DRAFT_PREFIX.length);
    var spare = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        var m = k && /^formwiz_uploadedFiles_(.+?)__(.+)$/.exec(k);
        if (!m || m[2] === keep) continue;
        var drafted = false;
        for (var j = 0; j < localStorage.length && !drafted; j++) {
          var d = localStorage.key(j);
          drafted = !!d && d.indexOf('fs_draft:') === 0 && d.slice(d.lastIndexOf(':') + 1) === m[2];
        }
        if (!drafted) spare.push({ key: k, size: (localStorage.getItem(k) || '').length });
      }
    } catch (e) { return 0; }
    spare.sort(function (a, b) { return b.size - a.size; });
    spare.forEach(function (s) { try { localStorage.removeItem(s.key); } catch (e) {} });
    return spare.length;
  }
  function saveDraft() {
    draftTimer = null;
    if (!draftReady || !canDraft() || window.__MAX_FILL_IN_PROGRESS__) return;
    var text = null;
    try {
      var snap = draftSnapshot();
      if (snap && untouched !== null && JSON.stringify(snap.values) === untouched) snap = null;
      text = snap ? JSON.stringify(snap) : null;
      try { if (text) sessionStorage.setItem(DRAFT_KEY, text); else sessionStorage.removeItem(DRAFT_KEY); } catch (e) {}
      if (safety()) { draftKept = false; return; }   // safety packets keep nothing past the tab
      if (text) localStorage.setItem(DRAFT_KEY, text); else localStorage.removeItem(DRAFT_KEY);
      draftKept = true;
    } catch (e) {
      draftKept = false;
      if (text && makeRoom()) { try { localStorage.setItem(DRAFT_KEY, text); draftKept = true; } catch (e2) {} }
      if (!draftKept) console.warn('FormStar: this browser\'s storage is full or blocked, so your answers are not kept if you leave this page.');
    }
  }
  function draftSoon() { if (draftReady && !draftTimer) draftTimer = setTimeout(saveDraft, 600); }
  function forgetDraft() {
    // Nothing pending may write the old answers back while the page resets.
    if (draftTimer) { clearTimeout(draftTimer); draftTimer = null; }
    draftReady = false;
    try { sessionStorage.removeItem(DRAFT_KEY); localStorage.removeItem(DRAFT_KEY); } catch (e) {}
    setTimeout(function () { untouched = valuesNow(); draftReady = true; }, 1500);
  }
  function readDraft(store, key) {
    key = key || DRAFT_KEY;
    try {
      var d = JSON.parse(store.getItem(key) || 'null');
      if (!d || d.v !== 1 || !d.values) return null;
      if (Date.now() - d.at > 30 * 24 * 3600 * 1000) { store.removeItem(key); return null; }
      return d;
    } catch (e) { return null; }
  }
  // This form's other unfinished copies in this browser, newest first.
  async function restoreDraft(d) {
    draftReady = false;
    try {
      await window.applyBakedFill({ values: d.values, shown: d.shown });
      if (typeof window.fwSyncDateFields === 'function') window.fwSyncDateFields();
      // The boxes the page builds from answers (linked and computed fields), as after any answer.
      if (typeof window.fwRefreshDerivedFields === 'function') window.fwRefreshDerivedFields();
      if (d.section > 1 && typeof window.navigateSection === 'function' && document.getElementById('section' + d.section)) window.navigateSection(d.section);
    } catch (e) { console.error('Restoring your answers failed', e); }
    draftReady = true;
    saveDraft();
    // In My Forms' hidden frame (SAVE_HERE, above): the finish screen, which saves them.
    if (SAVE_HERE) {
      if (typeof window.showThankYouMessage === 'function') window.showThankYouMessage();
      else tellParent({ ok: false, reason: 'no finish screen' });
    }
  }
  function startDrafts() {
    if (!canDraft()) return;
    // This copy's own answers (a reload, or its address): back by themselves.
    var mine = readDraft(sessionStorage) || (safety() ? null : readDraft(localStorage));
    if (mine) { restoreDraft(mine); return; }
    if (SAVE_HERE) { tellParent({ ok: false, reason: 'no answers kept' }); return; }
    untouched = valuesNow();
    draftReady = true;
    // A new copy starts clean and asks nothing about other unfinished copies (owner's request, December 1,
    // 2026: "we never need to ask the user this"). Each copy's answers come back at its own address (a
    // reload, or Your forms' Continue).
  }
  // Start over: this copy's answers forgotten, and a new copy begun.
  if (typeof window.restartForm === 'function') {
    var restartDrafts = window.restartForm;
    window.restartForm = function () {
      forgetDraft();
      setCopy(newCopyId());
      return restartDrafts.apply(this, arguments);
    };
  }
  // Kept on what a person does (typing, choosing, Next and Back), not on what the page does by itself.
  ['input', 'change', 'click'].forEach(function (type) {
    document.addEventListener(type, function (e) { if (e.isTrusted) draftSoon(); }, true);
  });
  window.addEventListener('pagehide', function () { if (draftTimer) { clearTimeout(draftTimer); saveDraft(); } });
  if (document.readyState === 'complete') setTimeout(startDrafts, 200);
  else window.addEventListener('load', function () { setTimeout(startDrafts, 200); });

  /* ---- The generator's inline colors --------------------------------------------------- */
  var INLINE = ['border', 'border-color', 'border-width', 'border-style', 'background', 'background-color', 'box-shadow', 'color', 'transition', 'text-align'];
  function clean(el) {
    if (!el || el.nodeType !== 1 || !el.style || !el.getAttribute('style')) return;
    INLINE.forEach(function (prop) { el.style.removeProperty(prop); });
  }
  function cleanTree(root) {
    if (!root || root.nodeType !== 1) return;
    if (root.matches && root.matches('.entry-container, input, select, textarea, .checkbox-label')) clean(root);
    if (root.querySelectorAll) Array.prototype.forEach.call(root.querySelectorAll('.entry-container, .entry-container input, .entry-container select, .question-container input, .question-container select, .question-container textarea'), clean);
  }

  var queued = false;
  function soon() {
    if (queued) return;
    queued = true;
    window.requestAnimationFrame(function () { queued = false; drawProgress(); drawBack(); });
  }
  new MutationObserver(function (records) {
    records.forEach(function (r) {
      if (r.type === 'childList') Array.prototype.forEach.call(r.addedNodes, cleanTree);
      else if (r.attributeName === 'style' && r.target.matches && r.target.matches('.entry-container, input, select, textarea')) clean(r.target);
    });
    soon();
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'] });
  cleanTree(form);
  drawProgress();
  drawBack();

  /* ---- A label over each box of a several-box answer --------------------------------- */
  // An address is four boxes named only by placeholders, which vanish as you type: with a city
  // typed, nothing said which box was the city. Each gets a visible label from its placeholder (or
  // a dropdown's first choice, "Select State" -> "State").
  function labelBoxes(root, batch) {
    if (!root || !root.querySelectorAll) return;
    // The page's labels, read once a batch of changes: el.labels reads the whole page for each box, and again
    // after each label added here (two seconds of the guardianship packet's fill, November 22, 2026).
    batch = batch || {};
    var named = batch.named;
    Array.prototype.forEach.call(root.querySelectorAll('.entry-container input, .entry-container select, .entry-container textarea'), function (el) {
      if (el.type === 'hidden' || el.type === 'checkbox' || el.type === 'radio' || !el.id || el.getAttribute('data-fs-labelled')) return;
      var around = el.closest('label');
      if (around && around.control === el) return;
      if (!named) {
        named = batch.named = new Set();
        Array.prototype.forEach.call(document.getElementsByTagName('label'), function (l) { if (l.htmlFor) named.add(l.htmlFor); });
      }
      if (named.has(el.id)) return;
      var text = el.getAttribute('placeholder') || '';
      var prompt = el.tagName === 'SELECT' && el.options.length && el.options[0].value === '' ? el.options[0] : null;
      if (!text && prompt) text = (prompt.text || '').replace(/^\s*select\s+(an?\s+)?/i, '');
      text = text.trim();
      if (!text || /^select an option$/i.test(text)) return;
      var label = document.createElement('label');
      label.className = 'fs-box-label';
      label.setAttribute('for', el.id);
      label.textContent = text.charAt(0).toUpperCase() + text.slice(1);
      el.parentNode.insertBefore(label, el);
      named.add(el.id);
      el.setAttribute('data-fs-labelled', '1');
      // The label now names the dropdown; the prompt inside it would only say it again.
      if (prompt && el.tagName === 'SELECT') prompt.text = 'Choose one';
    });
  }
  // The first label in each panel sits at its top; every other one keeps space above it.
  function markFirstLabels(root) {
    if (!root || !root.querySelectorAll) return;
    var panels = root.matches && root.matches('.entry-container') ? [root] : root.querySelectorAll('.entry-container');
    Array.prototype.forEach.call(panels, function (panel) {
      var labels = panel.querySelectorAll('.fs-box-label, .fw-date-caption');
      Array.prototype.forEach.call(labels, function (l, i) { l.classList.toggle('fs-first', i === 0); });
    });
  }
  labelBoxes(form);
  markFirstLabels(form);
  // Only the panels that changed, each once a batch. Relabelling the parent of every added node read
  // the whole form for each hidden box added to it: 60% of the DV packet's work (November 22, 2026).
  new MutationObserver(function (records) {
    var roots = new Set();
    records.forEach(function (r) {
      Array.prototype.forEach.call(r.addedNodes, function (n) {
        if (n.nodeType !== 1 || !n.isConnected) return;
        var panel = n.closest('.entry-container');
        if (panel) roots.add(panel);
        else if (n.firstElementChild && n.querySelector('.entry-container')) roots.add(n);
      });
    });
    var batch = {};
    roots.forEach(function (root) {
      labelBoxes(root, batch);
      markFirstLabels(root);
    });
  }).observe(form, { subtree: true, childList: true });

  /* ---- A press on a Next that isn't ready says why ------------------------------------- */
  // The generator keeps Next disabled until every question in the section is answered, and a
  // disabled button does nothing when pressed: someone who missed a question had no way to find it.
  // The disabled button lets the press through (css: pointer-events: none) to the bar around it;
  // here that press points out each unanswered question, as pressing Next does in the generator's
  // own check, and goes to the first.
  document.addEventListener('click', function (e) {
    var nav = e.target.closest && e.target.closest('.question-nav');
    if (!nav) return;
    var next = nav.querySelector('.question-next');
    if (!next || !next.disabled) return;
    var r = next.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
    var section = nav.closest('.section');
    if (section && typeof window.validateCurrentSection === 'function') {
      window.validateCurrentSection(section.id.replace('section', ''), true);
    }
    var missing = (section || form).querySelector('.form-field-required:not(.hidden)');
    if (missing) {
      missing.scrollIntoView({ behavior: 'smooth', block: 'center' });
      var field = missing.querySelector('input:not([type="hidden"]), select, textarea');
      if (field) setTimeout(function () { field.focus({ preventScroll: true }); }, 350);
    }
  });

  /* ---- A dropdown nobody has answered shows its prompt ------------------------------- */
  // A dropdown inside a several-box answer (Gender in "Who do you want protection from?") was
  // written into the page with its prompt ("Gender") not marked as chosen, so the browser chose the
  // first real answer, and the form printed "Male" for someone who never answered. Pages built
  // since November 19, 2026 mark the prompt; this puts it right on pages built before. It runs
  // before the page's own load checks (100 ms on), and before any saved answers come back.
  Array.prototype.forEach.call(form.querySelectorAll('select'), function (sel) {
    var first = sel.options[0];
    if (!first || first.value !== '' || !first.disabled) return;
    if (Array.prototype.some.call(sel.options, function (o) { return o.defaultSelected; })) return;
    sel.selectedIndex = 0;
  });

  /* ---- Ctrl+< fills what is on screen, for testing ------------------------------------ */
  // The owner's test shortcut (not shown anywhere; Ctrl+` until November 29, 2026, when the owner asked
  // for Ctrl+<, typed Ctrl+Shift+comma on a US keyboard): every question visible right now that has no
  // answer gets one, chosen the way the debug menu's "Fill maximum path" chooses (the answer that
  // opens the most questions, text up to what each box holds), and anything that answer reveals on
  // this step is filled too. Answers already given are left alone. Press it again on the next step.
  function fillVisibleMaximum() {
    var w = window;
    if (typeof w.pickBestSelectValue !== 'function' || typeof w.isDebugFillEligible !== 'function') return 0;
    if (typeof w.applyFieldCapacities === 'function') { try { w.applyFieldCapacities(document); } catch (e) { /* older page */ } }
    w.__FILL_MINIMUM__ = false;
    w.__FILL_MARKER_VALUES__ = false;
    w.__MAX_FILL_IN_PROGRESS__ = false;
    var answered = function () { return typeof w.countExportableFields === 'function' ? w.countExportableFields() : 0; };
    var before = answered();
    for (var sweep = 0; sweep < 12; sweep++) {
      var start = answered();
      Array.prototype.forEach.call(document.querySelectorAll('#customForm select'), function (sel) {
        if (!sel.value && w.isDebugFillEligible(sel)) { try { w.pickBestSelectValue(sel); } catch (e) { /* skip */ } }
      });
      if (typeof w.fillVisibleCheckboxesAndRadios === 'function') { try { w.fillVisibleCheckboxesAndRadios(); } catch (e) { /* skip */ } }
      if (typeof w.fillVisibleTextFields === 'function') { try { w.fillVisibleTextFields(); } catch (e) { /* skip */ } }
      if (answered() === start) break;
    }
    ['createHiddenCheckboxesForAutofilledDropdowns', 'runAllHiddenCheckboxCalculations', 'runAllHiddenTextCalculations',
      'refreshStateMirrors', 'applyOverflowLinks', 'applyComputedFields'].forEach(function (name) {
      if (typeof w[name] === 'function') { try { w[name](); } catch (e) { /* skip */ } }
    });
    if (w.questionNavControllers) {
      Object.keys(w.questionNavControllers).forEach(function (id) {
        var refresh = w.questionNavControllers[id];
        if (typeof refresh === 'function') { try { refresh(); } catch (e) { /* not drawn */ } }
      });
    }
    document.dispatchEvent(new CustomEvent('questionVisibilityChanged', { detail: { sectionId: null } }));
    return Math.max(0, answered() - before);
  }
  var toastTimer = null;
  function toast(text) {
    var t = document.getElementById('fs-test-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'fs-test-toast';
      t.setAttribute('role', 'status');
      document.body.appendChild(t);
    }
    t.textContent = text;
    t.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('is-on'); }, 1800);
  }
  /* ---- Test files for upload questions, in the test fills ------------------------------- */
  // Owner's request, November 29, 2026: "incorporate test PDFs in the maximum autofill logic". The test
  // keys, Ctrl+. (the whole interview) and Ctrl+< (the step on screen), also give each upload question
  // they open, that has no file yet, a test PDF: one page saying it is a sample, named as the upload's
  // own title. So Download and Preview carry every attachment the interview can take. Only the keys do:
  // the pipeline's checks call fillMaximumPath themselves and get no file they didn't add.
  function ascii(t) {
    return String(t || '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/[^\x20-\x7e]/g, '?');
  }
  function testPdf(title) {
    var lines = [
      [24, 'TEST ATTACHMENT'],
      [14, ascii(title)],
      [11, ''],
      [11, 'A sample file the FormStar test fill (Ctrl+. or Ctrl+<) added to this upload question,'],
      [11, 'so the packet can be tested with every attachment it can take.'],
      [11, 'It is not a real document. Never file it.'],
      [11, ''],
      [11, ascii(document.title) + ', ' + new Date().toLocaleString()]
    ];
    var y = 720;
    var text = 'BT\n' + lines.map(function (l) {
      var out = '/F1 ' + l[0] + ' Tf 1 0 0 1 72 ' + y + ' Tm (' + l[1].replace(/[\\()]/g, '\\$&') + ') Tj\n';
      y -= l[0] + 12;
      return out;
    }).join('') + 'ET';
    var objs = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      '<< /Length ' + text.length + ' >>\nstream\n' + text + '\nendstream'
    ];
    var pdf = '%PDF-1.4\n';
    var offsets = [];
    objs.forEach(function (o, i) { offsets.push(pdf.length); pdf += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
    var xref = pdf.length;
    pdf += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + offsets.map(function (o) { return String(o).padStart(10, '0') + ' 00000 n \n'; }).join('');
    pdf += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
    return new File([pdf], (ascii(title).replace(/[\\/:*?"<>|]+/g, '-') || 'Test attachment') + '.pdf', { type: 'application/pdf' });
  }
  // Each upload question open in where (the whole interview, or the step on screen) with no file yet.
  async function attachTestFiles(onScreenOnly) {
    if (typeof window.handleFileUpload !== 'function' || typeof DataTransfer === 'undefined') return 0;
    var titles = {};
    (Array.isArray(window.fileUploadQuestions) ? window.fileUploadQuestions : []).forEach(function (q) { if (q && q.fileTitle) titles[String(q.questionId)] = q.fileTitle; });
    var added = 0;
    var inputs = Array.prototype.slice.call(document.querySelectorAll('input[type="file"][id^="fileUpload_"]'));
    for (var i = 0; i < inputs.length; i++) {
      var input = inputs[i];
      var qid = input.id.replace(/^fileUpload_/, '');
      var box = input.closest('.question-container');
      if (!box || box.classList.contains('hidden') || (box.closest('.hidden'))) continue;
      if (onScreenOnly && !box.getClientRects().length) continue;
      if (window.uploadedFiles && window.uploadedFiles[qid] && window.uploadedFiles[qid].length) continue;
      var h = box.querySelector('h3, label');
      var dt = new DataTransfer();
      dt.items.add(testPdf(titles[qid] || (h && h.textContent.trim()) || 'Test attachment'));
      try { input.files = dt.files; await window.handleFileUpload(qid, input); added++; } catch (e) { console.error('Test fill: no test file for upload ' + qid, e); }
    }
    return added;
  }
  function filesNote(n) { return n ? ', ' + n + ' test file' + (n === 1 ? '' : 's') : ''; }

  // The page's debug menu opens on any key pressed while Ctrl (or command) and Shift are down, Shift
  // itself included, so on the way to < it opened before the < was pressed. These run first (on window,
  // capturing): Ctrl+< is the test fill and nothing else on the page sees it; Ctrl+Shift on its own
  // opens the debug menu when it is let go, if no other key came between. Tested by
  // tools/tests/test-keys.test.js.
  function isFillStepKey(e) { return e.ctrlKey && !e.altKey && !e.metaKey && (e.key === '<' || (e.code === 'Comma' && e.shiftKey)); }
  function isModifier(e) { return e.key === 'Shift' || e.key === 'Control' || e.key === 'Meta'; }
  var menuOnRelease = false;
  window.addEventListener('keydown', function (e) {
    if (isModifier(e)) {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey) { menuOnRelease = true; e.stopImmediatePropagation(); }
      return;
    }
    menuOnRelease = false;
    if (!isFillStepKey(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    var n = fillVisibleMaximum();
    attachTestFiles(true).then(function (f) {
      toast(n || f ? 'Test fill: ' + n + ' answer' + (n === 1 ? '' : 's') + ' on this step' + filesNote(f) : 'Test fill: nothing left to fill here');
    });
  }, true);
  window.addEventListener('keyup', function (e) {
    if (!menuOnRelease || !isModifier(e)) return;
    menuOnRelease = false;
    var open = false;
    try { open = typeof debugMenuVisible !== 'undefined' && debugMenuVisible; } catch (err) { open = false; }
    if (!open && typeof window.showDebugMenu === 'function') window.showDebugMenu();
  }, true);
  window.addEventListener('blur', function () { menuOnRelease = false; });

  /* ---- Ctrl+. fills the whole interview the widest way, for testing ------------------- */
  // The owner's other test shortcut (not shown anywhere). Ctrl+< answers the step on screen;
  // Ctrl+. answers every step of the interview at once, the most complicated way it can be
  // filled - the path recorded for this form and checked on its PDFs (tools/pipeline-max-path.js),
  // the same one the debug menu's "Fill maximum path" puts back. The filer stays on the step they
  // were on, and every step Next leads to is already answered.
  var wholeFillBusy = false;
  document.addEventListener('keydown', function (e) {
    if (!e.ctrlKey || e.altKey || e.metaKey || !(e.code === 'Period' || e.key === '.')) return;
    e.preventDefault();
    if (wholeFillBusy) return;
    if (typeof window.fillMaximumPath !== 'function') { toast('Test fill: this page has no whole-interview fill'); return; }
    wholeFillBusy = true;
    toast('Test fill: answering the whole interview…');
    Promise.resolve()
      .then(function () { return window.fillMaximumPath({ markers: true }); })
      .then(function (n) {
        if (typeof n !== 'number') { toast('Test fill: the whole-interview fill failed'); return; }
        return attachTestFiles(false).then(function (f) { toast('Test fill: whole interview, ' + n + ' answers' + filesNote(f)); });
      }, function () { toast('Test fill: the whole-interview fill failed'); })
      .then(function () { wholeFillBusy = false; });
  });

  /* ---- The preview list names each form, not its file ------------------------------- */
  // "Preview my forms" listed a one-form interview's PDF by its file name ("fw001"). Pages built
  // since November 19, 2026 name it from the project ("FW-001 Request to Waive Court Fees"), as a
  // packet's forms always were; this does the same on pages built before.
  if (typeof window.getAllPdfsList === 'function') {
    var listPdfs = window.getAllPdfsList;
    window.getAllPdfsList = async function () {
      var list = await listPdfs.apply(this, arguments);
      var forms = window.__PROJECT_FORMS__ || [];
      (list || []).forEach(function (pdf) {
        if (!pdf || pdf.displayName !== pdf.baseName) return;
        var own = forms.filter(function (f) { return (f.pdfFile || '').replace(/\.pdf$/i, '').toLowerCase() === String(pdf.baseName).toLowerCase(); })[0];
        if (own && own.pdfName) pdf.displayName = own.pdfName;
      });
      return list;
    };
  }
  var listHeading = document.querySelector('#previewPdfsListModal h2');
  if (listHeading) listHeading.textContent = 'Your forms';

  /* ---- Back, beside the crumbs ---------------------------------------------------------- */
  // Out of the form (leave(), above): its link, the category page, unless the person came from
  // another page of this site, which it goes back to.
  if (headBack) {
    headBack.addEventListener('click', function (e) {
      if (!cameFromHere()) return;
      e.preventDefault();
      window.history.back();
    });
  }

  /* ---- Leaving with answers ------------------------------------------------------------ */
  // Until drafts, the answers lived only in this page: a reload, Back, or closing the tab lost them.
  // Once the filer has typed or chosen an answer that isn't kept, the browser asks before the page
  // goes. Only the filer's own input counts (isTrusted):
  // the page's start-up sweep sends its own change events to every question, and those must not.
  // Downloads are links with a download name, which never leave the page, so they don't ask.
  var answered = false;
  function noteAnswer(e) {
    if (!e.isTrusted || answered) return;
    var t = e.target;
    if (t && (form.contains(t) || (t.form && t.form === form))) answered = true;
  }
  document.addEventListener('input', noteAnswer, true);
  document.addEventListener('change', noteAnswer, true);
  // Since drafts (above, November 26, 2026), answers are kept in this browser as they're given, and the
  // form offers them again when it's opened: leaving loses nothing, and "Leave site?" only alarmed
  // people, even right after "Saved to My Forms" (audit, November 30, 2026). It asks now only when the
  // answers aren't kept: a safety packet (nothing past the tab), storage full or blocked, or a
  // browser a program drives, where drafts are off.
  window.addEventListener('beforeunload', function (e) {
    if (!answered) return;
    if (draftTimer) { clearTimeout(draftTimer); saveDraft(); }
    if (draftKept) return;
    e.preventDefault();
    e.returnValue = '';
  });
  // Quick exit (the safety interviews) must leave at once: "Leave site?" would hold a person in
  // danger on the page. This capture listener runs before the link's own onclick.
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t && t.closest && t.closest('.fs-quick-exit')) answered = false;
  }, true);

  /* ---- No hidden PDF frame ------------------------------------------------------------- */
  // The page put every form it made into a hidden frame (#pdfFrame in #pdfPreview, never shown), also
  // while saving to My Forms. A phone without a PDF viewer (Android Chrome) can treat that as a
  // download nobody asked for (audit, November 30, 2026). Preview my forms has its own window.
  var hiddenPreview = document.getElementById('pdfPreview');
  if (hiddenPreview && hiddenPreview.querySelector('#pdfFrame')) hiddenPreview.remove();

  /* ---- What happens to the answers ----------------------------------------------------- */
  var note = document.createElement('p');
  note.className = 'fs-interview-note';
  note.innerHTML = '<svg aria-hidden="true"><use href="#i-lock"/></svg>'
    + '<span>Your answers are used only to fill in your forms. FormStar never sells or shares your data.</span>';
  box.parentNode.insertBefore(note, box.nextSibling);
})();
