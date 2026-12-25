/* Approval notes: an approver's own notes on an interview, opened from its approval chain ("Add Notes", beside
   Approve and Revoke Approval; owner's request, December 23, 2026). A document with a formatting bar: font, size,
   paragraph style, bold, italic, underline, strikethrough, bulleted and numbered lists, indent, quote, text color,
   highlight, link, clear formatting, undo and redo. It saves as you type (and on Done, Escape or Ctrl/Cmd+S) through
   /api/approval-notes/<folder> (website/approval-notes.js): on this Mac into the repository, on www.form-star.com into
   Firebase, and website/scripts/notes-sync.js brings the two together. Only the approver who wrote them sees them.
   View Notes (under Approve or Revoke Approval) opens a menu first: every approver's notes on the form, each there
   even when empty, yours with Edit Notes, the others' with View Notes, which shows them without the bar and can't
   change them (owner's request, December 24, 2026).
   Loaded by js/approvals.js the first time notes are opened. Tested by tools/tests/approval-notes-ui.test.js. */
(function () {
  'use strict';
  if (window.FormStarNotes) return;

  var FONTS = [['Inter', 'Default font'], ['Arial', 'Arial'], ['Georgia', 'Georgia'], ['Times New Roman', 'Times New Roman'], ['Courier New', 'Courier New'], ['Verdana', 'Verdana']];
  var SIZES = [['2', 'Small'], ['3', 'Normal'], ['4', 'Large'], ['5', 'Larger'], ['6', 'Huge']];
  var BLOCKS = [['p', 'Paragraph'], ['h1', 'Heading 1'], ['h2', 'Heading 2'], ['h3', 'Heading 3']];
  var ICON = {
    bold: '<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z"/>',
    italic: '<path d="M14 5h-4M14 19h-4M15 5l-6 14"/>',
    underline: '<path d="M7 4v7a5 5 0 0 0 10 0V4M5 20h14"/>',
    strike: '<path d="M5 12h14M16 6.5C15.2 5 13.8 4.5 12 4.5c-2.5 0-4 1.3-4 3 0 4 8 2.5 8 7 0 1.8-1.7 3-4 3-2 0-3.6-.7-4.4-2.3"/>',
    ul: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2"/><circle cx="4.5" cy="12" r="1.2"/><circle cx="4.5" cy="18" r="1.2"/>',
    ol: '<path d="M10 6h10M10 12h10M10 18h10M4 5l1.5-1v5M3.5 13.5a1.5 1.5 0 1 1 2.2 1.3L3.5 17h3"/>',
    indent: '<path d="M10 6h10M10 12h10M10 18h10M3 8l3 4-3 4"/>',
    outdent: '<path d="M10 6h10M10 12h10M10 18h10M6 8l-3 4 3 4"/>',
    quote: '<path d="M6 17c-1.5 0-2.5-1.2-2.5-3 0-3 2-6 5-7M15 17c-1.5 0-2.5-1.2-2.5-3 0-3 2-6 5-7"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    clear: '<path d="M6 5h12M12 5l-3 14M4 20L20 4"/>',
    undo: '<path d="M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10h-2"/>',
    redo: '<path d="M15 7l5 5-5 5M20 12H9a5 5 0 0 0 0 10h2"/>',
  };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function svg(name) { return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + ICON[name] + '</svg>'; }
  function when(iso) {
    try { var d = new Date(iso); return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ', ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; }
  }

  var box = null;    // the open dialog: { root, doc, ... }

  async function call(method, folder, getToken, body, query) {
    var token = await getToken();
    var r = await fetch('/api/approval-notes/' + encodeURIComponent(folder) + (query || ''), {
      method: method,
      headers: Object.assign({ Authorization: 'Bearer ' + token }, body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined
    });
    var data = await r.json().catch(function () { return {}; });
    if (!r.ok) { var e = new Error(data.error || 'That didn’t work. Try again.'); e.status = r.status; e.data = data; throw e; }
    return data;
  }

  /** Opens the notes for one interview. opts: { folder, title, getToken, onChange(hasWords), returnFocus } */
  function open(opts) {
    if (box) close();
    var root = el('div', 'fs-notes');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'fs-notes-title');
    var panel = el('div', 'fs-notes__panel');
    root.appendChild(panel);

    var head = el('div', 'fs-notes__head');
    var titles = el('div', 'fs-notes__titles');
    var ro = !!opts.readOnly;   // someone else's notes: shown, never changed
    var h = el('h2', 'fs-notes__title', ro ? (opts.ownerName || 'Their') + '’s notes' : 'Your notes');
    if (ro) root.classList.add('fs-notes--read');
    h.id = 'fs-notes-title';
    titles.appendChild(h);
    titles.appendChild(el('p', 'fs-notes__for', opts.title || opts.folder));
    head.appendChild(titles);
    var done = el('button', 'fs-btn fs-btn--sm fs-notes__done', 'Done');
    done.type = 'button';
    head.appendChild(done);
    panel.appendChild(head);

    // The formatting bar.
    var bar = el('div', 'fs-notes__bar');
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Formatting');
    // In groups that never break inside: on a narrow screen whole groups wrap, so no row of buttons ends ragged.
    var into = null;
    function group(label, cls) {
      into = el('span', 'fs-notes__group' + (cls ? ' ' + cls : ''));
      into.setAttribute('role', 'group');
      into.setAttribute('aria-label', label);
      bar.appendChild(into);
    }
    function select(label, list, cls) {
      var s = el('select', 'fs-notes__select ' + cls);
      s.setAttribute('aria-label', label);
      s.title = label;
      list.forEach(function (o) { var op = el('option', '', o[1]); op.value = o[0]; s.appendChild(op); });
      into.appendChild(s);
      return s;
    }
    function button(name, label, cmd, pressable) {
      var b = el('button', 'fs-notes__tool');
      b.type = 'button';
      b.innerHTML = svg(name);
      b.setAttribute('aria-label', label);
      b.title = label;
      b.setAttribute('data-cmd', cmd);
      if (pressable) b.setAttribute('aria-pressed', 'false');
      b.addEventListener('mousedown', function (e) { e.preventDefault(); });   // keep the selection in the document
      into.appendChild(b);
      return b;
    }
    group('Font and paragraph', 'fs-notes__group--lists');
    var font = select('Font', FONTS, 'fs-notes__font');
    var size = select('Text size', SIZES, 'fs-notes__size');
    size.value = '3';
    var block = select('Paragraph style', BLOCKS, 'fs-notes__block');
    group('Text style');
    var tools = {
      bold: button('bold', 'Bold (Ctrl+B)', 'bold', true),
      italic: button('italic', 'Italic (Ctrl+I)', 'italic', true),
      underline: button('underline', 'Underline (Ctrl+U)', 'underline', true),
      strike: button('strike', 'Strikethrough', 'strikeThrough', true),
    };
    group('Lists and quotes');
    tools.ul = button('ul', 'Bulleted list', 'insertUnorderedList', true);
    tools.ol = button('ol', 'Numbered list', 'insertOrderedList', true);
    button('outdent', 'Decrease indent', 'outdent');
    button('indent', 'Increase indent', 'indent');
    button('quote', 'Quote', 'quote');
    group('Color, link and clearing');
    function colorPick(label, cls, initial, cmd) {
      var wrap = el('label', 'fs-notes__color ' + cls);
      wrap.title = label;
      var sw = el('span', 'fs-notes__swatch');
      var inp = el('input');
      inp.type = 'color';
      inp.value = initial;
      inp.setAttribute('aria-label', label);
      inp.setAttribute('data-cmd', cmd);
      wrap.appendChild(el('span', 'fs-notes__color-name', cls === 'fs-notes__ink' ? 'A' : ''));
      wrap.appendChild(sw);
      wrap.appendChild(inp);
      sw.style.background = initial;
      into.appendChild(wrap);
      return inp;
    }
    var ink = colorPick('Text color', 'fs-notes__ink', '#0b2447', 'foreColor');
    var mark = colorPick('Highlight', 'fs-notes__mark', '#fff3a3', 'hiliteColor');
    button('link', 'Link', 'link');
    button('clear', 'Clear formatting', 'removeFormat');
    group('Undo and redo');
    button('undo', 'Undo (Ctrl+Z)', 'undo');
    button('redo', 'Redo (Ctrl+Shift+Z)', 'redo');
    if (!ro) panel.appendChild(bar);

    var doc = el('div', 'fs-notes__doc');
    doc.setAttribute('contenteditable', 'true');
    doc.setAttribute('role', 'textbox');
    doc.setAttribute('aria-multiline', 'true');
    doc.setAttribute('aria-label', 'Your notes');
    doc.setAttribute('data-placeholder', 'Write your notes here.');
    doc.setAttribute('spellcheck', 'true');
    var page = el('div', 'fs-notes__page');
    page.appendChild(doc);
    panel.appendChild(page);

    var foot = el('div', 'fs-notes__foot');
    var status = el('p', 'fs-notes__status', 'Loading your notes…');
    status.setAttribute('role', 'status');
    var where = el('p', 'fs-notes__where', '');
    foot.appendChild(status);
    foot.appendChild(where);
    var choice = el('div', 'fs-notes__choice');
    choice.hidden = true;
    foot.appendChild(choice);
    panel.appendChild(foot);

    document.body.appendChild(root);
    document.documentElement.classList.add('fs-notes-open');

    var state = { base: undefined, dirty: false, saving: false, timer: null, loaded: false, failed: false };
    box = { root: root, doc: doc, state: state, opts: opts };

    function setStatus(text, kind) { status.textContent = text; status.setAttribute('data-kind', kind || ''); }
    function exec(cmd, value) {
      doc.focus();
      try { document.execCommand('styleWithCSS', false, cmd === 'hiliteColor'); } catch (e) {}
      document.execCommand(cmd, false, value == null ? null : value);
      try { document.execCommand('styleWithCSS', false, false); } catch (e) {}
      changed();
      refreshBar();
    }
    function refreshBar() {
      Object.keys(tools).forEach(function (k) {
        var cmd = tools[k].getAttribute('data-cmd');
        var on = false;
        try { on = document.queryCommandState(cmd); } catch (e) {}
        tools[k].setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      try {
        var f = String(document.queryCommandValue('fontName') || '').replace(/["']/g, '').split(',')[0].trim();
        var hit = FONTS.filter(function (x) { return x[0].toLowerCase() === f.toLowerCase(); })[0];
        font.value = hit ? hit[0] : 'Inter';
        var s = String(document.queryCommandValue('fontSize') || '3');
        size.value = SIZES.some(function (x) { return x[0] === s; }) ? s : '3';
        var b = String(document.queryCommandValue('formatBlock') || 'p').toLowerCase().replace(/[<>]/g, '');
        block.value = BLOCKS.some(function (x) { return x[0] === b; }) ? b : 'p';
      } catch (e) {}
    }
    bar.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('button.fs-notes__tool');
      if (!b) return;
      var cmd = b.getAttribute('data-cmd');
      if (cmd === 'quote') {
        var inQuote = String(document.queryCommandValue('formatBlock') || '').toLowerCase().indexOf('blockquote') >= 0;
        exec('formatBlock', inQuote ? 'p' : 'blockquote');
      } else if (cmd === 'link') {
        var url = window.prompt('Link address (starting with https://):', 'https://');
        if (url && /^(https?:\/\/|mailto:)/i.test(url.trim())) exec('createLink', url.trim());
      } else exec(cmd);
    });
    font.addEventListener('change', function () { exec('fontName', font.value); });
    size.addEventListener('change', function () { exec('fontSize', size.value); });
    block.addEventListener('change', function () { exec('formatBlock', block.value); });
    [ink, mark].forEach(function (inp) {
      inp.addEventListener('input', function () { inp.parentNode.querySelector('.fs-notes__swatch').style.background = inp.value; });
      inp.addEventListener('change', function () { exec(inp.getAttribute('data-cmd'), inp.value); });
    });
    var onSel = function () { if (box && document.activeElement === doc) refreshBar(); };
    document.addEventListener('selectionchange', onSel);
    box.onSel = onSel;

    function changed() {
      if (!state.loaded) return;
      state.dirty = true;
      setStatus('Not saved yet…', 'pending');
      clearTimeout(state.timer);
      state.timer = setTimeout(save, 1200);
    }
    doc.addEventListener('input', changed);
    doc.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) { e.preventDefault(); save(); }
    });
    // A pasted page keeps its words, not its styling (what the bar can't make is dropped on the server anyway).
    doc.addEventListener('paste', function (e) {
      var t = e.clipboardData && e.clipboardData.getData('text/plain');
      if (t == null) return;
      e.preventDefault();
      document.execCommand('insertText', false, t);
    });

    async function save(force) {
      if (!state.loaded || state.failed) return true;
      if (!state.dirty && !force) return true;
      if (state.saving) { state.again = true; return false; }
      clearTimeout(state.timer);
      state.saving = true;
      state.dirty = false;
      setStatus('Saving…', 'pending');
      try {
        var r = await call('PUT', opts.folder, opts.getToken, { html: doc.innerHTML, base: state.base === undefined ? null : state.base });
        state.base = r.updatedAt;
        setStatus('Saved ' + when(r.updatedAt) + '.', 'ok');
        if (opts.onChange) opts.onChange(!!r.words);
        state.saving = false;
        if (state.again) { state.again = false; return save(); }
        return true;
      } catch (e) {
        state.saving = false;
        state.dirty = true;
        if (e.status === 409) { conflict(e.data || {}); return false; }
        setStatus('Not saved: ' + e.message, 'error');
        return false;
      }
    }
    // Saved somewhere else since this one opened: keep mine, or take theirs. Nothing goes until the person says.
    function conflict(theirs) {
      setStatus('These notes were changed somewhere else (' + (theirs.updatedAt ? when(theirs.updatedAt) : 'just now') + '). Which do you want to keep?', 'error');
      choice.innerHTML = '';
      choice.hidden = false;
      var keep = el('button', 'fs-btn fs-btn--sm', 'Keep mine');
      keep.type = 'button';
      var take = el('button', 'fs-btn fs-btn--secondary fs-btn--sm', 'Show the other copy');
      take.type = 'button';
      // Either way the focus goes back to the document (the buttons it was on go away).
      keep.addEventListener('click', function () { state.base = theirs.updatedAt; choice.hidden = true; state.dirty = true; doc.focus(); save(true); });
      take.addEventListener('click', function () { doc.innerHTML = theirs.html || ''; state.base = theirs.updatedAt; state.dirty = false; choice.hidden = true; doc.focus(); setStatus('Showing the other copy (' + when(theirs.updatedAt) + ').', 'ok'); });
      choice.appendChild(keep);
      choice.appendChild(take);
    }
    box.save = save;

    done.addEventListener('click', function () { close(); });
    root.addEventListener('mousedown', function (e) { if (e.target === root) close(); });
    // Escape closes it wherever the focus is (a button that went away leaves it on the page behind).
    document.addEventListener('keydown', box.esc = function (e) {
      if (e.key === 'Escape' && box && box.root === root) { e.preventDefault(); e.stopPropagation(); close(); }
    }, true);
    root.addEventListener('keydown', function (e) {
      if (e.key !== 'Tab') return;
      // Focus stays in the dialog.
      var f = Array.prototype.filter.call(root.querySelectorAll('button, select, input, [contenteditable="true"]'), function (x) { return !x.disabled && x.offsetParent !== null; });
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    window.addEventListener('beforeunload', box.unload = function (e) { if (state.dirty || state.saving) { e.preventDefault(); e.returnValue = ''; } });

    doc.setAttribute('contenteditable', 'false');
    if (ro) {
      var n = opts.note || {};
      doc.innerHTML = n.html || '';
      doc.setAttribute('aria-label', (opts.ownerName || 'Their') + '’s notes');
      doc.setAttribute('aria-readonly', 'true');
      doc.setAttribute('tabindex', '0');
      doc.setAttribute('data-placeholder', (opts.ownerName || 'They') + ' hasn’t written any notes on this form yet.');
      setStatus(n.updatedAt ? 'Last saved ' + when(n.updatedAt) + '.' : 'No notes yet.', 'ok');
      where.textContent = 'Only ' + (opts.ownerName || 'they') + ' can change these notes.';
      setTimeout(function () { done.focus(); }, 0);
      return;
    }
    call('GET', opts.folder, opts.getToken).then(function (r) {
      if (!box || box.doc !== doc) return;
      doc.innerHTML = r.html || '';
      state.base = r.updatedAt;
      state.loaded = true;
      doc.setAttribute('contenteditable', 'true');
      setStatus(r.updatedAt ? 'Last saved ' + when(r.updatedAt) + '.' : 'Nothing written yet.', 'ok');
      where.textContent = 'The other approvers can read these notes; only you can change them. ' + (r.store === 'repo'
        ? 'On this Mac they’re saved in the FormStar repository; git push sends them to Firebase, and the website’s changes come back here.'
        : 'They’re saved to Firebase; on the Mac, git pull brings them into the repository.');
      try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (e) {}
      doc.focus();
      // The cursor at the end of what's there.
      var range = document.createRange();
      range.selectNodeContents(doc);
      range.collapse(false);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      refreshBar();
    }).catch(function (e) {
      if (!box || box.doc !== doc) return;
      state.failed = true;
      setStatus('Your notes didn’t load: ' + e.message, 'error');
    });
    setTimeout(function () { (state.loaded ? doc : done).focus(); }, 0);
  }

  async function close() {
    if (!box) return;
    var b = box;
    if (b.state.dirty || b.state.saving) {
      var ok = await b.save(true);
      if (!ok && b.state.dirty) return;   // the message says why; the dialog stays
    }
    clearTimeout(b.state.timer);
    document.removeEventListener('selectionchange', b.onSel);
    document.removeEventListener('keydown', b.esc, true);
    window.removeEventListener('beforeunload', b.unload);
    b.root.remove();
    document.documentElement.classList.remove('fs-notes-open');
    box = null;
    if (b.opts.onClose) { b.opts.onClose(); return; }   // back to the menu it came from
    if (b.opts.returnFocus && b.opts.returnFocus.focus) b.opts.returnFocus.focus();
  }

  /* ---- The menu: every approver's notes on the form ------------------------------------------- */
  var list = null;   // the open menu: { root, opts }
  function textOf(html) { var d = document.createElement('div'); d.innerHTML = html || ''; return (d.innerText || d.textContent || '').replace(/\s+/g, ' ').trim(); }
  function closeMenu(back) {
    if (!list) return;
    var m = list;
    document.removeEventListener('keydown', m.esc, true);
    m.root.remove();
    document.documentElement.classList.remove('fs-notes-open');
    list = null;
    if (back && m.opts.returnFocus && m.opts.returnFocus.focus) m.opts.returnFocus.focus();
  }
  /** opts: { folder, title, getToken, returnFocus } */
  function menu(opts) {
    if (list) closeMenu(false);
    var root = el('div', 'fs-notes fs-notes--menu');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'fs-notes-menu-title');
    var panel = el('div', 'fs-notes__panel fs-notes__panel--menu');
    root.appendChild(panel);
    var head = el('div', 'fs-notes__head');
    var titles = el('div', 'fs-notes__titles');
    var h = el('h2', 'fs-notes__title', 'Notes');
    h.id = 'fs-notes-menu-title';
    titles.appendChild(h);
    titles.appendChild(el('p', 'fs-notes__for', opts.title || opts.folder));
    head.appendChild(titles);
    var shut = el('button', 'fs-btn fs-btn--secondary fs-btn--sm fs-notes__done', 'Close');
    shut.type = 'button';
    head.appendChild(shut);
    panel.appendChild(head);
    var ul = el('ul', 'fs-notes__people');
    ul.setAttribute('aria-label', 'Each approver’s notes');
    var wait = el('p', 'fs-notes__status', 'Loading the notes…');
    wait.setAttribute('role', 'status');
    panel.appendChild(ul);
    panel.appendChild(wait);
    document.body.appendChild(root);
    document.documentElement.classList.add('fs-notes-open');
    list = { root: root, opts: opts };
    shut.addEventListener('click', function () { closeMenu(true); });
    root.addEventListener('mousedown', function (e) { if (e.target === root) closeMenu(true); });
    document.addEventListener('keydown', list.esc = function (e) {
      if (e.key === 'Escape' && list && list.root === root) { e.preventDefault(); e.stopPropagation(); closeMenu(true); }
    }, true);
    setTimeout(function () { shut.focus(); }, 0);
    call('GET', opts.folder, opts.getToken, null, '?all=1').then(function (r) {
      if (!list || list.root !== root) return;
      wait.remove();
      (r.notes || []).forEach(function (n) {
        var li = el('li', 'fs-notes__person' + (n.mine ? ' is-mine' : ''));
        li.setAttribute('data-approver', n.approver);
        var who = el('div', 'fs-notes__who');
        who.appendChild(el('p', 'fs-notes__name', n.name + (n.mine ? ' (you)' : '')));
        who.appendChild(el('p', 'fs-notes__when', n.words ? 'Last saved ' + when(n.updatedAt) : 'No notes yet'));
        var t = textOf(n.html);
        if (t) who.appendChild(el('p', 'fs-notes__preview', t.length > 140 ? t.slice(0, 140).replace(/\s+\S*$/, '') + '…' : t));
        li.appendChild(who);
        var b = el('button', 'fs-btn fs-btn--sm' + (n.mine ? '' : ' fs-btn--secondary'), n.mine ? 'Edit Notes' : 'View Notes');
        b.type = 'button';
        b.setAttribute('aria-label', (n.mine ? 'Edit your notes' : 'View ' + n.name + '’s notes'));
        b.addEventListener('click', function () {
          closeMenu(false);
          var back = function () { menu(opts); };
          if (n.mine) open({ folder: opts.folder, title: opts.title, getToken: opts.getToken, onClose: back });
          else open({ folder: opts.folder, title: opts.title, getToken: opts.getToken, readOnly: true, note: n, ownerName: n.name, onClose: back });
        });
        li.appendChild(b);
        ul.appendChild(li);
      });
      var first = ul.querySelector('.is-mine button') || ul.querySelector('button');
      if (first) first.focus();
    }).catch(function (e) {
      if (!list || list.root !== root) return;
      wait.textContent = 'The notes didn’t load: ' + e.message;
      wait.setAttribute('data-kind', 'error');
    });
  }

  window.FormStarNotes = { open: open, menu: menu, close: close, isOpen: function () { return !!box || !!list; } };
})();
