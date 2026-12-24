/* Form approvals on the catalog's form cards (Pages/forms.html, the category pages). Seen only by the
   three approvers (Adam, then Rob, then Rich; owner's request, November 25, 2026), never by the public:
   showing a form as "not approved" would cost the trust the site runs on (PRODUCT.md, principle 1).
   Each chain has four steps: the Test Suite first (owner's request, December 9, 2026), passed when the
   form's published version passed every publish check, its saved real-life scenarios among them (December 10,
   2026: a version whose pages pass without scenarios shows "Content not checked" and isn't passed),
   then the three people. Adam's turn starts only once the Test Suite has passed; nobody approves or takes back
   the Test Suite's step by hand.

   - A badge in the top-right corner of each live form's card: approved by all three, how many of three,
     or none. A tick, a count, or an empty ring. A card that asks first stands for several interviews:
     its one badge is stacked and shows the least-approved of them, and its menu lists each interview
     (form number and count); pressing one shows its chain (December 1, 2026).
   - Which interviews a card stands for comes from its data-forms (scripts/build-catalog.js), not from
     its links: the form numbers under "Includes" link to blank PDFs inside /Forms/ too.
   - Pressing it opens the chain: who approved and when, who it's waiting for, an approval given to an
     earlier version (the form was republished since), and Approve or Revoke Approval (red) when it's
     your turn or your approval.
   - An Approvals panel above the list, each count a filter over the cards. Every form is in exactly one
     of three (owner's request, November 29, 2026: the form waiting on you is not also "under review"):
       Waiting on you   it's your turn: everyone before you has approved, and you haven't;
       Under review     not approved by all, and not your turn (you approved and it waits on someone
                        after you, or it waits on someone before you);
       Fully approved   approved by all three.
     All forms is the three added up.
   - The debug log switch, under the counts: an approver turns on the debug log in this browser (every
     FormStar page here then records what happens on it, for the log file on the Mac; debug-log.js
     beside server.js) and turns it off again.

   The server decides everything (approvals.js beside server.js): who is an approver, whose turn it is,
   and what a take-back removes. This page only shows its answer. */
(function () {
  'use strict';
  var cards = Array.prototype.slice.call(document.querySelectorAll('li.fs-form-card'));
  if (!cards.length || typeof firebase === 'undefined' || !firebase.apps || !firebase.apps.length) return;

  var state = null;
  var me = null;
  var user = null;
  var filter = 'all';
  var pop = null;

  // The interviews a card stands for: [{ folder, code, name }], one for a form's own card, several for a
  // card that asks first. A page built before data-forms: the interview its Start opens.
  function formsOf(card) {
    try { var l = JSON.parse(card.getAttribute('data-forms') || 'null'); if (l && l.length) return l; } catch (e) {}
    var a = card.querySelector('.fs-form-card__foot a[href*="/Forms/"]');
    var m = a && a.getAttribute('href').match(/\/Forms\/([^/?#]+)\//);
    return m ? [{ folder: m[1], code: ((card.querySelector('.fs-form-card__code') || {}).textContent || m[1]).trim() }] : [];
  }
  function foldersOf(card) { return formsOf(card).map(function (f) { return f.folder; }); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function when(iso) {
    try { return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); } catch (e) { return ''; }
  }
  function myTurn(form) {
    var i = form.steps.findIndex(function (s) { return s.key === me.key; });
    return i >= 0 && !form.steps[i].approved && form.steps.slice(0, i).every(function (s) { return s.approved; });
  }
  function label(form) {
    if (form.approved) return 'Approved by all ' + form.steps.length;
    return form.count + ' of ' + form.steps.length + ' approved';
  }

  async function api(method, body, where) {
    var token = await user.getIdToken();
    var r = await fetch(where || '/api/approvals', {
      method: method,
      headers: Object.assign({ Authorization: 'Bearer ' + token }, body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined
    });
    var data = await r.json().catch(function () { return {}; });
    if (!r.ok) { var err = new Error(data.error || 'That didn’t work. Try again.'); err.verify = !!data.verify; err.status = r.status; throw err; }
    return data;
  }

  /* ---- Badges ---------------------------------------------------------------------------- */
  function looks(form) { return form.approved ? 'is-approved' : form.count ? 'is-partial' : 'is-none'; }
  function mark(form) {
    return form.approved
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>'
      : '<span>' + form.count + '/' + form.steps.length + '</span>';
  }
  function nameOf(entry) { return entry.code + (entry.name ? ' (' + entry.name + ')' : ''); }
  // The card's interviews the approvals know about.
  function listOf(card) { return formsOf(card).filter(function (f) { return state.forms[f.folder]; }); }
  // How far along a form is: its count, and all approved past any count.
  function rank(form) { return form.approved ? form.steps.length + 1 : form.count; }
  // The badge in the card's corner. A card that asks first stands for several interviews (December 1,
  // 2026, owner's request): its one badge shows the least-approved of them (the card is done when all
  // are), stacked to say there are more, and opens one menu with each interview and its chain.
  function badge(card, list) {
    var forms = list.map(function (f) { return state.forms[f.folder]; });
    var least = forms.reduce(function (a, f) { return rank(f) < rank(a) ? f : a; });
    var mine = forms.some(myTurn);
    var many = list.length > 1;
    var b = el('button', 'fs-approval ' + (many ? 'fs-approval--many ' : '') + looks(least));
    b.type = 'button';
    b.setAttribute(many ? 'data-folders' : 'data-folder', list.map(function (f) { return f.folder; }).join(' '));
    b.setAttribute('aria-haspopup', 'dialog');
    b.setAttribute('data-ui-small', '');   // 30 px to see, 44 px to press on a phone (css: .fs-approval::after)
    if (many) {
      b.setAttribute('aria-label', list.length + ' interviews: ' + list.map(function (f, i) { return nameOf(f) + ', ' + label(forms[i]); }).join('; ')
        + (mine ? '; waiting for you' : '') + '. Show approvals.');
      b.title = 'Approvals for ' + list.length + ' interviews';
    } else {
      b.setAttribute('aria-label', label(least) + (mine ? ', waiting for you' : '') + '. Show approvals.');
      b.title = label(least);
    }
    b.innerHTML = mark(least);
    if (mine) b.classList.add('is-mine');
    b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); if (pop && pop.parentNode === card) closeChain(); else openChain(card, b, list); });
    return b;
  }
  function drawBadge(card) {
    Array.prototype.forEach.call(card.querySelectorAll('.fs-approval'), function (x) { x.remove(); });
    var list = listOf(card);
    if (!list.length) return;
    card.classList.add('has-approval');
    card.appendChild(badge(card, list));
  }

  /* ---- The chain, in a small dialog by the badge ----------------------------------------- */
  // The Test Suite's step in words: passed (with how many checks), passed only an earlier version, or not yet.
  // Short, so each step stays on one line; what it means is in the message under the list.
  function testWords(s) {
    if (s.approved) return 'Passed ' + when(s.at);
    if (s.pagesOnly) return 'Content not checked';
    if (s.olderChecks) return 'Passed older checks';
    if (s.earlierVersion) return 'Passed an earlier version (' + when(s.at) + ')';
    return 'Not passed yet';
  }
  function closeChain() { if (pop) { pop.remove(); pop = null; } }
  // One interview's chain into box: who approved and when, and Approve, or Revoke Approval (red; owner's
  // request, December 1, 2026), when it's your turn or your approval, centered under it. Returns that button.
  function chain(box, entry) {
    var folder = entry.folder;
    var form = state.forms[folder];
    var ol = el('ol', 'fs-approval-pop__steps');
    form.steps.forEach(function (s, i) {
      var li = el('li', (s.approved ? 'is-done' : (s.earlierVersion ? 'is-old' : (s.pagesOnly || s.olderChecks) ? 'is-partial' : s.held ? 'is-held' : '')) + (s.auto ? ' is-auto' : ''));
      if (s.auto && s.approved && s.checks) li.title = 'This version passed all ' + s.checks + ' publish checks';
      if (s.auto && s.pagesOnly) li.title = 'This version passed all ' + s.checks + ' page checks, but has no saved real-life scenarios yet';
      if (s.auto && s.olderChecks) li.title = 'This version passed ' + s.checks + ' checks, before newer checks were added';
      li.appendChild(el('span', 'fs-approval-pop__who', (i + 1) + '. ' + s.name + (s.key === me.key ? ' (you)' : '')));
      li.appendChild(el('span', 'fs-approval-pop__what', s.auto ? testWords(s)
        : s.approved ? 'Approved ' + when(s.at)
        : s.held ? 'Approved, on hold'
        : s.earlierVersion ? 'Approved an earlier version (' + when(s.at) + ')' : 'Not yet'));
      ol.appendChild(li);
    });
    box.appendChild(ol);
    var mine = form.steps.find(function (s) { return s.key === me.key; });
    var msg = el('p', 'fs-approval-pop__msg');
    var act = null;
    if (myTurn(form)) {
      act = el('button', 'fs-btn fs-btn--sm', 'Approve as ' + me.name);
      act.addEventListener('click', function () { change(folder, 'approve', act, msg); });
    } else if (mine && (mine.approved || mine.earlierVersion || mine.held)) {
      var later = form.steps.slice(form.steps.indexOf(mine) + 1).filter(function (s) { return s.approved || s.earlierVersion || s.held; });
      act = el('button', 'fs-btn fs-btn--danger fs-btn--sm fs-approval-pop__revoke', 'Revoke Approval');
      if (later.length) msg.textContent = 'Taking yours back also takes back ' + later.map(function (s) { return s.name; }).join(' and ') + '’s, given after yours.';
      act.addEventListener('click', function () { change(folder, 'revoke', act, msg); });
    } else {
      var waiting = form.steps.find(function (s) { return !s.approved; });
      var held = form.steps.filter(function (s) { return s.held; }).map(function (s) { return (s.key === me.key ? 'Your' : s.name + '’s') + ' approval (' + when(s.at) + ')'; });
      if (waiting && waiting.auto) msg.textContent = (waiting.pagesOnly
          ? 'Its pages pass every check, but its papers haven’t been checked with saved real-life scenarios yet.'
          : waiting.olderChecks ? 'It passed the checks as they were then. Checks were added since, so it needs to pass them when it’s published again.'
          : 'Waiting for this version to pass the test suite.')
        + (held.length ? ' ' + held.join(' and ') + (held.length > 1 ? ' count' : ' counts') + ' once it does.' : '');
      else if (waiting && waiting.key !== me.key) msg.textContent = 'Waiting for ' + waiting.name + '.';
    }
    // Beside Approve or Revoke Approval: the approver's own notes on this interview (owner's request, December 23,
    // 2026; js/approval-notes.js, website/approval-notes.js).
    var row = el('div', 'fs-approval-pop__act');
    if (act) row.appendChild(act);
    row.appendChild(notesButton(entry));
    box.appendChild(row);
    box.appendChild(msg);
    return act;
  }

  /* ---- Notes: each approver's own, per interview ---------------------------------------------- */
  var notesHas = {};   // folder -> true when the approver has written something
  function titleOf(entry) {
    if (entry.title) return entry.code + ' · ' + entry.title;
    var card = cards.find(function (c) { return foldersOf(c).indexOf(entry.folder) >= 0; });
    var h = card && card.querySelector('h3');
    return entry.code + (h ? ' · ' + h.textContent.trim() : '');
  }
  function notesWords(folder) { return notesHas[folder] ? 'View Notes' : 'Add Notes'; }
  function notesButton(entry) {
    var b = el('button', 'fs-btn fs-btn--secondary fs-btn--sm fs-approval-pop__notes', notesWords(entry.folder));
    b.type = 'button';
    b.setAttribute('data-folder', entry.folder);
    b.setAttribute('aria-haspopup', 'dialog');
    b.addEventListener('click', function (e) { e.stopPropagation(); openNotes(entry, b); });
    if (notesHas[entry.folder] === undefined) {
      notesHas[entry.folder] = false;
      user.getIdToken().then(function (token) {
        return fetch('/api/approval-notes/' + encodeURIComponent(entry.folder), { headers: { Authorization: 'Bearer ' + token } });
      }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
        if (!d) return;
        notesHas[entry.folder] = !!d.words;
        document.querySelectorAll('.fs-approval-pop__notes[data-folder="' + entry.folder + '"]').forEach(function (x) { x.textContent = notesWords(entry.folder); });
      }).catch(function () {});
    }
    return b;
  }
  var notesScript = null;
  function openNotes(entry, b) {
    if (!notesScript) {
      notesScript = new Promise(function (resolve, reject) {
        if (window.FormStarNotes) return resolve();
        var sc = document.createElement('script');
        sc.src = '/js/approval-notes.js';
        sc.onload = resolve;
        sc.onerror = function () { notesScript = null; reject(new Error('The notes didn’t load. Try again.')); };
        document.head.appendChild(sc);
      });
    }
    notesScript.then(function () {
      window.FormStarNotes.open({
        folder: entry.folder,
        title: titleOf(entry),
        getToken: function () { return user.getIdToken(); },
        returnFocus: b,
        onChange: function (has) {
          notesHas[entry.folder] = has;
          document.querySelectorAll('.fs-approval-pop__notes[data-folder="' + entry.folder + '"]').forEach(function (x) { x.textContent = notesWords(entry.folder); });
        }
      });
    }).catch(function (e) { alert(e.message); });
  }
  // What an interview behind a card that asks first is, under its row (its "i"): its name, what it's
  // for, its forms, and a link that opens it.
  var about = {};
  function aboutBox(entry) {
    var box = el('div', 'fs-approval-pop__about');
    box.id = 'fs-about-' + entry.folder;
    box.appendChild(el('p', 'fs-approval-pop__about-title', entry.title || entry.code));
    if (entry.about) box.appendChild(el('p', '', entry.about));
    if (entry.includes) {
      var inc = el('p', 'fs-approval-pop__about-inc');
      inc.appendChild(el('b', '', 'Includes '));
      inc.appendChild(document.createTextNode(entry.includes));
      box.appendChild(inc);
    }
    var a = el('a', 'fs-approval-pop__about-link', 'Open this interview');
    a.href = entry.url || ('/Forms/' + entry.folder + '/section.html');
    a.target = '_blank';
    a.rel = 'noopener';
    a.addEventListener('click', function (e) { e.stopPropagation(); });
    box.appendChild(a);
    return box;
  }
  // open: the interview to show, on a card that asks first; left out, none: every row starts closed
  // (owner's request, December 1, 2026). focusRow: focus its row (a folder); focusInfo: its "i".
  function openChain(card, b, list, open, focusRow, focusInfo) {
    if (!pop || pop.parentNode !== card) about = {};
    closeChain();
    pop = el('div', 'fs-approval-pop');
    pop.setAttribute('role', 'dialog');
    var focus = null;
    if (list.length === 1) {
      pop.setAttribute('aria-label', 'Approvals for this form');
      pop.appendChild(el('p', 'fs-approval-pop__title', nameOf(list[0]) + ': ' + label(state.forms[list[0].folder])));
      focus = chain(pop, list[0]);
    } else {
      pop.classList.add('fs-approval-pop--many');
      pop.setAttribute('aria-label', 'Approvals, one per interview');
      pop.appendChild(el('p', 'fs-approval-pop__title', 'Approvals, one per interview'));
      list.forEach(function (entry) {
        var form = state.forms[entry.folder];
        var isOpen = entry.folder === open;
        var hasAbout = !!about[entry.folder];
        // A row: the whole of it opens or closes its chain (a button laid over it); on it, the form
        // number with its "i" (what this interview is; owner's request, December 1, 2026), the count and
        // an arrow.
        var item = el('div', 'fs-approval-pop__item' + (isOpen ? ' is-open' : '') + (hasAbout ? ' has-about' : ''));
        item.setAttribute('data-folder', entry.folder);
        if (myTurn(form)) item.classList.add('is-mine');
        if (!inFilter(form)) item.classList.add('is-dim');
        var row = el('button', 'fs-approval-pop__form');
        row.type = 'button';
        row.setAttribute('data-ui-overlay', '');   // laid over its row on purpose (tests/ui-check.js)
        row.setAttribute('data-folder', entry.folder);
        row.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        row.setAttribute('aria-label', nameOf(entry) + ': ' + label(form) + (myTurn(form) ? ', waiting for you' : '') + '. Show approvals.');
        row.addEventListener('click', function (e) { e.stopPropagation(); openChain(card, b, list, isOpen ? '' : entry.folder, entry.folder); });
        item.appendChild(row);
        item.appendChild(el('b', 'fs-approval-pop__code', entry.code + (entry.name ? ' · ' + entry.name : '')));
        var info = el('button', 'fs-approval-pop__info');
        info.type = 'button';
        info.setAttribute('aria-expanded', hasAbout ? 'true' : 'false');
        info.setAttribute('aria-controls', 'fs-about-' + entry.folder);
        info.setAttribute('data-ui-small', '');   // 24 px to see, 44 px to press on a phone (css)
        info.setAttribute('aria-label', 'What is ' + entry.code + '?');
        info.title = 'What is ' + entry.code + '?';
        info.innerHTML = '<svg aria-hidden="true"><use href="#i-info"/></svg>';
        info.addEventListener('click', function (e) {
          e.stopPropagation();
          if (hasAbout) delete about[entry.folder]; else about[entry.folder] = true;
          openChain(card, b, list, open, null, entry.folder);
        });
        item.appendChild(info);
        item.appendChild(el('span', 'fs-approval-pop__fill'));
        var m = el('span', 'fs-approval-pop__mark ' + looks(form));
        m.innerHTML = mark(form);
        item.appendChild(m);
        item.insertAdjacentHTML('beforeend', '<svg class="fs-approval-pop__chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>');
        pop.appendChild(item);
        if (hasAbout) pop.appendChild(aboutBox(entry));
        if (isOpen) {
          var box = el('div', 'fs-approval-pop__chain');
          var act = chain(box, entry);
          pop.appendChild(box);
          if (!focusInfo) focus = focusRow ? row : (act || row);
        } else if (focusRow && entry.folder === focusRow) focus = row;
        if (focusInfo === entry.folder) focus = info;
      });
      if (!focus) focus = pop.querySelector('.fs-approval-pop__form');
    }
    var close = el('button', 'fs-approval-pop__close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', closeChain);
    pop.appendChild(close);
    card.appendChild(pop);
    // Wide enough for each step on one line (owner's request, December 23, 2026: css .fs-approval-pop is as wide as
    // its rows), and kept on the screen: it opens leftward from the card's corner, so a wide one beside the page's
    // left edge moves right.
    var pad = 12;
    var r = pop.getBoundingClientRect();
    if (r.left < pad) pop.style.right = (-(pad - r.left)) + 'px';
    (focus || close).focus();
  }
  async function change(folder, action, btn, msg) {
    btn.disabled = true;
    msg.textContent = action === 'approve' ? 'Saving your approval…' : 'Taking it back…';
    try {
      var r = await api('POST', { folder: folder, action: action });
      state.forms[folder] = r.form;
      var card = cards.find(function (c) { return foldersOf(c).indexOf(folder) >= 0; });
      closeChain();
      drawBadge(card);
      drawPanel();
      applyFilter();
      var b = card.querySelector('.fs-approval');
      var list = listOf(card);
      // A card that asks first: its menu stays open on that interview, for the next one.
      if (b && list.length > 1 && !card.classList.contains('is-approval-hidden')) openChain(card, b, list, folder, folder);
      else if (b) b.focus();
    } catch (e) {
      msg.textContent = e.message;
      btn.disabled = false;
    }
  }
  // A press in the notes (a dialog of its own, outside the popup) leaves the popup as it is.
  document.addEventListener('click', function (e) { if (pop && !pop.contains(e.target) && !(e.target.closest && e.target.closest('.fs-notes'))) closeChain(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !(window.FormStarNotes && window.FormStarNotes.isOpen())) closeChain(); });

  /* ---- The Approvals panel and its filters ----------------------------------------------- */
  var panel = null;
  // The one group a form is in, for this approver (see the top of this file).
  function groupOf(f) { return f.approved ? 'done' : myTurn(f) ? 'mine' : 'review'; }
  // Counted per interview, once each, however many cards on the page show it.
  function counts() {
    var c = { all: 0, mine: 0, review: 0, done: 0 };
    var seen = {};
    cards.forEach(function (card) {
      foldersOf(card).forEach(function (folder) {
        var f = state.forms[folder];
        if (!f || seen[folder]) return;
        seen[folder] = true;
        c.all++;
        c[groupOf(f)]++;
      });
    });
    return c;
  }
  function drawPanel() {
    var c = counts();
    if (!panel) {
      panel = el('div', 'fs-approvals-panel');
      panel.setAttribute('role', 'group');
      panel.setAttribute('aria-label', 'Approvals');
      var host = document.querySelector('.fs-catalog__main, #available-group') || cards[0].parentNode;
      host.parentNode.insertBefore(panel, host);
    }
    panel.innerHTML = '';
    panel.appendChild(el('p', 'fs-approvals-panel__title', 'Approvals · signed in as ' + me.name));
    [['all', 'All forms', c.all], ['mine', 'Waiting on you', c.mine], ['review', 'Under review', c.review], ['done', 'Fully approved', c.done]].forEach(function (f) {
      var b = el('button', 'fs-approvals-panel__f');
      b.type = 'button';
      b.setAttribute('aria-pressed', filter === f[0] ? 'true' : 'false');
      b.appendChild(document.createTextNode(f[1] + ' '));
      b.appendChild(el('span', 'fs-approvals-panel__n', String(f[2])));
      b.addEventListener('click', function () { filter = f[0]; drawPanel(); applyFilter(); });
      panel.appendChild(b);
    });
    drawDebugSwitch();
  }

  /* ---- The debug log switch ---------------------------------------------------------------- */
  var DEBUG_KEY = 'fs_debug_log';
  function debugKey() { try { return localStorage.getItem(DEBUG_KEY); } catch (e) { return null; } }
  function drawDebugSwitch(msg) {
    var row = panel.querySelector('.fs-approvals-panel__debug');
    if (!row) { row = el('p', 'fs-approvals-panel__debug'); panel.appendChild(row); }
    row.innerHTML = '';
    var on = !!debugKey();
    row.appendChild(el('span', '', on ? 'Debug log: on in this browser. Every FormStar page here records what happens on it. ' : 'Debug log: off in this browser. '));
    var b = el('button', 'fs-approvals-panel__link', on ? 'Turn it off' : 'Turn it on');
    b.type = 'button';
    b.addEventListener('click', function () { (on ? debugOff : debugOn)(b); });
    row.appendChild(b);
    if (msg) row.appendChild(el('span', 'fs-approvals-panel__note', ' ' + msg));
  }
  async function debugOn(b) {
    b.disabled = true;
    try {
      var r = await api('POST', {}, '/api/debug-log/key');
      localStorage.setItem(DEBUG_KEY, r.key);
      // This page too, from now on (the next pages start it from their head).
      if (!window.FormStarDebugLog) { var sc = document.createElement('script'); sc.src = '/js/debug-log.js'; document.head.appendChild(sc); }
      drawDebugSwitch();
    } catch (e) { drawDebugSwitch(e.message); }
  }
  async function debugOff(b) {
    b.disabled = true;
    var k = debugKey();
    try {
      if (window.FormStarDebugLog) window.FormStarDebugLog.stop();
      localStorage.removeItem(DEBUG_KEY);
      await fetch('/api/debug-log/key', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: k }) });
      drawDebugSwitch();
    } catch (e) { drawDebugSwitch('Turned off here; the server didn’t hear it, so the key stays valid until it does.'); }
  }
  // Whether a form is under the filter pressed.
  function inFilter(f) { return filter === 'all' || (!!f && groupOf(f) === filter); }
  // A card shows when any interview it stands for is under the filter; its badge's data-match names
  // those interviews (a card that asks first dims the others in its menu).
  function applyFilter() {
    cards.forEach(function (card) {
      var match = foldersOf(card).filter(function (folder) { return state.forms[folder] && inFilter(state.forms[folder]); });
      var b = card.querySelector('.fs-approval');
      if (b) b.setAttribute('data-match', match.join(' '));
      card.classList.toggle('is-approval-hidden', filter !== 'all' && !match.length);
    });
  }

  /* ---- An approver whose email address isn't confirmed yet ------------------------------
     The server only takes an approval from an address its owner has proved (anyone can type any
     address at sign-up), and says so only to an approver's own account. The link comes from
     Firebase; after it's clicked, a fresh sign-in token carries the confirmation. */
  function drawVerify(note) {
    if (!panel) {
      panel = el('div', 'fs-approvals-panel');
      panel.setAttribute('role', 'group');
      panel.setAttribute('aria-label', 'Approvals');
      var host = document.querySelector('.fs-catalog__main, #available-group') || cards[0].parentNode;
      host.parentNode.insertBefore(panel, host);
    }
    panel.innerHTML = '';
    panel.classList.add('is-verify');
    panel.appendChild(el('p', 'fs-approvals-panel__title', 'Approvals'));
    panel.appendChild(el('p', 'fs-approvals-panel__msg', 'Confirm your email address (' + (user.email || '') + ') to see and give approvals.'));
    var send = el('button', 'fs-approvals-panel__f', 'Send me the link');
    send.type = 'button';
    send.addEventListener('click', async function () {
      send.disabled = true;
      var back = { url: location.origin + location.pathname };
      try {
        try { await user.sendEmailVerification(back); }
        catch (e) { if (/continue-uri|domain/i.test(String(e && e.code))) await user.sendEmailVerification(); else throw e; }
        drawVerify('Sent. Open the email, click the link, then come back and press “I’ve confirmed it”.');
      } catch (e) {
        send.disabled = false;
        drawVerify(/too-many/i.test(String(e && e.code)) ? 'A link was sent a moment ago. Check your inbox (and spam), or try again in a few minutes.' : 'That didn’t send. Try again.');
      }
    });
    var done = el('button', 'fs-approvals-panel__f', 'I’ve confirmed it');
    done.type = 'button';
    done.addEventListener('click', function () { load(true); });
    panel.appendChild(send);
    panel.appendChild(done);
    if (note) panel.appendChild(el('p', 'fs-approvals-panel__note', note));
  }

  async function load(fresh) {
    if (fresh) { try { await user.reload(); await user.getIdToken(true); } catch (e) {} }
    try {
      var data = await api('GET');
      state = data;
      me = data.me;
      // An approver is one of the developers: the cards' "View Form Packet Details" (css: html.fs-developer), and
      // the interviews' developer tools (js/interview.js). Remembered in this browser for this account (js/site.js
      // marks every page from it, the interviews too, which run without Firebase).
      try { localStorage.setItem('fs_developer', String(user.email || '').toLowerCase()); } catch (e2) {}
      document.documentElement.classList.add('fs-developer');
      if (panel) panel.classList.remove('is-verify');
      cards.forEach(drawBadge);
      drawPanel();
      applyFilter();
    } catch (e) {
      // The server said no (not an approver, or the email isn't confirmed yet): not a developer here any more.
      // Offline (no answer): what this browser remembers stands.
      if (e.status) {
        try { localStorage.removeItem('fs_developer'); } catch (e2) {}
        document.documentElement.classList.remove('fs-developer');
      }
      if (!e.verify) return;   /* not an approver, or offline: the catalog stays as the public sees it */
      if (!fresh) return load('auto');   // confirmed in another tab or on the phone since this token was made
      drawVerify(fresh === true ? 'Not confirmed yet. Click the link in the email first.' : '');
    }
  }

  firebase.auth().onAuthStateChanged(function (u) {
    user = u;
    if (!u) return;
    load(false);
  });
  window.FormStarApprovals = { refresh: function () { return user && api('GET').then(function (d) { state = d; me = d.me; cards.forEach(drawBadge); drawPanel(); applyFilter(); }); } };
})();
