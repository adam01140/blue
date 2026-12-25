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

  /* ---- What the papers print ------------------------------------------------------------------ */
  // Three things the fill engine was sent wrong on every interview (persona reviews R3 and R4, December 2, 2026):
  //   - Money: "12500" or "12,500" where the Judicial Council's own fillable forms print "12,500.00"
  //     (num{zz,zzz,zz9.99} on SC-100, FL-150, FW-001, SC-220). Each amount a court form's money box gets is
  //     written that way; a percent, hours or an interest rate is not money; words are left as written.
  //   - A typed "$": SC-108's "Change to" printed "4,850" for "$4,850". A box the person types words into keeps
  //     what they typed; only a box the page writes as money drops its "$" (the paper prints its own).
  //   - A paper signed later in front of a notary, a judge or witnesses (EJ-100 and the others in
  //     /js/signed-later.js) printed today's date beside the signature. Its dates are left blank to write in.
  // The generator does this itself on pages built since (generate.js, fwPrintedValues: the same code, between the
  // PRINTED-VALUES markers); this does it on pages built before. The list of papers signed later is the site's,
  // /js/signed-later.js, on every page. Tested by tools/tests/printed-values.test.js.
  /* PRINTED-VALUES-FIX:START (tests/printed-values.test.js --without-fix cuts from here to the END line) */
  (function printedValues() {
    var state = window.__fwPrintedValues = { listLoaded: false, ownCode: false, posts: [] };
    var listReady = new Promise(function (done) {
      var s = document.createElement('script');
      s.src = '/js/signed-later.js';
      s.onload = function () { state.listLoaded = !!window.fwSignedLater; done(); };
      s.onerror = function () { done(); };
      document.head.appendChild(s);
      setTimeout(done, 5000);
    });
    if (typeof window.fwPrintedValues === 'function' && typeof window.fwTypedFreeText === 'function') { state.ownCode = true; return; }

    /* PRINTED-VALUES:START. The same code in tools/FormWiz GUI/generate.js and website/public/js/interview.js
       (tests/printed-values.test.js checks they match): what a paper prints, on the way to the fill engine.
       generate.js carries it inside a template literal, so it has no backslash, backtick or dollar-brace. */
    // An amount as the Judicial Council's own fillable forms print a money box (num{zz,zzz,zz9.99}): "12,500.00",
    // "6,482.19", "0.50". The money boxes printed "12500" for a number box and "12,500" for a currency one (R3, R4
    // persona reviews, December 2, 2026). Anything that isn't a plain amount is left as the person wrote it.
    function fwAmountAsPrinted(text) {
      var t = String(text == null ? '' : text).trim();
      var negative = t.charAt(0) === '-';
      if (negative) t = t.slice(1).trim();
      if (t.charAt(0) === '$') t = t.slice(1).trim();
      var digits = function (s) {
        for (var i = 0; i < s.length; i++) { if (s.charAt(i) < '0' || s.charAt(i) > '9') return false; }
        return true;
      };
      var point = t.indexOf('.');
      var whole = point === -1 ? t : t.slice(0, point);
      var cents = point === -1 ? '' : t.slice(point + 1);
      if (!digits(cents) || cents.length > 2) return text;
      if (whole.indexOf(',') !== -1) {
        var groups = whole.split(',');
        for (var g = 0; g < groups.length; g++) {
          var size = groups[g].length;
          if (!digits(groups[g]) || (g === 0 ? (size < 1 || size > 3) : size !== 3)) return text;
        }
        whole = groups.join('');
      }
      if (!digits(whole) || (!whole && !cents)) return text;
      while (whole.length > 1 && whole.charAt(0) === '0') whole = whole.slice(1);
      if (!whole) whole = '0';
      var out = '';
      while (whole.length > 3) { out = ',' + whole.slice(-3) + out; whole = whole.slice(0, -3); }
      out = whole + out + '.' + (cents + '00').slice(0, 2);
      return (negative && out !== '0.00' ? '-' : '') + out;
    }
    // The form a PDF is, by its code in the interview's list of forms ("EJ-100"; "DE-131 (first codicil)" is DE-131).
    function fwFormOfPdf(pdfName) {
      var file = String(pdfName || '').split('?')[0].split('/').pop().toLowerCase();
      if (file && file.slice(-4) !== '.pdf') file += '.pdf';
      var forms = (typeof window !== 'undefined' && Array.isArray(window.__PROJECT_FORMS__)) ? window.__PROJECT_FORMS__ : [];
      for (var i = 0; i < forms.length; i++) {
        if (forms[i] && String(forms[i].pdfFile || '').toLowerCase() === file) return String(forms[i].name || '').split(' ')[0].toUpperCase();
      }
      return '';
    }
    // A Judicial Council form: two to five letters, a dash and the number (EJ-100, PLD-C-010, ADOPT-200). Not a
    // federal one (W-4, I-912, N-400: one letter), the state's BCIA 8016, or FormStar's own trust papers (FS-).
    function fwIsCourtForm(code) {
      var c = String(code || '');
      var dash = c.indexOf('-');
      if (c.indexOf('FS-') === 0 || dash < 2 || dash > 5) return false;
      for (var i = 0; i < dash; i++) { if (c.charAt(i) < 'A' || c.charAt(i) > 'Z') return false; }
      return true;
    }
    // Words that make a number box something other than money: a percent, hours, an interest rate.
    function fwNotMoneyWords(text) {
      var w = String(text || '').toLowerCase().split(/[^a-z%]+/);
      for (var i = 0; i < w.length; i++) {
        if (w[i] === 'percent' || w[i] === 'percentage' || w[i] === 'pct' || w[i].indexOf('%') !== -1 || w[i] === 'hours') return true;
        if (w[i] === 'rate' && (w[i - 1] === 'interest' || w[i - 1] === 'annual' || (w[i + 1] === 'of' && w[i + 2] === 'interest'))) return true;
      }
      return false;
    }
    function fwBoxNamed(name) {
      var el = document.getElementById(name);
      if (el) return el;
      var named = document.getElementsByName(name);
      return named && named.length ? named[0] : null;
    }
    // What the page says a box is for: its own label, and the question's words when it's the question's only box.
    function fwBoxWords(el) {
      var words = String(el.getAttribute('placeholder') || '') + ' ' + String(el.getAttribute('aria-label') || '');
      var q = el.closest ? el.closest('.question-container') : null;
      if (q && !el.classList.contains('address-input')) {
        var t = q.querySelector('.question-text');
        if (t) words += ' ' + t.textContent;
      }
      return words;
    }
    // Whether a posted box holds an amount of money: a box the page writes as money (it shows a "$"), a number box
    // that takes cents for an amount, a total the page adds up or works out, or a copy of one of those.
    function fwIsMoneyBox(name, page, depth) {
      depth = depth || 0;
      if (!name || depth > 4) return false;
      if (Object.prototype.hasOwnProperty.call(page.money, name)) return page.money[name];
      page.money[name] = false;
      var yes = false;
      var el = fwBoxNamed(name);
      var rule = page.rules[name];
      var link = page.links[name];
      if (el && el.tagName === 'INPUT' && String(el.getAttribute('oninput') || '').indexOf('formatCurrencyInput') !== -1) yes = true;
      else if (el && el.tagName === 'INPUT' && el.type === 'number') {
        yes = String(el.getAttribute('step') || '') === '0.01' && !fwNotMoneyWords(fwBoxWords(el) + ' ' + name.split('_').join(' '));
      } else if (rule) {
        if (Array.isArray(rule.sumOf) || (rule.differenceOf && rule.differenceOf.from)) yes = true;
        else if (rule.formula) {
          var r = null;
          try { r = (!rule.formula.plain && typeof fwFormulaResult === 'function') ? fwFormulaResult(rule) : null; } catch (e) { r = null; }
          yes = !!(r && typeof r.value === 'number');
        } else {
          var copy = rule.joinFields || rule.joinWhenTicked || null;
          var from = copy && Array.isArray(copy.fields) ? copy.fields : [];
          yes = from.length === 1 && fwIsMoneyBox(from[0], page, depth + 1);
        }
      } else if (link) {
        var sources = (link.fields || []).filter(function (f) { return f && f !== 'current_date'; });
        yes = sources.length > 0 && (link.join == null || sources.length === 1)
          && sources.every(function (f) { return fwIsMoneyBox(f, page, depth + 1); });
      }
      page.money[name] = yes;
      return yes;
    }
    // A box the person types words into keeps what they typed, a "$" too: SC-108's "Change to" printed "4,850" for
    // "$4,850" (R4 persona review). Only a box the page writes as money drops its "$" (the paper prints its own).
    function fwTypedFreeText(name) {
      var el = fwBoxNamed(name);
      if (!el || el.readOnly || !el.closest || !el.closest('.question-container')) return false;
      if (el.tagName === 'TEXTAREA') return true;
      var type = String(el.getAttribute('type') || 'text').toLowerCase();
      return el.tagName === 'INPUT' && (type === 'text' || type === 'search')
        && String(el.getAttribute('oninput') || '').indexOf('formatCurrencyInput') === -1;
    }
    // A packet whose papers are all dated by hand: an entry with "wholePacket": true, on a form only that packet makes
    // (ADOPT-203). Every paper the page makes then leaves its dates blank, not only the one the entry names (owner's
    // decision after the outside review of ADOPT-203, December 10, 2026). Otherwise the paper's own entry, if any.
    function fwSignedLaterEntry(all, code) {
      if (!all) return null;
      if (code && all[code]) return all[code];
      var forms = (typeof window !== 'undefined' && Array.isArray(window.__PROJECT_FORMS__)) ? window.__PROJECT_FORMS__ : [];
      for (var i = 0; i < forms.length; i++) {
        var c = String((forms[i] && forms[i].name) || '').split(' ')[0].toUpperCase();
        if (c && all[c] && all[c].wholePacket) return all[c];
      }
      return null;
    }
    // The date beside a signature on a paper signed later in front of a notary, a judge or witnesses
    // (fwSignedLater, from signed-later.js) is left blank to write in that day: every box the page fills from today
    // on that paper, other than a length of time worked out from today (an age), and any box the entry names.
    function fwSignedLaterBlanks(fd, code, page) {
      var all = (typeof window !== 'undefined' && window.fwSignedLater) || null;
      var entry = fwSignedLaterEntry(all, code);
      var blank = [];
      if (!entry) return blank;
      var fromToday = (typeof fwDateDerivedIds === 'function') ? fwDateDerivedIds() : { current_date: true };
      var named = Array.isArray(entry.fields) ? entry.fields : [];
      page.keys.forEach(function (k) {
        var rule = page.rules[k];
        var elapsed = !!(rule && rule.timeBetween);
        if (named.indexOf(k) !== -1 || (fromToday[k] === true && !elapsed)) { fd.delete(k); blank.push(k); }
      });
      return blank;
    }
    // A block's entries past the rows its paper prints go on a page the form draws (__attachment, MC-025): their
    // amounts the same way, with a "$" in front, since that page has no "$" of its own beside them.
    function fwPrintedAttachment(fd, page, done) {
      var spec = null;
      try { spec = fd.has('__attachment') ? JSON.parse(String(fd.get('__attachment'))) : null; } catch (e) { spec = null; }
      if (!spec || !Array.isArray(spec.entries) || typeof attachmentPageList !== 'function' || typeof entryFieldId !== 'function') return;
      // Only in a court packet: federal and FormStar papers keep their own style.
      var forms = (typeof window !== 'undefined' && Array.isArray(window.__PROJECT_FORMS__)) ? window.__PROJECT_FORMS__ : [];
      if (!forms.some(function (f) { return f && fwIsCourtForm(String(f.name || '').split(' ')[0].toUpperCase()); })) return;
      var att = attachmentPageList().filter(function (a) { return a && a.name === spec.name; })[0];
      if (!att || !Array.isArray(att.fields)) return;
      var changed = false;
      spec.entries.forEach(function (entry) {
        (entry.values || []).forEach(function (v, i) {
          var f = att.fields[i];
          if (!f || !f.nodeId || !v || typeof v.value !== 'string' || !v.value) return;
          var id = entryFieldId(f.nodeId, entry.number);
          if (!fwIsMoneyBox(id, page, 0)) return;
          var printed = fwAmountAsPrinted(v.value);
          if (printed === v.value) return;
          if (printed.charAt(0) === '-') printed = '-$' + printed.slice(1); else printed = '$' + printed;
          if (printed === v.value) return;
          done.money.push([id, v.value, printed]);
          v.value = printed;
          changed = true;
        });
      });
      if (changed) fd.set('__attachment', JSON.stringify(spec));
    }
    // What one PDF's post carries, as its paper prints it. Called with the FormData just before it's posted; says
    // what it changed (each amount as [box, as sent, as printed]) and the boxes it left blank.
    function fwPrintedValues(fd, pdfName) {
      var done = { form: '', money: [], blank: [] };
      if (!fd || typeof fd.forEach !== 'function' || typeof fd.getAll !== 'function') return done;
      var page = { keys: [], money: {}, rules: {}, links: {} };
      var seen = {};
      fd.forEach(function (v, k) { if (!seen[k]) { seen[k] = true; page.keys.push(k); } });
      var rules = (typeof computedFields !== 'undefined' && Array.isArray(computedFields)) ? computedFields : [];
      rules.forEach(function (r) { if (r && r.nameId && !page.rules[r.nameId]) page.rules[r.nameId] = r; });
      var links = (typeof linkedFields !== 'undefined' && Array.isArray(linkedFields)) ? linkedFields : [];
      links.forEach(function (l) { if (l && l.linkedFieldId && !page.links[l.linkedFieldId]) page.links[l.linkedFieldId] = l; });
      done.form = fwFormOfPdf(pdfName);
      done.blank = fwSignedLaterBlanks(fd, done.form, page);
      fwPrintedAttachment(fd, page, done);
      if (!fwIsCourtForm(done.form)) return done;
      page.keys.forEach(function (k) {
        if (k.indexOf('__') === 0 || done.blank.indexOf(k) !== -1 || !fwIsMoneyBox(k, page, 0)) return;
        var was = fd.getAll(k);
        var now = was.map(function (v) { return typeof v === 'string' ? fwAmountAsPrinted(v) : v; });
        if (now.every(function (v, i) { return v === was[i]; })) return;
        fd.delete(k);
        now.forEach(function (v) { fd.append(k, v); });
        done.money.push([k, was[0], now[0]]);
      });
      return done;
    }
    /* PRINTED-VALUES:END */

    state.printed = fwPrintedValues;   // for the money gate (pipeline-money.js reads what a box would send)
    var named = window.pdfValueForNamedField;
    var plain = window.pdfValueForField;
    var keepTyped = false;
    if (typeof named === 'function' && typeof plain === 'function') {
      window.pdfValueForField = function (value) {
        if (keepTyped) return value == null ? '' : String(value);
        return plain.apply(this, arguments);
      };
      window.pdfValueForNamedField = function (name) {
        keepTyped = fwTypedFreeText(name);
        try { return named.apply(this, arguments); } finally { keepTyped = false; }
      };
    }
    var pageFetch = window.fetch;
    if (typeof pageFetch !== 'function') return;
    window.fetch = function (input, init) {
      var self = this;
      var args = arguments;
      var url = null;
      try { url = new URL(typeof input === 'string' ? input : (input && input.url) || '', location.href); } catch (err) { url = null; }
      if (!url || url.origin !== location.origin || !/(^|\/)edit_pdf$/.test(url.pathname) || !init || !(init.body instanceof FormData)) {
        return pageFetch.apply(self, args);
      }
      return listReady.then(function () {
        try {
          var done = fwPrintedValues(init.body, url.searchParams.get('pdf') || '');
          if (state.posts.length < 200) state.posts.push(done);
        } catch (err) { /* sent as it was */ }
        return pageFetch.apply(self, args);
      });
    };
  })();
  /* PRINTED-VALUES-FIX:END */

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
  // Where the arrow at 0% leaves to, opened straight: the page the head's Back goes to, named by its crumb ("Back to
  // Court fee waivers"). The head link itself says only "Back" since December 24, 2026, and the old words dropped the
  // name: "Back to " with nothing after it, read out by screen readers on www.form-star.com (found December 25).
  function leaveName() {
    var own = (headBack.textContent || '').replace(/^\s*Back( to)?\s*/i, '').trim();
    if (own) return 'Back to ' + own;
    var to = headBack.getAttribute('href');
    var crumb = to && Array.prototype.find.call(document.querySelectorAll('.fs-crumbs a[href]'), function (a) { return a.getAttribute('href') === to; });
    var name = crumb && (crumb.textContent || '').trim();
    return name ? 'Back to ' + name : 'Back';
  }
  function drawBack() {
    var finish = finishShowing();
    var out = !finish && atStart() && !!headBack;
    var can = finish ? typeof window.backFromThankYou === 'function' : (out || !!pageBack());
    var label = out ? (cameFromHere() ? 'Back to the page you came from' : leaveName())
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

  /* ---- The court's mailing address may stay empty ----------------------------------------------- */
  // A page no progress-bar group lists - one added or renamed after the groups were drawn (FL-300's
  // "Who Will Be Served", found by the family helper, December 8, 2026) - lit step 1 of the bar, as if
  // the filer had gone back to the first form. It belongs with the page before it, and pages before any
  // listed page with the first listed one after them. The generator does this on pages built since
  // (generate.js sectionNumberToGroupMap); this does it on pages built before.
  // Tested by tools/tests/page-groups.test.js.
  (function pagesInNoGroup() {
    var map = window.sectionNumberToGroupMap;
    if (!map || !window.groupToSectionMap) return;
    var nums = Array.prototype.map.call(document.querySelectorAll('.section[id^="section"]'), function (el) {
      return Number(el.id.replace(/^section/, ''));
    }).filter(function (n) { return n > 0; }).sort(function (a, b) { return a - b; });
    var before;
    nums.forEach(function (n) { if (map[n]) before = map[n]; else if (before) map[n] = before; });
    var after;
    nums.slice().reverse().forEach(function (n) { if (map[n]) after = map[n]; else if (after) map[n] = after; });
  })();

  // Most courthouses have no mailing address apart from their street address (84 of the 98 that hear
  // evictions), so the court lookup leaves that box empty, and an empty box held Next: a tenant in
  // Monterey or Los Angeles could not get past the court's address without typing something there
  // (persona review, December 2, 2026). The generator marks it optional on pages built since
  // (generate.js fwCourtLookupRuntime, mailingOptional); this does the same on pages built before.
  // Tested by tools/tests/court-lookup.test.js.
  (function courtMailingOptional() {
    var lookups = (typeof courtLookups !== 'undefined' && Array.isArray(courtLookups)) ? courtLookups : [];
    lookups.forEach(function (cfg) {
      var m = cfg && cfg.mailing ? document.getElementById(cfg.mailing) : null;
      if (!m || m.getAttribute('data-optional') === '1') return;
      m.setAttribute('data-optional', '1');
      if (m.placeholder && m.placeholder.indexOf('(optional)') === -1) m.placeholder += ' (optional)';
    });
  })();

  /* ---- The courthouses: the site's current list, not the one the page was built with ------------- */
  // An interview copies the courthouse list into its page when it is built (generate.js
  // fwCourthousesFor), so a correction reached a page only when the interview was rebuilt. The list was
  // checked again against every court's own site on December 2, 2026 (25 corrections, among them San
  // Bernardino's restraining orders, Los Angeles and San Diego probate, and gun violence and elder
  // abuse courthouses some counties had none for). A lookup for several kinds of case had also filled
  // in the first kind's courthouse: Orange County elder abuse papers printed Lamoreaux (it is Costa
  // Mesa), Sacramento small claims judgments the civil courthouse (it is Carol Miller).
  // So the page loads the site's copy, /js/courthouses.js (tools/build-courthouses.js writes it with
  // the tools copy), and puts it in place of its own, in the shape generate.js gives a page. The page's
  // lookup reads its list each time a county is chosen, so changing the list's contents is enough. A page
  // built before the fix still takes the first kind's default (that code is inside
  // fwCourtLookupRuntime, out of reach), so for a lookup of several kinds its list keeps a default only
  // where every kind has the same one, which is what the fixed generator does. Only a page whose lookup
  // code is one of the two known versions is changed; any other is left as it is. A county already
  // chosen when the list arrives is filled in again. Tested by tools/tests/courthouse-pages.test.js.
  (function courthousesFromSite() {
    var lookups = (typeof courtLookups !== 'undefined' && Array.isArray(courtLookups)) ? courtLookups : [];
    if (!lookups.length) return;
    var state = window.__fwCourthousesFromSite = { applied: false, reason: '' };
    var table = (typeof fwCourthouses !== 'undefined' && fwCourthouses && typeof fwCourthouses === 'object') ? fwCourthouses : null;
    var code = typeof fwCourtLookupRuntime === 'function' ? String(fwCourtLookupRuntime) : '';
    var readsTable = code.indexOf("var data = (typeof fwCourthouses !== 'undefined' && fwCourthouses) ? fwCourthouses : {};") !== -1;
    var firstKind = code.indexOf('want.some(function (t) { chosen = (c.defaults || {})[t] || null; return !!chosen; });') !== -1;
    var allAgree = code.indexOf('var picks = want.map(function (t) { return (c.defaults || {})[t] || null; });') !== -1;
    if (!table || !readsTable || firstKind === allAgree) { state.reason = 'not a court lookup this knows'; return; }
    state.version = firstKind ? 'first-kind default (before December 2, 2026)' : 'defaults all kinds agree on';
    var typesOf = function (l) { return Array.isArray(l && l.types) ? l.types : []; };
    // The defaults rule is applied only where every lookup on the page asks for the same kinds (all do).
    var sameKinds = lookups.every(function (l) { return typesOf(l).join() === typesOf(lookups[0]).join(); });
    function forPage(all) {
      var any = false;
      var kinds = {};
      lookups.forEach(function (l) {
        if (!typesOf(l).length) any = true;
        typesOf(l).forEach(function (x) { kinds[x] = true; });
      });
      var out = {};
      Object.keys(all).sort().forEach(function (county) {
        var c = all[county] || {};
        var list = (c.courthouses || []).filter(function (h) {
          return any || (h.caseTypes || []).some(function (x) { return kinds[x]; });
        });
        if (!list.length) list = (c.courthouses || []).slice();
        list = list.map(function (h) {
          return { name: h.name, street: h.street, city: h.city, zip: h.zip, mailing: h.mailing || '',
            types: (h.caseTypes || []).filter(function (x) { return any || kinds[x]; }) };
        });
        var defaults = {};
        Object.keys(c.defaults || {}).forEach(function (t) { if (any || kinds[t]) defaults[t] = c.defaults[t]; });
        var several = typesOf(lookups[0]);
        if (firstKind && sameKinds && several.length > 1) {
          var agree = several.every(function (t) { return defaults[t] && defaults[t] === defaults[several[0]]; });
          if (!agree) several.forEach(function (t) { delete defaults[t]; });
        }
        out[county] = { courthouses: list, defaults: defaults };
      });
      return out;
    }
    function apply() {
      var all = window.fwCourthouseData;
      var counties = all && typeof all === 'object' ? Object.keys(all) : [];
      var whole = counties.length === 58 && counties.every(function (k) { return Array.isArray(all[k].courthouses) && all[k].courthouses.length; });
      if (!whole) { state.reason = '/js/courthouses.js is not the list of 58 counties'; return; }
      var fresh = forPage(all);
      Object.keys(table).forEach(function (k) { delete table[k]; });
      Object.keys(fresh).forEach(function (k) { table[k] = fresh[k]; });
      state.applied = true;
      lookups.forEach(function (cfg) {
        var sel = cfg && document.getElementById(cfg.county);
        if (sel && sel.getAttribute('data-fw-court-lookup') && String(sel.value || '').trim()) sel.dispatchEvent(new Event('change', { bubbles: true }));
      });
    }
    var s = document.createElement('script');
    s.src = '/js/courthouses.js';
    s.onload = function () { try { apply(); } catch (e) { state.reason = 'not applied: ' + e.message; } };
    s.onerror = function () { state.reason = '/js/courthouses.js did not load'; };
    document.head.appendChild(s);
  })();

  /* ---- A county whose court names no courthouse for these cases ------------------------------- */
  // Where a county's court says nowhere which courthouse takes a kind of case (Riverside's names none for gun
  // violence restraining orders: its pages and its Where to File order list only eSubmit, checked December 23,
  // 2026), the lookup offers every courthouse of the county. Its note then said "more than one courthouse that
  // could take this case", which reads as if the court had said so. The list it is given marks the case: no
  // courthouse on it carries one of the lookup's kinds (generate.js fwCourthousesFor, courthousesFromSite above).
  // Then the note says so, and points to the courthouse on the filer's papers. Runs after the page's own
  // county listener, on every change (the site list's refill sends one too). Tested by
  // tools/tests/courthouse-pages.test.js ("names no courthouse").
  (function courtNamesNone() {
    var lookups = (typeof courtLookups !== 'undefined' && Array.isArray(courtLookups)) ? courtLookups : [];
    if (!lookups.length) return;
    function table() { return (typeof fwCourthouses !== 'undefined' && fwCourthouses && typeof fwCourthouses === 'object') ? fwCourthouses : {}; }
    function namesNone(county) {
      var list = ((table()[county] || {}).courthouses) || [];
      return list.length > 1 && list.every(function (h) { return !(h.types || []).length; });
    }
    function mark(cfg) {
      var sel = cfg && document.getElementById(cfg.county);
      var first = cfg && document.getElementById(cfg.street);
      var host = first && first.closest('.question-container');
      var note = host && host.querySelector('.fw-courthouse__note');
      var county = String((sel || {}).value || '').trim();
      if (!note) return;
      if (!county || !namesNone(county)) { note.removeAttribute('data-names-none'); return; }
      note.textContent = county + ' County’s court doesn’t say which of its courthouses takes this kind of case. Choose the courthouse named on your court papers. If you have none yet, ask the court clerk. The address fills in below.';
      note.setAttribute('data-names-none', '1');
    }
    lookups.forEach(function (cfg) {
      var sel = cfg && document.getElementById(cfg.county);
      if (sel) sel.addEventListener('change', function () { setTimeout(function () { mark(cfg); }, 0); });
    });
    setTimeout(function () { lookups.forEach(mark); }, 0);
    window.__fwCourtNamesNone = namesNone;
  })();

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

  /* ---- A stop speaks before the questions after it -------------------------------------- */
  // A stop answer usually leads on to the questions after it as well (a stop is heard on Next, and
  // 263 stop answers lead on), and on the section page Next stays disabled until every question
  // showing is answered. So a small-claims filer who answered No to "Can the court papers be given
  // to the person or business you are suing in California?" had to say whether the defendant is a
  // corporation before Next told them they could not go on, and pressing it only pointed at that
  // question (SC-100, civil helper, December 8, 2026). Now a press on that Next first asks whether
  // an answer already given on the page is a stop, and if it is, shows it, as Next does once the
  // page is complete (generate.js validateAndProceed): each question's own stop (alertLogics), then
  // the rules about several answers (alertRules), but only a rule whose every condition is an
  // answer given ("is", "answered"); one that would hold because something is still empty ("isNot",
  // "notAnswered") waits for the page to be complete, as before. The question-at-a-time page needs
  // none of this: its Next waits only on the question showing, and a stop answer is an answer.
  // Tested by tools/tests/section-next.test.js.
  function answerGiven(input) {
    if (input.type === 'checkbox' || input.type === 'radio') return input.checked;
    return String(input.value || '').trim() !== '';
  }
  function stopOnPage(section) {
    if (window.__FORM_QUESTION_STYLE__ !== 'section') return false;
    var asked = Array.prototype.slice.call(section.querySelectorAll('.question-container'))
      .filter(function (q) { return !q.classList.contains('hidden'); });
    if (typeof window.checkAlertLogic === 'function') {
      for (var i = 0; i < asked.length; i++) {
        var input = asked[i].querySelector('input, select, textarea');
        if (input && answerGiven(input) && window.checkAlertLogic(input)) return true;
      }
    }
    var rules = (typeof alertRules !== 'undefined' && alertRules) ? alertRules : (window.alertRules || []);
    if (!rules.length || typeof window.alertConditionHolds !== 'function' || typeof window.alertRuleTouches !== 'function'
      || typeof window.showAlert !== 'function') return false;
    for (var j = 0; j < rules.length; j++) {
      var rule = rules[j];
      var conditions = (rule && rule.conditions) || [];
      if (!conditions.length || !rule.message) continue;
      // "is not" counts only for a question the filer has answered: an empty question "is not" every
      // answer, and a stop would go off before it was asked. FL-260's "None of these describe us"
      // stop (None ticked AND none of the four reasons ticked) is one such rule (December 8, 2026).
      if (!conditions.every(function (c) {
        if (!c.op || c.op === 'is' || c.op === 'answered') return true;
        return c.op === 'isNot' && typeof window.alertQuestionAnswers === 'function'
          && window.alertQuestionAnswers(c.questionId).length > 0;
      })) continue;
      if (!window.alertRuleTouches(rule, section)) continue;
      if (!conditions.every(function (c) { return !!document.getElementById('question-container-' + c.questionId); })) continue;
      var held = conditions.map(window.alertConditionHolds);
      if (rule.mode === 'any' ? held.some(Boolean) : held.every(Boolean)) {
        window.showAlert(rule.message);
        return true;
      }
    }
    return false;
  }

  /* ---- The section page points at what holds Next ---------------------------------------- */
  // Next goes by one check (the generator's isQuestionAnswered: every box showing in the question
  // filled, a ZIP of 5 digits, a phone number of 10) and the section page's pointing-out by another
  // (validateQuestion), which judged a question by its first kind of box: a court's address, which
  // holds a State dropdown, was checked as a dropdown. With the street address empty, Next stayed
  // disabled and a press pointed at nothing (EJ-001, Fresno chosen; civil helper, December 8, 2026).
  // Pages built since have the section check go by Next's own (generate.js, fwQuestionAnswered); on
  // a page built before, a question its own check passes is still pointed out when a box Next waits
  // on is empty or short. On both, the message says which box and what it needs (a short ZIP or
  // phone number is named as that), and only that box turns red, not every box of the question
  // (css/formstar-interview.css .fs-one-box). Tested by tools/tests/section-next.test.js.
  function boxNextWaitsOn(el) {
    if (!el || el.disabled || el.type === 'hidden' || el.closest('.hidden') || el.closest('[data-optional]')) return false;
    for (var n = el; n && n !== document.body; n = n.parentElement) {
      if (window.getComputedStyle(n).display === 'none') return false;
    }
    return el.offsetParent !== null;
  }
  var TYPED = ['text', 'email', 'tel', 'url', 'number', 'date', 'time', 'datetime-local'];
  function boxName(el) {
    var label = el.labels && el.labels[0] ? el.labels[0].textContent : (el.getAttribute('placeholder') || '');
    return String(label).replace(/\(optional\)/i, '').replace(/[:*]/g, '').trim().toLowerCase();
  }
  // The first box Next waits on that is empty or short, and what to tell the filer about it. In a question of
  // several boxes the message names the box ("Fill in the street address."), and only that box is marked.
  function whatHoldsNext(container) {
    var boxes = Array.prototype.slice.call(container.querySelectorAll('select, textarea, input')).filter(function (el) {
      var typed = el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && TYPED.indexOf((el.type || '').toLowerCase()) !== -1);
      return (el.tagName === 'SELECT' || typed) && boxNextWaitsOn(el);
    });
    for (var i = 0; i < boxes.length; i++) {
      var el = boxes[i];
      var value = String(el.value || '').trim();
      var name = boxes.length > 1 ? boxName(el) : '';
      if (!value) {
        return { el: el, why: name ? (el.tagName === 'SELECT' ? 'Choose the ' : 'Fill in the ') + name + '.' : 'This field is required.' };
      }
      if (el.tagName === 'SELECT') continue;
      var id = (el.id || el.name || '').toLowerCase();
      var digits = value.replace(/[^0-9]/g, '').length;
      if (id.indexOf('_zip') !== -1 && digits !== 5) return { el: el, why: 'Enter the 5-digit ZIP code.' };
      if ((id.indexOf('_phone_number') !== -1 || id.indexOf('phone_number_') !== -1) && digits !== 10) {
        return { el: el, why: 'Enter all 10 digits of the phone number.' };
      }
    }
    return null;
  }
  function clearBoxMark(container) {
    container.classList.remove('fs-one-box');
    Array.prototype.forEach.call(container.querySelectorAll('.fs-box-missing'), function (el) { el.classList.remove('fs-box-missing'); });
  }
  if (typeof window.validateQuestion === 'function') {
    var pageValidateQuestion = window.validateQuestion;
    window.validateQuestion = function (container) {
      var ok = pageValidateQuestion.apply(this, arguments);
      if (!container || !container.classList) return ok;
      clearBoxMark(container);
      if (container.getAttribute('data-optional') === '1') return ok;
      if (ok && typeof window.fwQuestionAnswered === 'function') return ok;
      var hold = whatHoldsNext(container);
      if (!hold) return ok;
      var section = container.closest('.section');
      var revealed = container.getAttribute('data-touched') === '1'
        || (section && section.getAttribute('data-show-errors') === '1');
      if (revealed) {
        container.classList.add('form-field-required', 'fs-one-box');
        hold.el.classList.add('fs-box-missing');
        if (typeof window.showValidationError === 'function') window.showValidationError(container, hold.why);
      }
      return false;
    };
  }

  /* ---- Test numbers in the developers' sample fill ------------------------------------- */
  // The developer fill buttons (fill the longest path, "Max path") type a sample value into every box. Pages built
  // before December 23, 2026 typed 123-45-6789 into an SSN box and 12-3456789 (a prefix the IRS assigns, Andover)
  // into an EIN box; FormStar types test numbers only. generate.js getSampleFillValue now gives 123-00-6789 (00 as the
  // 4th and 5th digits: the only SSNs the IRS takes for testing, Publication 1436) and 07-1234567 (a prefix the IRS
  // never assigns); here the pages built before it give the same. Tested by tools/tests/taxpayer-numbers.test.js.
  if (typeof window.getSampleFillValue === 'function' && !window.getSampleFillValue.fwTestNumbers) {
    var pageSample = window.getSampleFillValue;
    var testSample = function (el) {
      var v = pageSample.apply(this, arguments);
      return v === '123-45-6789' ? '123-00-6789' : v === '12-3456789' ? '07-1234567' : v;
    };
    testSample.fwTestNumbers = true;
    window.getSampleFillValue = testSample;
  }

  /* ---- Next answers for the page in front of the filer -------------------------------- */
  // Each page's Next is worked out by its own controller (the generator's questionNavControllers), which counts a box
  // on a page that is not on screen as nothing to wait on, and only its own Next and Back worked it out again on
  // arrival. Answers kept in this browser come back on the page the person left (restoreDraft, below, shows it with
  // navigateSection), and that page kept the Next it had while out of sight: on the Request for Interpreter's
  // third-witness page, its court date not yet typed, Next was ready, and a press went on past the date, because the
  // page then moved on anyway under its own "Please Complete All Questions" (December 22, 2026). Pages built since do
  // both of these themselves (generate.js marks navigateSection.fwNextAnswersPage); on pages built before:
  //   - every page shown works its Next out again;
  //   - a press on Next whose page check fails keeps the filer on the page (the last page's Next, which finishes the
  //     form, too), with the first question Next waits on in front of them (one question at a time: the only one drawn).
  // Tested by tools/tests/section-next.test.js ("kept answers").
  function nextAnswersShownPage(toUnanswered) {
    var sec = form.querySelector('.section.active');
    var controller = sec && window.questionNavControllers && window.questionNavControllers[sec.id];
    if (typeof controller !== 'function') return;
    var at;
    if (toUnanswered && typeof window.fwQuestionAnswered === 'function') {
      var items = sec.querySelectorAll('.question-container.question-item');
      for (var i = 0; i < items.length; i++) {
        if (!items[i].classList.contains('hidden') && !window.fwQuestionAnswered(items[i])) { at = i; break; }
      }
    }
    try { controller(at); } catch (e) { /* a page whose controller is not set up yet */ }
  }
  if (typeof window.navigateSection === 'function' && !window.navigateSection.fwNextAnswersPage
      && window.__FORM_QUESTION_STYLE__ !== 'all') {
    var pageNavigateSection = window.navigateSection;
    window.navigateSection = function (sectionNumber) {
      var out = pageNavigateSection.apply(this, arguments);
      if (sectionNumber !== 'end') nextAnswersShownPage(false);
      return out;
    };
    window.navigateSection.fwNextAnswersPage = true;
    if (typeof window.validateAndProceed === 'function') {
      var pageValidateAndProceed = window.validateAndProceed;
      window.validateAndProceed = function () {
        var result = pageValidateAndProceed.apply(this, arguments);
        if (result !== false) return result;
        // The page has said "Please Complete All Questions". 'alert' is the answer its Next stays on the page for
        // (and takes the page back off the history); false went on to the next page.
        nextAnswersShownPage(true);
        return 'alert';
      };
    }
  }
  // The last page's Next finishes the form (the generator's 'submit' Next), and finishing never asked the page's check:
  // a Next left ready with a box empty finished the form without the box. Heard before the button's own listener, on
  // every page whose generator didn't do it (navigateSection.fwFinishAnswersPage marks those that do: built later on
  // December 22, 2026; pages built earlier that day have the two parts above but not this one).
  if (typeof window.navigateSection === 'function' && !window.navigateSection.fwFinishAnswersPage
      && window.__FORM_QUESTION_STYLE__ !== 'all') {
    document.addEventListener('click', function (e) {
      var next = e.target && e.target.closest && e.target.closest('.question-next');
      if (!next || next.disabled || next.hasAttribute('disabled') || next.dataset.advanceMode !== 'submit') return;
      var section = next.closest('.section');
      if (!section || typeof window.validateCurrentSection !== 'function') return;
      if (window.validateCurrentSection(section.id.replace('section', ''), true)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (typeof window.showValidationPopup === 'function') window.showValidationPopup();
      nextAnswersShownPage(true);
    }, true);
  }

  /* ---- A press on a Next that isn't ready says why ------------------------------------- */
  // The generator keeps Next disabled until every question in the section is answered, and a
  // disabled button does nothing when pressed: someone who missed a question had no way to find it.
  // The disabled button lets the press through (css: pointer-events: none) to the bar around it;
  // here that press points out each unanswered question, as pressing Next does in the generator's
  // own check, and goes to the first.
  // Heard before the button's own listener (capture), so it reads Next as it was when pressed. Heard
  // after, it read the Next of the question the press had just moved on to, not yet answered and so
  // disabled, and marked that question "This field is required." before the person had seen it: on
  // every question-at-a-time step whose Next stayed under the pointer (the Request for Interpreter's
  // county, December 23, 2026). A press that reaches the button itself found it ready: a disabled one
  // lets presses through to the bar. Tested by tools/tests/section-next.test.js ("a ready Next").
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('.question-next')) return;
    var nav = e.target.closest && e.target.closest('.question-nav');
    if (!nav) return;
    var next = nav.querySelector('.question-next');
    if (!next || !next.disabled) return;
    var r = next.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
    var section = nav.closest('.section');
    // A stop the filer's answers already call for comes first (stopOnPage, above).
    if (section && stopOnPage(section)) return;
    if (section && typeof window.validateCurrentSection === 'function') {
      window.validateCurrentSection(section.id.replace('section', ''), true);
    }
    var missing = (section || form).querySelector('.form-field-required:not(.hidden)');
    if (missing) {
      // The box at fault, where whatHoldsNext named one: a court's address is taller than a phone's screen.
      var field = missing.querySelector('.fs-box-missing') || missing.querySelector('input:not([type="hidden"]), select, textarea');
      (missing.querySelector('.fs-box-missing') || missing).scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (field) setTimeout(function () { field.focus({ preventScroll: true }); }, 350);
    }
  }, true);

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

  /* ---- Developer tools: a developer's only --------------------------------------------- */
  // Every interview carries the generator's developer tools: the debug menu (a search of every input, Fill
  // maximum path, View and Export flowchart, Clear All), and, since the published pages are built in its test
  // mode, a right-click "Edit question" menu, a double-click that answers a question with test values (and
  // copies its details to the clipboard), and "prompt" typed outside a box. All of it reached the public
  // (independent review, December 1, 2026). Now a visitor who isn't a developer has none of it:
  //   - the debug menu is taken out of the page; it stays in memory with its buttons wired, and goes back in the
  //     moment the page learns the visitor is a developer (or a check calls showDebugMenu itself);
  //   - the generator's test mode (isTestDeployment) answers no, which turns off the right-click menus, the
  //     double-click fill, "prompt" and the saved "Edit question" words;
  //   - the test keys below (Ctrl+<, Ctrl+>, Ctrl+Shift for the menu) do nothing, and Ctrl+Shift with another
  //     key (Ctrl+Shift+Z, redo) goes to the browser instead of opening the menu;
  //   - Download Payload, on the finish screen, is removed for everyone: it posts to /api/test-payload, which only
  //     the tools server has, so on the website it could only fail.
  // A developer is a signed-in approver: js/approvals.js remembers one in this browser once the server says so,
  // and js/site.js marks the page html.fs-developer. Page functions called directly (fillMaximumPath,
  // showThankYouMessage, showDebugMenu), as the automated checks call them, work for everyone: only a visitor's
  // own keys and clicks are turned away. Tested by tools/tests/test-keys.test.js and tools/tests/content-audit.js.
  var root = document.documentElement;
  function isDeveloper() { return root.classList.contains('fs-developer'); }
  var payload = document.getElementById('downloadPayloadBtn');
  if (payload) {
    var gap = payload.nextSibling;   // the generator puts two <br> after each finish button
    for (var nb = 0; nb < 2 && gap && gap.nodeName === 'BR'; nb++) { var after = gap.nextSibling; gap.remove(); gap = after; }
    payload.remove();
  }
  // A page generated before December 2, 2026 has the menu in the page from the start; a newer one keeps it in a
  // template and puts it in the page when it is first opened (tools/FormWiz GUI/generate.js, fwMountDebugMenu), and
  // asks window.__fwDevTools whether this visitor gets the keys and the test mode.
  window.__fwDevTools = isDeveloper;
  var devMenu = document.getElementById('debugMenu');
  var devMenuHome = devMenu && devMenu.parentNode;
  function adoptMenu() { if (!devMenu) { devMenu = document.getElementById('debugMenu'); devMenuHome = devMenu && devMenu.parentNode; } }
  var pageHideMenu = typeof window.hideDebugMenu === 'function' ? window.hideDebugMenu : null;
  var pageShowMenu = typeof window.showDebugMenu === 'function' ? window.showDebugMenu : null;
  function menuOpen() { try { return typeof debugMenuVisible !== 'undefined' && debugMenuVisible === true; } catch (err) { return false; } }
  function devMenuIn() { if (devMenu && !devMenu.isConnected && devMenuHome) devMenuHome.appendChild(devMenu); }
  function devMenuOut() {
    if (!devMenu || !devMenu.isConnected) return;
    if (menuOpen() && pageHideMenu) { try { pageHideMenu(); } catch (err) { /* already shut */ } }
    devMenu.remove();
  }
  function devToolsFollow() { if (isDeveloper()) devMenuIn(); else devMenuOut(); }
  devToolsFollow();
  // Only the page's class is watched, and this never changes it, so it can't call itself.
  if (window.MutationObserver) new MutationObserver(devToolsFollow).observe(root, { attributes: true, attributeFilter: ['class'] });
  if (pageShowMenu) window.showDebugMenu = function () { devMenuIn(); var r = pageShowMenu.apply(this, arguments); adoptMenu(); return r; };
  // The page's own hideDebugMenu sets the menu's style, so it needs the menu in the page: a check that calls it
  // while the menu is out (pipeline-nav-audit.js does, after each fill) got "Cannot read properties of null
  // (reading 'style')" and failed the gate (December 2, 2026). Put it back for the call, then out again.
  if (pageHideMenu) window.hideDebugMenu = function () { devMenuIn(); var r = pageHideMenu.apply(this, arguments); adoptMenu(); if (!isDeveloper()) devMenuOut(); return r; };
  if (typeof window.isTestDeployment === 'function') {
    var pageTestMode = window.isTestDeployment;
    window.isTestDeployment = function () { return isDeveloper() && pageTestMode.apply(this, arguments); };
  }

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
  // keys, Ctrl+> (the whole interview) and Ctrl+< (the step on screen), also give each upload question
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
      [11, 'A sample file the FormStar test fill (Ctrl+> or Ctrl+<) added to this upload question,'],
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
  // opens the debug menu when it is let go, if no other key came between. For anyone but a developer
  // ("Developer tools", above) none of it: the page's own menu listener never hears Ctrl+Shift (it opened
  // the menu and blocked the browser's Ctrl+Shift shortcuts, redo among them), and the browser gets the
  // keys. Tested by tools/tests/test-keys.test.js.
  function isFillStepKey(e) { return e.ctrlKey && !e.altKey && !e.metaKey && (e.key === '<' || (e.code === 'Comma' && e.shiftKey)); }
  // Ctrl+> (Ctrl+Shift+period): the whole interview (fillWhole, below). It was Ctrl+. until December 24, 2026 (owner's
  // request: named like Ctrl+<, its other half). Caught here with Ctrl+< so the debug menu stays shut.
  function isFillWholeKey(e) { return e.ctrlKey && !e.altKey && !e.metaKey && (e.key === '>' || (e.code === 'Period' && e.shiftKey)); }
  function isModifier(e) { return e.key === 'Shift' || e.key === 'Control' || e.key === 'Meta'; }
  var menuOnRelease = false;
  window.addEventListener('keydown', function (e) {
    if (!isDeveloper()) {
      menuOnRelease = false;
      if ((e.ctrlKey || e.metaKey) && e.shiftKey) e.stopImmediatePropagation();
      return;
    }
    if (isModifier(e)) {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey) { menuOnRelease = true; e.stopImmediatePropagation(); }
      return;
    }
    menuOnRelease = false;
    if (isFillWholeKey(e)) { e.preventDefault(); e.stopImmediatePropagation(); fillWhole(); return; }
    if (!isFillStepKey(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    var n = fillVisibleMaximum();
    attachTestFiles(true).then(function (f) {
      toast(n || f ? 'Test fill: ' + n + ' answer' + (n === 1 ? '' : 's') + ' on this step' + filesNote(f) : 'Test fill: nothing left to fill here');
    });
  }, true);
  window.addEventListener('keyup', function (e) {
    if (!menuOnRelease || !isModifier(e) || !isDeveloper()) return;
    menuOnRelease = false;
    var open = false;
    try { open = typeof debugMenuVisible !== 'undefined' && debugMenuVisible; } catch (err) { open = false; }
    if (!open && typeof window.showDebugMenu === 'function') window.showDebugMenu();
  }, true);
  window.addEventListener('blur', function () { menuOnRelease = false; });

  /* ---- Ctrl+> fills the whole interview the widest way, for testing ------------------- */
  // The owner's other test shortcut (not shown anywhere; Ctrl+. until December 24, 2026). Ctrl+< answers the step on screen;
  // Ctrl+> answers every step of the interview at once, the most complicated way it can be
  // filled - the path recorded for this form and checked on its PDFs (tools/pipeline-max-path.js),
  // the same one the debug menu's "Fill maximum path" puts back. The filer stays on the step they
  // were on, and every step Next leads to is already answered. A developer's only ("Developer tools").
  // The fill itself is also a page function, FormStarTestKeys.fillWhole(), for checks that run signed out
  // (tools/tests/finish-download.test.js): what Ctrl+> does, test files included.
  var wholeFillBusy = false;
  function fillWhole() {
    if (wholeFillBusy) return Promise.resolve(null);
    if (typeof window.fillMaximumPath !== 'function') { toast('Test fill: this page has no whole-interview fill'); return Promise.resolve(null); }
    wholeFillBusy = true;
    toast('Test fill: answering the whole interview…');
    return Promise.resolve()
      .then(function () { return window.fillMaximumPath({ markers: true }); })
      .then(function (n) {
        if (typeof n !== 'number') { toast('Test fill: the whole-interview fill failed'); return null; }
        return attachTestFiles(false).then(function (f) { toast('Test fill: whole interview, ' + n + ' answers' + filesNote(f)); return n; });
      }, function () { toast('Test fill: the whole-interview fill failed'); return null; })
      .then(function (n) { wholeFillBusy = false; return n; });
  }
  window.FormStarTestKeys = { fillWhole: fillWhole };   // its key, Ctrl+>, is caught with Ctrl+< above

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

  /* ---- A block's entries when its count changes or its question closes ------------------ */
  /* BLOCK-ENTRIES-FIX:START (tests/shrink-blocks.test.js --without-fix cuts from here to the END line) */
  // A block is a "how many" question with one entry of boxes each (ch100_other_protected: the other
  // people to protect). Changing its count built every entry anew, empty, and part of what an entry
  // holds lives outside it: a choice's hidden PDF box (ch100_other_protected_3_gender_male), lines
  // worked out from those (ch100_other_protected_3_gender, "M"). None of that was taken back: 12 people
  // lowered to 2 printed "M" on CH-100 and CLETS-001 rows with no name, closing the question before the
  // block cleared only the entries on screen, and the 2 kept lost what was typed while their hidden
  // boxes still printed (December 2, 2026). Pages built since do this themselves (generate.js
  // fwClearRemovedEntries); for every page published before, it is done here, the same way: the entries
  // a person keeps keep what they held; whatever is named for an entry past the count (every entry,
  // once the block's question closes) is emptied, except another question's own answer on screen, and
  // what is worked out from answers is worked out again; and the same sweep before anything is posted.
  // Tested by tests/shrink-blocks.test.js.
  tidyBlockEntries();
  function tidyBlockEntries() {
    var w = window;
    if (typeof w.showTextboxLabels !== 'function' || typeof w.fwSetAsideClosedAnswers !== 'function') return;
    // Each of the page's own functions is taken over only when it does not do this itself. A page built since
    // does it all; one built while the fix went into generate.js (December 2, 2026, 00:50-01:00) has some
    // parts and not others - notices-and-claims-in-a-probate-estate has the functions and never calls them.
    function lacks(fn, word) { try { return typeof fn === 'function' && String(fn).indexOf(word) === -1; } catch (e) { return true; } }
    function busy() { return !!(w.__MAX_FILL_IN_PROGRESS__ || w.isInitialAutofill || w.__fwReplayingAnswers); }
    function personMoving() { return !busy() && !!(w.__fwUserEditing || w.__fwPersonSettle); }
    function questionOf(qid) { return document.getElementById('question-container-' + qid); }
    // Entry n's names start with a stem and n, then "_" or nothing: what comes before {n} in each field's
    // name (or the name and "_"), and the count's own name and "_".
    function stemsOf(qid) {
      var stems = [];
      var add = function (s) { if (s && stems.indexOf(s) === -1) stems.push(s); };
      var q = questionOf(qid);
      var names = (typeof questionNameIds !== 'undefined' && questionNameIds) || {};
      var sel = (q && q.querySelector('select[data-question-id="' + qid + '"]')) || document.getElementById(names[qid] || ('answer' + qid));
      if (sel && sel.id) add(sel.id + '_');
      var located = false;
      ((w.unifiedFieldsMap && w.unifiedFieldsMap[qid]) || []).forEach(function (f) {
        if (!f) return;
        [f.nodeId].concat((f.options || []).map(function (o) { return o && o.nodeId; })).forEach(function (id) {
          id = String(id || '');
          if (id) add(id.indexOf('{n}') !== -1 ? id.split('{n}')[0] : id + '_');
        });
        if (f.type === 'location' || ['Street', 'City', 'State', 'Zip'].indexOf(f.label) !== -1) located = true;
      });
      if (located && sel && sel.id) add(sel.id + '_address_');
      return stems;
    }
    function entryOf(name, stems) {
      name = String(name || '');
      for (var i = 0; name && i < stems.length; i++) {
        if (name.indexOf(stems[i]) !== 0) continue;
        var m = /^(\d+)(_|$)/.exec(name.slice(stems[i].length));
        if (m) return Number(m[1]);
      }
      return 0;
    }
    function built(qid) {
      var box = document.getElementById('labelContainer' + qid);
      return box ? Array.prototype.filter.call(box.children, function (c) { return c.classList && c.classList.contains('entry-container'); }).length : 0;
    }
    function blocks(includeClosed) {
      var out = [];
      document.querySelectorAll('.question-container[data-question-type="numberedDropdown"]').forEach(function (q) {
        var closed = q.classList.contains('hidden');
        if (closed && !includeClosed) return;
        var qid = q.getAttribute('data-question-id') || String(q.id || '').replace('question-container-', '');
        out.push({ qid: qid, shown: closed ? 0 : built(qid) });
      });
      return out;
    }
    function empty(el, keep) {
      var t = String(el.type || '').toLowerCase();
      if (t === 'checkbox' || t === 'radio') {
        if (!el.checked) return false;
        if (keep) keep(el, 'checked', true);
        el.checked = false;
        return true;
      }
      if (el.tagName === 'SELECT') {
        var blank = el.querySelector('option[value=""]');
        if (!blank || el.value === '') return false;
        if (keep) keep(el, 'value', el.value);
        blank.selected = true;
        return true;
      }
      if (el.value === '') return false;
      if (keep) keep(el, 'value', el.value);
      el.value = '';
      return true;
    }
    // Everything named for an entry past "shown", wherever it is, except another question's own answer on
    // screen. list: [{ qid, shown }]; keep(el, what, value) as the page's fwEmptyQuestion takes it.
    function sweep(list, keep) {
      var todo = [];
      list.forEach(function (b) { var s = stemsOf(b.qid); if (s.length) todo.push({ q: questionOf(b.qid), stems: s, shown: Math.max(0, Number(b.shown) || 0) }); });
      if (!todo.length) return 0;
      var emptied = 0;
      var all = document.querySelectorAll('input, select, textarea');
      for (var i = 0; i < all.length; i++) {
        var el = all[i];
        var t = String(el.type || '').toLowerCase();
        if (t === 'button' || t === 'submit' || t === 'reset' || t === 'image' || t === 'file' || el.hasAttribute('data-protected')) continue;
        for (var b = 0; b < todo.length; b++) {
          var n = entryOf(el.id, todo[b].stems) || entryOf(el.name, todo[b].stems);
          if (!n) continue;
          if (n > todo[b].shown) {
            var holder = el.closest('.question-container');
            if (!(holder && holder !== todo[b].q && !holder.classList.contains('hidden')) && empty(el, keep)) emptied++;
          }
          break;
        }
      }
      return emptied;
    }
    // A single choice ticks its hidden PDF box only while it is chosen; one still ticked beside a choice on
    // screen not chosen (an entry the page built anew, empty, then a draft that kept the box) is unticked.
    function radiosAgree(list, keep) {
      var unticked = 0;
      list.forEach(function (b) {
        var box = document.getElementById('labelContainer' + b.qid);
        if (!box) return;
        box.querySelectorAll('input[type="radio"]').forEach(function (r) {
          if (r.checked || !/_radio$/.test(r.id)) return;
          var mirror = document.getElementById(r.id.slice(0, -6));
          if (!mirror || mirror === r || mirror.type !== 'checkbox' || !mirror.checked || box.contains(mirror)) return;
          if (keep) keep(mirror, 'checked', true);
          mirror.checked = false;
          unticked++;
        });
      });
      return unticked;
    }
    function refresh() {
      try {
        if (typeof w.fwRefreshDerivedFields === 'function') w.fwRefreshDerivedFields();
        else if (typeof w.applyComputedFields === 'function') w.applyComputedFields();
      } catch (e) { /* the sweep after it still runs */ }
    }
    function clearPast(qid, shown) {
      var n = sweep([{ qid: qid, shown: shown }]) + radiosAgree([{ qid: qid }]);
      if (n) { refresh(); n += sweep([{ qid: qid, shown: shown }]); }
      return n;
    }
    // A person changes the count: the entries kept keep what they held; the ones gone leave nothing.
    var pageShow = w.showTextboxLabels;
    if (lacks(pageShow, 'fwPutEntriesBack')) w.showTextboxLabels = function (questionId) {
      var qid = String(questionId);
      var h = personMoving() ? held(qid) : null;
      var result = pageShow.apply(this, arguments);
      try {
        if (h) putBack(h);
        if (personMoving()) clearPast(qid, built(qid));
      } catch (e) { /* the page's own work is done; tidying never undoes it */ }
      return result;
    };
    // A block whose question closes: the page empties the entries on screen; the rest goes too.
    var pageReset = w.resetNumberedDropdownFields;
    if (lacks(pageReset, 'fwClearRemovedEntries')) {
      w.resetNumberedDropdownFields = function (questionId) {
        var result = pageReset.apply(this, arguments);
        try { if (!busy()) clearPast(String(questionId), 0); } catch (e) {}
        return result;
      };
    }
    var pageEmpty = w.fwEmptyQuestion;
    if (lacks(pageEmpty, 'fwSweepBlockEntries')) {
      w.fwEmptyQuestion = function (q, keep) {
        var emptied = pageEmpty.apply(this, arguments);
        try {
          if (q && q.getAttribute && q.getAttribute('data-question-type') === 'numberedDropdown') {
            emptied += sweep([{ qid: q.getAttribute('data-question-id') || String(q.id || '').replace('question-container-', ''), shown: 0 }], keep);
          }
        } catch (e) {}
        return emptied;
      };
    }
    // Before anything is posted (Download, Preview, My Forms): nothing named for an entry past a block's
    // count, for good; then nothing worked out for one either, set aside and put back after the posts.
    var pageSetAside = w.fwSetAsideClosedAnswers;
    if (lacks(pageSetAside, 'fwBlockRadiosAgree')) w.fwSetAsideClosedAnswers = function (onlySetAside) {
      var pagePutBack = pageSetAside.apply(this, arguments);
      var mine = [];
      if (!busy()) {
        try {
          var keepIt = function (el, what, value) { mine.push({ el: el, what: what, value: value }); };
          sweep(blocks(false), onlySetAside ? keepIt : null);
          radiosAgree(blocks(false), onlySetAside ? keepIt : null);
          refresh();
          sweep(blocks(true), keepIt);
        } catch (e) { /* put back below whatever was set aside */ }
      }
      var done = false;
      return function () {
        if (done) return;
        done = true;
        for (var i = mine.length - 1; i >= 0; i--) { try { mine[i].el[mine[i].what] = mine[i].value; } catch (e) {} }
        if (typeof pagePutBack === 'function') pagePutBack();
        if (mine.length) refresh();
      };
    };
  }
  /* BLOCK-ENTRIES-FIX:END */

  /* ---- A numbered block built again keeps what its entries hold (December 11, 2026) ---- */
  // The page builds a numbered block's entries anew (showTextboxLabels) whenever its count question raises a change,
  // and keeps what they held only when a person moved the count. Other changes come from the page itself: the pass
  // that re-raises every question's change after the page loads (triggerVisibilityUpdates) runs in idle moments and
  // takes seconds on a big page, and the same pass runs after a draft is put back. When it reached "How many
  // children" after the names were in, it built the five entries again, empty: the guardianship of a child's estate
  // printed GC-248, GC-021 and ICWA-030 with no child's name, one run in six (tools/tests/g-forms.test.js, final
  // checks December 11, 2026). Now, outside a restore or a fill (which fill the entries themselves), a block built
  // again gets back what its entries held, by id: an entry kept keeps its answer, an entry gone leaves nothing.
  // Test: tools/tests/block-rebuild-keeps.test.js.
  keepEntriesOnRebuild();
  function keepEntriesOnRebuild() {
    var pageShow = window.showTextboxLabels;
    if (typeof pageShow !== 'function' || pageShow.__fwKeepsEntries) return;
    function busy() { return !!(window.__MAX_FILL_IN_PROGRESS__ || window.isInitialAutofill || window.__fwReplayingAnswers); }
    var keeping = function (questionId) {
      var h = null;
      try {
        if (!busy()) {
          h = held(String(questionId));
          var holds = h && Object.keys(h).some(function (id) { var x = h[id]; return x.checked || String(x.value || '') !== ''; });
          if (!holds) h = null;
        }
      } catch (e) { h = null; }
      var result = pageShow.apply(this, arguments);
      try { if (h) putBack(h); } catch (e) { /* the page's own work is done; keeping never undoes it */ }
      return result;
    };
    keeping.__fwKeepsEntries = true;
    window.showTextboxLabels = keeping;
  }

  // What the entries on screen hold, by id; then put back into the entries built anew, quietly, and the
  // events each box's own handlers make the rest from (a choice's hidden PDF box, a date's caption).
  function held(qid) {
    var box = document.getElementById('labelContainer' + qid);
    if (!box) return null;
    var h = {};
    box.querySelectorAll('input, select, textarea').forEach(function (el) {
      var t = String(el.type || '').toLowerCase();
      if (el.id && t !== 'button' && t !== 'submit' && t !== 'reset' && t !== 'image' && t !== 'file') h[el.id] = { el: el, value: el.value, checked: !!el.checked };
    });
    return h;
  }
  function putBack(h) {
    var done = {}, put = 0;
    for (var round = 0; round < 2; round++) {
      var moved = [];
      Object.keys(h).forEach(function (id) {
        if (done[id]) return;
        var was = h[id], el = document.getElementById(id);
        if (!el || el === was.el) return;
        done[id] = true;
        var t = String(el.type || '').toLowerCase();
        if (t === 'checkbox' || t === 'radio') { if (el.checked === was.checked) return; el.checked = was.checked; }
        else { if (el.value === was.value) return; el.value = was.value; }
        moved.push(el);
      });
      if (!moved.length) break;
      put += moved.length;
      moved.forEach(function (el) {
        try {
          var t = String(el.type || '').toLowerCase();
          if (t !== 'checkbox' && t !== 'radio' && el.tagName !== 'SELECT') el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        } catch (e) { /* one box's handler must not stop the rest */ }
      });
    }
    // A dropdown's answer box (dropdownMirror), which a fill or a restore makes beside it: made again.
    if (typeof window.createHiddenCheckbox === 'function') {
      Object.keys(h).forEach(function (id) {
        var was = h[id];
        if (!was.checked || was.el.type !== 'checkbox' || document.getElementById(id)) return;
        var wrap = was.el.closest('[id^="dropdowntext_"]');
        var base = wrap ? wrap.id.slice(13) : '';
        var sel = base ? document.getElementById(base) : null;
        if (!sel || sel.tagName !== 'SELECT' || !sel.value) return;
        try { window.createHiddenCheckbox(id, was.el.name || id, base); put++; } catch (e) {}
      });
    }
    if (put && typeof window.fwSyncDateFields === 'function') { try { window.fwSyncDateFields(); } catch (e) {} }
    return put;
  }

  /* ---- Answers worked out from a birth date (December 10, 2026) ------------------------- */
  // A question whose answer follows from a date asked earlier carries "derive" in the interview's GUI JSON (the
  // flowchart's _derive; tools/flowchart-edits/edit-flowchart.js "derive"): { from: <the date's box>, atLeast:
  // <years>, withinMonths: <months ahead>, yes, no }. An outside review of ADOPT-203 found "Is the child 12 or
  // older?" asked right after the child's birth date, so an 11-year-old who turns 12 before the hearing slipped
  // through with no consent asked. As soon as the date is known the page picks the answer and says why under it.
  // The person can still change it, and a choice they made is never overwritten (only an empty answer, or one the
  // page picked itself, is). Test: tools/tests/derive-answer.test.js.
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function fwParseDate(v) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || '').trim()) || /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(v || '').trim());
    if (!m) return null;
    var y = m[1].length === 4 ? +m[1] : +m[3], mo = m[1].length === 4 ? +m[2] : +m[1], d = m[1].length === 4 ? +m[3] : +m[2];
    var dt = new Date(y, mo - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === mo - 1 ? dt : null;
  }
  function fwAgeOn(born, day) {
    var a = day.getFullYear() - born.getFullYear();
    if (day.getMonth() < born.getMonth() || (day.getMonth() === born.getMonth() && day.getDate() < born.getDate())) a--;
    return a;
  }
  // { answer, why } for a rule and a birth date, or null without a date.
  function fwDerived(rule, born, today) {
    if (!born) return null;
    var now = fwAgeOn(born, today);
    var by = new Date(today.getFullYear(), today.getMonth() + (rule.withinMonths || 0), today.getDate());
    var then = fwAgeOn(born, by);
    var turns = new Date(born.getFullYear() + rule.atLeast, born.getMonth(), born.getDate());
    var when = MONTHS[turns.getMonth()] + ' ' + turns.getDate() + ', ' + turns.getFullYear();
    if (now >= rule.atLeast) return { answer: rule.yes, why: 'From the birth date, they are ' + now + ' now.' };
    if (then >= rule.atLeast) return { answer: rule.yes, why: 'From the birth date, they turn ' + rule.atLeast + ' on ' + when + '. That is likely before the hearing, so we answered ' + rule.yes + '.' };
    return { answer: rule.no, why: 'From the birth date, they are ' + now + ' now' + (rule.withinMonths ? ', and turn ' + rule.atLeast + ' on ' + when : '') + '.' };
  }
  window.fwDerived = fwDerived;   // for the test
  function fwDeriveAnswers(rules) {
    rules.forEach(function (r) {
      var sel = document.getElementById(r.nameId);
      var date = document.getElementById(r.from);
      if (!sel || !date) return;
      var note = document.createElement('p');
      note.className = 'fs-derived-note';
      note.setAttribute('aria-live', 'polite');
      note.hidden = true;
      var after = document.getElementById('dropdowntext_' + r.nameId) || sel;
      after.parentNode.insertBefore(note, after.nextSibling);
      var picked = '';   // the answer this page picked, while it is still the one shown
      function apply() {
        var d = fwDerived(r, fwParseDate(date.value), new Date());
        if (!d) { note.hidden = true; return; }
        var mine = !sel.value || sel.value === picked;
        if (mine && sel.value !== d.answer) {
          sel.value = d.answer;
          picked = d.answer;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        } else if (mine) picked = d.answer;
        note.textContent = (sel.value === d.answer ? d.why + ' You can change this.' : d.why + ' Check this answer.');
        note.hidden = false;
      }
      date.addEventListener('change', apply);
      date.addEventListener('input', apply);
      // A date set with no event (a saved draft put back, the page's own fills) is noticed too, so the note and the
      // answer always match the date however it got there: the nav audit compares a page walked by Next with the same
      // page filled at once, and the note showed in one and not the other (adoption v8, December 10, 2026).
      var lastDate = date.value;
      setInterval(function () { if (date.value !== lastDate) { lastDate = date.value; apply(); } }, 500);
      sel.addEventListener('change', function () { if (sel.value !== picked) picked = ''; apply(); });
      // The page counts an earlier answer only while its question shows (generate.js updateVisibility: "prevQIsVisible").
      // The birth date usually comes while this question is still hidden, so the answer picked then reached nothing,
      // and Next skipped every page that waited on it (scenario 2 went from the child's page to the Indian Child
      // Inquiry). When the question comes into view holding the page's answer, the answer is announced again.
      var box = sel.closest('.question-container');
      if (box && typeof MutationObserver === 'function') {
        var shown = !box.classList.contains('hidden');
        new MutationObserver(function () {
          var now = !box.classList.contains('hidden');
          if (now && !shown && sel.value && sel.value === picked) sel.dispatchEvent(new Event('change', { bubbles: true }));
          shown = now;
        }).observe(box, { attributes: true, attributeFilter: ['class'] });
      }
      apply();
      setTimeout(apply, 1500);   // after a saved draft or a test's answers are put back
    });
  }
  /* ---- A question asked only while a box holds something (December 13, 2026) ---- */
  // The GUI JSON's "askedOnlyWhen": { filled: <box id> } is written into the page itself now (generate.js getFormHTML:
  // window.__FW_ASKED_ONLY_WHEN__ and window.fwAskedOnlyWhenOpen), which the page's own checks ask. A copy here, read
  // late from gui.json, made the website's page shut questions the fill recorded when the page was built had answered,
  // and the guardianship's publish was turned back. So nothing of it here. Test: tools/tests/asked-only-when.test.js.
  (function () {
    var url = 'gui.json';
    try {
      fetch(url, { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (g) {
        if (!g) return;
        var rules = [];
        (g.sections || []).forEach(function (s) {
          (s.questions || []).forEach(function (q) {
            var r = q && q.derive;
            if (r && r.from && q.nameId && r.yes && r.no && r.atLeast > 0) rules.push({ nameId: q.nameId, from: r.from, atLeast: +r.atLeast, withinMonths: +r.withinMonths || 0, yes: r.yes, no: r.no });
          });
        });
        if (rules.length) fwDeriveAnswers(rules);
      }).catch(function () { /* no GUI JSON: nothing to work out */ });
    } catch (e) { /* no fetch */ }
  })();

  /* ---- What happens to the answers ----------------------------------------------------- */
  var note = document.createElement('p');
  note.className = 'fs-interview-note';
  note.innerHTML = '<svg aria-hidden="true"><use href="#i-lock"/></svg>'
    + '<span>Your answers are used only to fill in your forms. FormStar never sells or shares your data.</span>';
  box.parentNode.insertBefore(note, box.nextSibling);
})();
