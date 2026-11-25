/* FormStar: what the form interviews (Forms/<FORM>/*.html) need beyond their generated code.
   scripts/sync-layout.js loads it on every interview page, after /js/site.js.

   - Progress: how much of the form is behind you, and a bar, in place of the
     generator's stepper (one circle per court form: a lone "1 FW-001" on a one-form interview).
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
  var ownFolder = (/^\/Forms\/([A-Za-z0-9_-]+)\//.exec(location.pathname) || [])[1];
  if (ownFolder && typeof window.fetch === 'function') {
    var pageFetch = window.fetch;
    window.fetch = function (input, init) {
      try {
        var target = new URL(typeof input === 'string' ? input : (input && input.url) || '', location.href);
        if (target.origin === location.origin && target.pathname === '/edit_pdf') {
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
  progress.innerHTML = '<div class="fs-progress__row"><span class="fs-progress__name"></span></div>'
    + '<div class="fs-progress__track" aria-hidden="true"><span class="fs-progress__fill"></span></div>';
  box.insertBefore(progress, box.firstChild);
  var nameEl = progress.querySelector('.fs-progress__name');
  var fillEl = progress.querySelector('.fs-progress__fill');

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
    window.requestAnimationFrame(function () { queued = false; drawProgress(); });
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

  /* ---- Ctrl+` fills what is on screen, for testing ------------------------------------ */
  // The owner's test shortcut (not shown anywhere): every question visible right now that has no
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
  document.addEventListener('keydown', function (e) {
    if (!e.ctrlKey || e.altKey || e.metaKey || !(e.code === 'Backquote' || e.key === '`')) return;
    e.preventDefault();
    var n = fillVisibleMaximum();
    toast(n ? 'Test fill: ' + n + ' answer' + (n === 1 ? '' : 's') + ' on this step' : 'Test fill: nothing left to fill here');
  });

  /* ---- Ctrl+. fills the whole interview the widest way, for testing ------------------- */
  // The owner's other test shortcut (not shown anywhere). Ctrl+` answers the step on screen;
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
        toast(typeof n === 'number' ? 'Test fill: whole interview, ' + n + ' answers' : 'Test fill: the whole-interview fill failed');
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
  // Its link is the form's category page. Someone who came here from another page of this site
  // (the home page's grid, the forms page, the category page) goes back to exactly that page
  // instead, where they were on it.
  var back = document.querySelector('.fs-interview-back');
  if (back) {
    back.addEventListener('click', function (e) {
      var ref = null;
      try { ref = document.referrer ? new URL(document.referrer) : null; } catch (err) { ref = null; }
      if (!ref || ref.origin !== location.origin || ref.pathname === location.pathname || window.history.length < 2) return;
      e.preventDefault();
      window.history.back();
    });
  }

  /* ---- Leaving with answers ------------------------------------------------------------ */
  // The answers live only in this page: a reload, Back, or closing the tab loses them (the
  // interviews keep no draft; checked November 20, 2026). Once the filer has typed or chosen an
  // answer, the browser asks before the page goes. Only the filer's own input counts (isTrusted):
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
  window.addEventListener('beforeunload', function (e) {
    if (!answered) return;
    e.preventDefault();
    e.returnValue = '';
  });
  // Quick exit (the safety interviews) must leave at once: "Leave site?" would hold a person in
  // danger on the page. This capture listener runs before the link's own onclick.
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t && t.closest && t.closest('.fs-quick-exit')) answered = false;
  }, true);

  /* ---- What happens to the answers ----------------------------------------------------- */
  var note = document.createElement('p');
  note.className = 'fs-interview-note';
  note.innerHTML = '<svg aria-hidden="true"><use href="#i-lock"/></svg>'
    + '<span>Your answers are used only to fill in your forms. FormStar never sells or shares your data.</span>';
  box.parentNode.insertBefore(note, box.nextSibling);
})();
