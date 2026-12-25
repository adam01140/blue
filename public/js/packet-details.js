/**
 * "View Form Packet Details" on each form card (scripts/build-catalog.js puts the button above Start).
 * One dialog, three things it can show for the packet named by the button's data-packet:
 *   - the blank forms the interview fills, previewed here or opened in a new tab
 *   - the packet's flowchart, in a new tab (/flowchart/<project>, which server.js forwards to the
 *     tools server's read-only view)
 *   - the developer shortcuts: what Ctrl+< and Ctrl+> do on an interview, and how they differ
 * The packets come from data/packets.json, which the same build script writes.
 */
(function () {
  'use strict';
  var packets = null;
  var loading = null;
  function load() {
    if (packets) return Promise.resolve(packets);
    if (!loading) {
      loading = fetch('/data/packets.json', { cache: 'no-cache' })
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (j) { packets = j; return j; })
        .catch(function (e) { loading = null; throw e; });
    }
    return loading;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function el(html) { var d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; }

  var modal = el(
    '<div class="modal fs-packet" id="fs-packet-modal" role="dialog" aria-modal="true" aria-labelledby="fs-packet-title">' +
    '<div class="modal-content fs-modal--wide">' +
    '<span class="close-modal" role="button" tabindex="0" aria-label="Close" data-close>&times;</span>' +
    '<div class="fs-packet__head">' +
    '<button class="fs-packet__back" type="button" data-view="menu" aria-label="Back" hidden><svg aria-hidden="true"><use href="#i-arrow"/></svg></button>' +
    '<div class="fs-packet__heading"><p class="fs-packet__code" id="fs-packet-code"></p>' +
    '<h2 id="fs-packet-title"></h2></div></div>' +
    '<div id="fs-packet-body"></div>' +
    '</div></div>');
  document.body.appendChild(modal);
  var body = modal.querySelector('#fs-packet-body');
  var current = null;
  var lastFocus = null;

  function open(folder) {
    lastFocus = document.activeElement;
    modal.style.display = 'block';
    document.body.classList.add('fs-locked');
    modal.querySelector('#fs-packet-code').textContent = '';
    modal.querySelector('#fs-packet-title').textContent = 'Form packet details';
    body.innerHTML = '<p>Loading&hellip;</p>';
    load().then(function (all) {
      current = all[folder];
      if (!current) { body.innerHTML = '<p>The details for this form aren’t available right now.</p>'; return; }
      showMenu();
    }, function () {
      body.innerHTML = '<p>We couldn’t load the details. Please check your connection and try again.</p>';
    });
  }
  function close() {
    modal.style.display = 'none';
    body.innerHTML = '';
    document.body.classList.remove('fs-locked');
    if (lastFocus && lastFocus.focus) lastFocus.focus();
    lastFocus = null;
  }
  // A view inside the dialog: its title, and the round Back arrow to its left (owner's request,
  // November 25, 2026: an icon button beside the title, not a text link above the content).
  function head(title) {
    modal.querySelector('#fs-packet-code').textContent = current.code + ' · ' + current.title;
    modal.querySelector('#fs-packet-title').textContent = title;
    modal.querySelector('.fs-packet__back').hidden = false;
  }
  var back = '';
  // The options' icons: a page, a flowchart, a keyboard.
  var ICONS = {
    forms: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/></svg>',
    flowchart: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="5" rx="1.2"/><rect x="14" y="10" width="7" height="5" rx="1.2"/><rect x="3" y="16" width="7" height="5" rx="1.2"/><path d="M6.5 8v8"/><path d="M6.5 12.5h7.5"/></svg>',
    shortcuts: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/></svg>'
  };

  function showMenu() {
    modal.querySelector('#fs-packet-code').textContent = current.code;
    modal.querySelector('#fs-packet-title').textContent = current.title;
    modal.querySelector('.fs-packet__back').hidden = true;
    var n = current.forms.length;
    var option = function (tag, attrs, title, desc, icon) {
      return '<li><' + tag + ' class="fs-packet__option" ' + attrs + '><span class="fs-packet__icon">' + ICONS[icon] + '</span>' +
        '<span class="fs-packet__text"><strong>' + title + '</strong><span>' + desc + '</span></span>' +
        '<span class="fs-packet__arrow" aria-hidden="true">' + (tag === 'a' ? '&#8599;' : '&rarr;') + '</span></' + tag + '></li>';
    };
    body.innerHTML = '<ul class="fs-packet__options">' +
      (n ? option('button', 'type="button" data-view="forms"', 'View forms tied to packet',
        'Preview the ' + (n === 1 ? 'blank court form' : n + ' blank court forms') + ' this interview fills in.', 'forms') : '') +
      (current.flowchart ? option('a', 'href="' + esc(current.flowchart) + '" target="_blank" rel="noopener"', 'View form packet flowchart',
        'The questions and the logic behind them, as a flowchart. Opens in a new tab.', 'flowchart') : '') +
      // A card that asks first leads to several interviews: one flowchart each.
      (current.flowcharts || []).map(function (f) {
        return option('a', 'href="' + esc(f.url) + '" target="_blank" rel="noopener"', 'View the ' + esc(f.name || f.code) + ' flowchart',
          esc(f.title) + ': its questions and logic, as a flowchart. Opens in a new tab.', 'flowchart');
      }).join('') +
      option('button', 'type="button" data-view="shortcuts"', 'View developer shortcuts',
        'Test keys that fill the interview with sample answers: Ctrl+< and Ctrl+>', 'shortcuts') +
      '</ul>';
    var first = body.querySelector('.fs-packet__option');
    if (first) first.focus();
  }

  // A browser with no PDF viewer of its own (most phones) opens the form in a new tab instead.
  var canPreview = navigator.pdfViewerEnabled !== false && !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  function showForms() {
    head('Forms tied to this packet');
    body.innerHTML = back +
      '<p>These are the blank court forms. The interview fills in the ones your answers call for; some are only added when you need them.</p>' +
      '<ul class="fs-packet__forms">' + current.forms.map(function (f, i) {
        return '<li><span class="fs-packet__form"><strong>' + esc(f.code) + '</strong><span>' + esc(f.title) +
          (f.pages ? ' <span class="fs-packet__pages">(' + f.pages + (f.pages === 1 ? ' page' : ' pages') + ')</span>' : '') + '</span></span>' +
          '<span class="fs-packet__actions">' +
          (canPreview ? '<button class="fs-btn fs-btn--sm fs-btn--secondary" type="button" data-preview="' + i + '">Preview</button>' : '') +
          '<a class="fs-btn fs-btn--sm' + (canPreview ? ' fs-btn--secondary' : '') + '" href="' + esc(f.file) + '" target="_blank" rel="noopener">Open<span class="fs-visually-hidden"> ' + esc(f.code) + ' in a new tab</span> &#8599;</a>' +
          '</span></li>';
      }).join('') + '</ul>' +
      '<div class="fs-packet__viewer" id="fs-packet-viewer" hidden></div>';
  }
  function preview(i) {
    var f = current.forms[i];
    var viewer = body.querySelector('#fs-packet-viewer');
    if (!f || !viewer) return;
    viewer.hidden = false;
    viewer.innerHTML = '<div class="fs-packet__viewerhead"><strong>' + esc(f.code) + '</strong> <span>' + esc(f.title) + '</span>' +
      '<a href="' + esc(f.file) + '" target="_blank" rel="noopener">Open in a new tab &#8599;</a></div>' +
      '<iframe src="' + esc(f.file) + '#view=FitH" title="Blank ' + esc(f.code) + '"></iframe>';
    viewer.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function showShortcuts() {
    head('Developer shortcuts');
    var k = function (s) { return '<kbd>' + s + '</kbd>'; };
    body.innerHTML = back +
      '<p>Keys for testing an interview without typing every answer. They fill in sample answers, so never file what they produce. ' +
      'They work on every interview page, in either style (all questions on a page, or one at a time), while you’re signed in as an approver in this browser. Nobody else has them. On a Mac, use the ' + k('control') + ' key, not ' + k('command') + '.</p>' +
      '<div class="fs-packet__keys">' +
      '<section><h3>' + k('Ctrl') + ' + ' + k('&lt;') + ' <span>Fill this step</span></h3>' +
      '<p>' + k('Ctrl') + ' + ' + k('Shift') + ' + ' + k(',') + ' on most keyboards (the comma key is the one with &lt; on it). Answers only the questions on the step you’re looking at, choosing for each the answer that opens the most on that step. ' +
      'Steps after it are left alone: press Next and you’ll find them empty, so press it again on each step.</p>' +
      '<p class="fs-packet__use">Use it to test one step at a time, or to fill a step again after you change an answer.</p></section>' +
      '<section><h3>' + k('Ctrl') + ' + ' + k('&gt;') + ' <span>Fill the whole interview</span></h3>' +
      '<p>' + k('Ctrl') + ' + ' + k('Shift') + ' + ' + k('.') + ' on most keyboards (the period key is the one with &gt; on it). Answers every step at once, the most complicated way this interview can be filled: the maximum path saved for this form, ' +
      'checked so it fills the most boxes on its PDFs. You stay on the step you were on, and every step Next leads to is already answered.</p>' +
      '<p>Every upload question it opens gets a sample PDF marked TEST ATTACHMENT, so the packet goes out with every attachment it can take (' + k('Ctrl') + ' + ' + k('&lt;') + ' does the same for the step on screen).</p>' +
      '<p class="fs-packet__use">Use it to walk the whole interview, or go straight to Download and see every form in the packet at its fullest.</p></section>' +
      '</div>' +
      '<h3 class="fs-packet__subhead">How they differ</h3>' +
      '<div class="fs-packet__tablewrap"><table class="fs-packet__table"><thead><tr><th scope="col"></th><th scope="col">' + k('Ctrl') + ' + ' + k('&lt;') + '</th><th scope="col">' + k('Ctrl') + ' + ' + k('&gt;') + '</th></tr></thead><tbody>' +
      '<tr><th scope="row">Answers</th><td>The step on screen</td><td>Every step</td></tr>' +
      '<tr><th scope="row">Chooses</th><td>What opens the most on this step</td><td>What fills the most across the whole interview</td></tr>' +
      '<tr><th scope="row">After Next</th><td>The next step is empty</td><td>The next step is already answered</td></tr>' +
      '</tbody></table></div>' +
      '<p>The choice can come out differently. On FW-001, the widest answer to “Do you get public benefits?” on its own step is Yes, which opens ten boxes ' +
      'and skips page 2. The whole-interview path answers No, which leads to page 2’s income, household and expenses.</p>' +
      '<h3 class="fs-packet__subhead">' + k('Ctrl') + ' + ' + k('Shift') + ' <span>Debug menu</span></h3>' +
      '<p>Press both and let go: the interview’s debug menu opens (' + k('command') + ' + ' + k('Shift') + ' works too). It has Fill maximum path (the same as ' + k('Ctrl') + ' + ' + k('&gt;') + '), ' +
      'Fill minimum path (the fewest answers, to check that a No closes what it should), Clear Section and Clear All, a search of every box on the page, and the flowchart.</p>' +
      '<p class="fs-packet__note">If you’re signed in, test answers can be saved like ones you type. Clear them (debug menu, Clear All) before filling in the form for real.</p>';
  }

  modal.addEventListener('click', function (e) {
    if (e.target === modal || e.target.closest('[data-close]')) return close();
    var view = e.target.closest('[data-view]');
    if (view) {
      var v = view.getAttribute('data-view');
      if (v === 'menu') showMenu(); else if (v === 'forms') showForms(); else if (v === 'shortcuts') showShortcuts();
      var first = modal.querySelector('.fs-packet__back:not([hidden])');
      if (v !== 'menu' && first) first.focus();
      modal.scrollTop = 0;
      return;
    }
    var p = e.target.closest('[data-preview]');
    if (p) preview(Number(p.getAttribute('data-preview')));
  });
  modal.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') close();
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-close]')) { e.preventDefault(); close(); }
  });
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-packet]');
    if (!b) return;
    e.preventDefault();
    open(b.getAttribute('data-packet'));
  });

  /* ---- A form under "Includes" (owner's request, December 1, 2026) ---------------------------- */
  // build-catalog.js makes each form code there a link to its blank form (a new tab, when this script
  // isn't running). Here it opens the preview instead (js/fs-preview.js): every page of that form,
  // drawn in the page, with arrows to the card's other forms, in the order the card lists them.
  // A click with a modifier key (a new tab or window) is left to the browser.
  var HERE = (document.currentScript && document.currentScript.src) || location.href;
  if (document.querySelector('a[data-form-preview]') && !window.FormStarPreview) {
    var s = document.createElement('script');
    s.src = new URL('fs-preview.js', HERE).href;
    s.defer = true;
    document.head.appendChild(s);
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[data-form-preview]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (!window.FormStarPreview) return;   // the viewer didn't load: the link opens the form in a new tab
    var card = a.closest('.fs-form-card') || a.parentNode;
    var links = [];
    var seen = {};
    Array.prototype.forEach.call(card.querySelectorAll('a[data-form-preview]'), function (l) {
      var c = l.getAttribute('data-code');
      if (!seen[c]) { seen[c] = true; links.push(l); }
    });
    var at = 0;
    links.forEach(function (l, i) { if (l.getAttribute('data-code') === a.getAttribute('data-code')) at = i; });
    var text = function (sel) { var x = card.querySelector(sel); return x ? x.textContent.trim() : ''; };
    e.preventDefault();
    window.FormStarPreview.open({
      code: text('.fs-form-card__code'),
      title: text('h3') || 'Blank forms',
      noun: 'Form',
      loading: 'Getting the form…',
      at: at,
      from: a,
      files: links.map(function (l) {
        return {
          name: l.getAttribute('data-code') + ': ' + (l.getAttribute('data-title') || ''),
          url: l.href,
          load: function () {
            return fetch(l.href).then(function (r) {
              if (!r.ok) throw new Error('HTTP ' + r.status);
              return r.arrayBuffer();
            }).then(function (b) { return new Uint8Array(b); });
          }
        };
      })
    });
  });
})();
