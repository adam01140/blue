/* Form approvals on the catalog's form cards (Pages/forms.html, the category pages). Seen only by the
   three approvers (Adam, then Rob, then Rich; owner's request, November 25, 2026), never by the public:
   showing a form as "not approved" would cost the trust the site runs on (PRODUCT.md, principle 1).

   - A badge in the top-right corner of each live form's card: approved by all three, how many of three,
     or none. A tick, a count, or an empty ring. A card that asks first stands for several interviews:
     it lists one badge per interview, each with its form number (December 1, 2026).
   - Which interviews a card stands for comes from its data-forms (scripts/build-catalog.js), not from
     its links: the form numbers under "Includes" link to blank PDFs inside /Forms/ too.
   - Pressing it opens the chain: who approved and when, who it's waiting for, an approval given to an
     earlier version (the form was republished since), and Approve or Take back my approval when it's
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
    if (!r.ok) { var err = new Error(data.error || 'That didn’t work. Try again.'); err.verify = !!data.verify; throw err; }
    return data;
  }

  /* ---- Badges ---------------------------------------------------------------------------- */
  function badge(card, entry, inline) {
    var form = state.forms[entry.folder];
    var b = el('button', 'fs-approval ' + (inline ? 'fs-approval--inline ' : '') + (form.approved ? 'is-approved' : form.count ? 'is-partial' : 'is-none'));
    b.type = 'button';
    b.setAttribute('data-folder', entry.folder);
    b.setAttribute('aria-haspopup', 'dialog');
    var who = inline ? entry.code + (entry.name ? ' (' + entry.name + ')' : '') + ': ' : '';
    b.setAttribute('aria-label', who + label(form) + (myTurn(form) ? ', waiting for you' : '') + '. Show approvals.');
    b.title = who + label(form);
    var mark = form.approved
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>'
      : '<span>' + form.count + '/' + form.steps.length + '</span>';
    b.innerHTML = inline ? '<b></b>' + mark : mark;
    if (inline) b.querySelector('b').textContent = entry.code + (entry.name ? ' · ' + entry.name : '');
    if (myTurn(form)) b.classList.add('is-mine');
    b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); openChain(card, b, entry); });
    return b;
  }
  function drawBadge(card) {
    Array.prototype.forEach.call(card.querySelectorAll('.fs-approval, .fs-approval-list'), function (x) { x.remove(); });
    var list = formsOf(card).filter(function (f) { return state.forms[f.folder]; });
    if (!list.length) return;
    card.classList.add('has-approval');
    if (list.length === 1 && formsOf(card).length === 1) { card.appendChild(badge(card, list[0], false)); return; }
    // A card that asks first: one badge per interview behind it, above its buttons.
    var box = el('div', 'fs-approval-list');
    box.appendChild(el('p', 'fs-approval-list__title', 'Approvals, one per interview'));
    list.forEach(function (f) { box.appendChild(badge(card, f, true)); });
    var foot = card.querySelector('.fs-form-card__foot');
    card.insertBefore(box, foot || null);
  }

  /* ---- The chain, in a small dialog by the badge ----------------------------------------- */
  function closeChain() { if (pop) { pop.remove(); pop = null; } }
  function openChain(card, badge, entry) {
    closeChain();
    var folder = entry.folder;
    var form = state.forms[folder];
    pop = el('div', 'fs-approval-pop');
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Approvals for this form');
    var code = entry.code + (entry.name ? ' (' + entry.name + ')' : '');
    pop.appendChild(el('p', 'fs-approval-pop__title', code + ': ' + label(form)));
    var ol = el('ol', 'fs-approval-pop__steps');
    form.steps.forEach(function (s, i) {
      var li = el('li', s.approved ? 'is-done' : (s.earlierVersion ? 'is-old' : ''));
      li.appendChild(el('span', 'fs-approval-pop__who', (i + 1) + '. ' + s.name + (s.key === me.key ? ' (you)' : '')));
      li.appendChild(el('span', 'fs-approval-pop__what', s.approved ? 'Approved ' + when(s.at)
        : s.earlierVersion ? 'Approved an earlier version (' + when(s.at) + ')' : 'Not yet'));
      ol.appendChild(li);
    });
    pop.appendChild(ol);
    var mine = form.steps.find(function (s) { return s.key === me.key; });
    var msg = el('p', 'fs-approval-pop__msg');
    var act = null;
    if (myTurn(form)) {
      act = el('button', 'fs-btn fs-btn--sm', 'Approve as ' + me.name);
      act.addEventListener('click', function () { change(folder, 'approve', act, msg); });
    } else if (mine && (mine.approved || mine.earlierVersion)) {
      var later = form.steps.slice(form.steps.indexOf(mine) + 1).filter(function (s) { return s.approved || s.earlierVersion; });
      act = el('button', 'fs-btn fs-btn--secondary fs-btn--sm', 'Take back my approval');
      if (later.length) msg.textContent = 'Taking yours back also takes back ' + later.map(function (s) { return s.name; }).join(' and ') + '’s, given after yours.';
      act.addEventListener('click', function () { change(folder, 'revoke', act, msg); });
    } else {
      var waiting = form.steps.find(function (s) { return !s.approved; });
      if (waiting && waiting.key !== me.key) msg.textContent = 'Waiting for ' + waiting.name + '.';
    }
    if (act) pop.appendChild(act);
    pop.appendChild(msg);
    var close = el('button', 'fs-approval-pop__close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', closeChain);
    pop.appendChild(close);
    card.appendChild(pop);
    // By the badge pressed: a card that asks first lists its badges above its buttons.
    if (badge.classList.contains('fs-approval--inline')) {
      var c = card.getBoundingClientRect();
      var r = badge.getBoundingClientRect();
      pop.style.top = Math.round(r.bottom - c.top + 6) + 'px';
      pop.style.right = 'auto';
      pop.style.left = Math.max(0, Math.min(Math.round(r.left - c.left), Math.round(c.width - pop.offsetWidth))) + 'px';
    }
    (act || close).focus();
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
      var b = card.querySelector('.fs-approval[data-folder="' + folder + '"]');
      if (b) b.focus();
    } catch (e) {
      msg.textContent = e.message;
      btn.disabled = false;
    }
  }
  document.addEventListener('click', function (e) { if (pop && !pop.contains(e.target)) closeChain(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeChain(); });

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
  // A card shows when any interview it stands for is in the group; on a card that asks first, the
  // badges of its other interviews are dimmed.
  function applyFilter() {
    cards.forEach(function (card) {
      var on = filter === 'all';
      foldersOf(card).forEach(function (folder) {
        var f = state.forms[folder];
        var mine = filter === 'all' || (!!f && groupOf(f) === filter);
        if (mine && f) on = true;
        var b = card.querySelector('.fs-approval--inline[data-folder="' + folder + '"]');
        if (b) b.classList.toggle('is-dim', !mine);
      });
      card.classList.toggle('is-approval-hidden', !on);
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
      if (panel) panel.classList.remove('is-verify');
      cards.forEach(drawBadge);
      drawPanel();
      applyFilter();
    } catch (e) {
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
