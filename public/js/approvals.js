/* Form approvals on the catalog's form cards (Pages/forms.html, the category pages). Seen only by the
   three approvers (Adam, then Rob, then Rich; owner's request, November 25, 2026), never by the public:
   showing a form as "not approved" would cost the trust the site runs on (PRODUCT.md, principle 1).

   - A badge in the top-right corner of each live form's card: approved by all three, how many of three,
     or none. A tick, a count, or an empty ring.
   - Pressing it opens the chain: who approved and when, who it's waiting for, an approval given to an
     earlier version (the form was republished since), and Approve or Take back my approval when it's
     your turn or your approval.
   - An Approvals panel above the list: how many forms are fully approved, waiting on you, and not yet
     approved, each one a filter over the cards.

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

  function folderOf(card) {
    var a = card.querySelector('a[href*="/Forms/"]');
    var m = a && a.getAttribute('href').match(/\/Forms\/([^/?#]+)\//);
    return m ? m[1] : null;
  }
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

  async function api(method, body) {
    var token = await user.getIdToken();
    var r = await fetch('/api/approvals', {
      method: method,
      headers: Object.assign({ Authorization: 'Bearer ' + token }, body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined
    });
    var data = await r.json().catch(function () { return {}; });
    if (!r.ok) { var err = new Error(data.error || 'That didn’t work. Try again.'); err.verify = !!data.verify; throw err; }
    return data;
  }

  /* ---- Badges ---------------------------------------------------------------------------- */
  function drawBadge(card) {
    var folder = folderOf(card);
    var form = folder && state.forms[folder];
    var old = card.querySelector('.fs-approval');
    if (old) old.remove();
    if (!form) return;
    var b = el('button', 'fs-approval ' + (form.approved ? 'is-approved' : form.count ? 'is-partial' : 'is-none'));
    b.type = 'button';
    b.setAttribute('aria-haspopup', 'dialog');
    b.setAttribute('aria-label', label(form) + (myTurn(form) ? ', waiting for you' : '') + '. Show approvals.');
    b.title = label(form);
    b.innerHTML = form.approved
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>'
      : '<span>' + form.count + '/' + form.steps.length + '</span>';
    if (myTurn(form)) b.classList.add('is-mine');
    b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); openChain(card, b, folder); });
    card.classList.add('has-approval');
    card.appendChild(b);
  }

  /* ---- The chain, in a small dialog by the badge ----------------------------------------- */
  function closeChain() { if (pop) { pop.remove(); pop = null; } }
  function openChain(card, badge, folder) {
    closeChain();
    var form = state.forms[folder];
    pop = el('div', 'fs-approval-pop');
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Approvals for this form');
    var code = (card.querySelector('.fs-form-card__code') || {}).textContent || folder;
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
    (act || close).focus();
  }
  async function change(folder, action, btn, msg) {
    btn.disabled = true;
    msg.textContent = action === 'approve' ? 'Saving your approval…' : 'Taking it back…';
    try {
      var r = await api('POST', { folder: folder, action: action });
      state.forms[folder] = r.form;
      var card = cards.find(function (c) { return folderOf(c) === folder; });
      closeChain();
      drawBadge(card);
      drawPanel();
      applyFilter();
      var b = card.querySelector('.fs-approval');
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
  function counts() {
    var c = { all: 0, mine: 0, open: 0, done: 0 };
    cards.forEach(function (card) {
      var f = state.forms[folderOf(card)];
      if (!f) return;
      c.all++;
      if (f.approved) c.done++; else c.open++;
      if (myTurn(f)) c.mine++;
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
    [['all', 'All forms', c.all], ['mine', 'Waiting on you', c.mine], ['open', 'Not fully approved', c.open], ['done', 'Fully approved', c.done]].forEach(function (f) {
      var b = el('button', 'fs-approvals-panel__f');
      b.type = 'button';
      b.setAttribute('aria-pressed', filter === f[0] ? 'true' : 'false');
      b.appendChild(document.createTextNode(f[1] + ' '));
      b.appendChild(el('span', 'fs-approvals-panel__n', String(f[2])));
      b.addEventListener('click', function () { filter = f[0]; drawPanel(); applyFilter(); });
      panel.appendChild(b);
    });
  }
  function applyFilter() {
    cards.forEach(function (card) {
      var f = state.forms[folderOf(card)];
      var on = filter === 'all' || (f && ((filter === 'mine' && myTurn(f)) || (filter === 'open' && !f.approved) || (filter === 'done' && f.approved)));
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
