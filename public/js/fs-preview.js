/**
 * FormStarPreview: a packet's documents, as one list, then each document's pages, drawn in the page.
 *
 * One list for every place that shows a packet's documents (owner's request, December 1, 2026: "make sure
 * they are both hooked up to the same source of truth so that i can change how it looks and it will change
 * both"): the finish screen's Preview my forms (js/my-documents.js), My Forms' Preview all (forms.js
 * fsPreviewDocuments) and a card's Includes links (js/packet-details.js). The list:
 *   - is headed by the packet's form number and name ("FW-001 / Request to Waive Court Fees");
 *   - puts the main forms first, then attachments and added forms ("Goes with FW-001"), then blank forms
 *     (data/packet-extras.json; headed "Blank forms", not "to serve", since December 31, 2026: SC-109 is filed
 *     and SC-107 goes to a witness, and each form's note says what it is for), then other files (uploads, Your Filing Checklist.pdf), whatever order the
 *     files were made or saved in (arrange, below: My Forms' Preview all
 *     showed an MC-025 attachment page first, because the packet's main form is made last);
 *   - shows a small picture of each document's first page, and its page count.
 * Pressing a document shows its pages; "All forms" goes back to the list; the arrows on screen and the left
 * and right arrow keys step between documents in the list's order.
 *
 *   FormStarPreview.open({
 *     code: 'FW-002', title: 'Request to Waive Additional Court Fees',
 *     files: [{ name: 'FW-002 ….pdf', load: () => Promise<Uint8Array>, url: '<its address>',
 *               label: '<shown name>', group: 'main' | 'added' | 'other', goesWith: 'FW-001', order: 3 }, …],
 *     view: 'list' (the default with several files) or 'file' (straight to one: at),
 *     at: <which file, in the order given>, from: <the button to give focus back to>,
 *     noun: 'Form' (default 'Document'), loading: <what it says while a file comes>
 *   });
 * A file without group or label is placed by its name (arrange): "MC-025 Attachment, FW-001, …" is an
 * attachment that goes with FW-001; a name that starts with a form number is a main form; anything else is
 * another file. FormStarPreview.arrange(files) gives that order to anyone else who lists them.
 *
 * Each page is drawn by pdf.js (the copy the site serves at /vendor/pdfjs-legacy, server.js), not shown in a
 * frame: Chrome on Android shows nothing for a PDF in a frame, and an iPhone shows its first page only. Each
 * drawn page becomes a picture and its drawing surface is let go, because an iPhone stops drawing once a page
 * holds too much canvas. If pdf.js can't load or a file can't be read, it says so and offers the file's own
 * address. Tests: tools/tests/my-forms-preview.test.js, form-cards.test.js, my-documents.test.js.
 */
(function () {
  'use strict';
  var HERE = (document.currentScript && document.currentScript.src) || location.href;
  var PDFJS = new URL('../vendor/pdfjs-legacy/pdf.min.mjs', HERE).href;
  var WORKER = new URL('../vendor/pdfjs-legacy/pdf.worker.min.mjs', HERE).href;
  var MAX_PIXELS = 4.2e6;   // per page picture: about 1450 x 1880 for a letter page, sharp on a phone
  var THUMB_W = 64;         // the list's first-page pictures, CSS pixels wide

  var lib = null;
  function pdfjs() {
    if (!lib) {
      lib = import(PDFJS).then(function (m) {
        m.GlobalWorkerOptions.workerSrc = WORKER;
        return m;
      });
      lib.catch(function () { lib = null; });   // a dropped connection: the next try loads it again
    }
    return lib;
  }

  /* ---- Which document goes where ---------------------------------------------------------- */
  var GROUPS = [['main', 'Main forms'], ['added', 'Attachments and added forms'], ['serve', 'Blank forms'], ['other', 'Other files']];
  var RANK = { main: 0, added: 1, serve: 2, other: 3 };
  var CODE = /^([A-Z]{1,5}-\d{2,4}[A-Z]?(?:\([A-Z0-9-]+\))?)/;
  // A blank the packet hands over ends with its kind's words (data/packet-extras.json "_kinds"): "blank copy to serve",
  // "serve with your papers", "for the person who serves", "blank to fill in and file", "blank, if you need a witness or
  // papers". Every kind but two starts with "blank", so a new one is placed here too. December 31, 2026: "blank to fill
  // in and file" was missing, and a saved SC-109 or SC-107 was listed under Main forms. tools/tests/packet-extras.test.js
  // holds every kind's words to this pattern. January 1, 2027: "read before you sign" (GC-346-INFO, which each proposed
  // conservator reads before signing GC-348), checked before "info": it is an information sheet that is not served.
  var BLANK_END = / - (blank\b.*|serve with your papers|for the person who serves|read before you sign)$/i;
  function place(f) {
    var name = String(f.name || '').replace(/\.pdf$/i, '');
    var att = name.match(/^MC-025 Attachment,\s*(.+)$/i);
    var label = f.label || (att ? att[1] : name.replace(BLANK_END, '')) || 'Document';
    // A blank form (js/my-documents.js names it "<code> <title> - <its kind's words>").
    var serve = BLANK_END.test(name);
    var group = RANK[f.group] != null ? f.group : (serve ? 'serve' : att ? 'added' : CODE.test(name) ? 'main' : 'other');
    var goesWith = f.goesWith || (att ? ((att[1].match(CODE) || [])[1] || '') : '');
    var note = f.note || (serve ? (/read before you sign/i.test(name) ? 'Read it before you sign' : /info|serve with/i.test(name) ? 'Serve it with your papers' : /person who serves/i.test(name) ? 'For the person who serves'
      : /fill in and file/i.test(name) ? 'Fill it in and file it' : /witness or papers/i.test(name) ? 'Only if you need a witness or papers' : 'Serve a blank copy with your papers') : '');
    return { label: label, group: group, goesWith: group === 'added' ? goesWith : '', note: group === 'serve' ? note : '' };
  }
  function arrange(files) {
    return files.map(function (f, i) { var p = place(f); return Object.assign({}, f, p, { given: i }); })
      .sort(function (a, b) {
        if (RANK[a.group] !== RANK[b.group]) return RANK[a.group] - RANK[b.group];
        var ao = typeof a.order === 'number' ? a.order : a.given, bo = typeof b.order === 'number' ? b.order : b.given;
        return ao - bo || a.given - b.given;
      });
  }

  /* ---- The dialog -------------------------------------------------------------------------- */
  var ui = null;
  var state = null;   // { files, at, view, run, cache, thumbs, from, noun, loading }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function icon(id) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    var use = document.createElementNS(ns, 'use');
    use.setAttribute('href', '#' + id);
    svg.appendChild(use);
    return svg;
  }

  function build() {
    var d = el('dialog', 'fs-preview');
    d.id = 'fs-preview';
    d.setAttribute('aria-labelledby', 'fs-preview-title');

    var bar = el('div', 'fs-preview__bar');
    var head = el('div', 'fs-preview__head');
    var code = el('p', 'fs-preview__code');
    var title = el('h2', 'fs-preview__title');
    title.id = 'fs-preview-title';
    head.appendChild(code);
    head.appendChild(title);
    var close = el('button', 'fs-iconbtn fs-preview__close');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close preview');
    close.appendChild(icon('i-close'));
    bar.appendChild(head);
    bar.appendChild(close);

    // The list of documents.
    var list = el('div', 'fs-preview__list');
    list.tabIndex = -1;
    var count = el('p', 'fs-preview__count');
    list.appendChild(count);
    var groups = el('div', 'fs-preview__groups');
    list.appendChild(groups);

    // One document: back to the list, which one of how many, and the arrows.
    var nav = el('div', 'fs-preview__nav');
    var back = el('button', 'fs-preview__back');
    back.type = 'button';
    back.appendChild(icon('i-chev'));
    back.appendChild(document.createTextNode('All forms'));
    var where = el('span', 'fs-preview__where');
    var prev = el('button', 'fs-iconbtn fs-preview__step');
    prev.type = 'button';
    prev.appendChild(icon('i-chev'));
    var next = el('button', 'fs-iconbtn fs-preview__step fs-preview__step--next');
    next.type = 'button';
    next.appendChild(icon('i-chev'));
    var steps = el('div', 'fs-preview__steps');
    steps.appendChild(where);
    steps.appendChild(prev);
    steps.appendChild(next);
    // "All forms" and the document's name together on the left, which one of how many and the arrows on the
    // right (owner's report, December 1, 2026: "All forms" sat centered, its name on a line of its own).
    var left = el('div', 'fs-preview__left');
    var name = el('h3', 'fs-preview__name');
    left.appendChild(back);
    left.appendChild(name);
    nav.appendChild(left);
    nav.appendChild(steps);
    var status = el('p', 'fs-preview__status');
    status.setAttribute('role', 'status');
    var pages = el('div', 'fs-preview__pages');
    pages.tabIndex = 0;
    pages.setAttribute('aria-label', 'Pages');
    var file = el('div', 'fs-preview__file');
    file.appendChild(nav);
    file.appendChild(status);
    file.appendChild(pages);

    d.appendChild(bar);
    d.appendChild(list);
    d.appendChild(file);
    document.body.appendChild(d);

    close.addEventListener('click', shut);
    back.addEventListener('click', function () { showList(state.at); });
    prev.addEventListener('click', function () { show(state.at - 1); });
    next.addEventListener('click', function () { show(state.at + 1); });
    // A click on the dark backdrop (the dialog itself, outside its content) closes it.
    d.addEventListener('click', function (e) {
      if (e.target !== d) return;
      var r = d.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) shut();
    });
    // A browser without <dialog> (before Safari 15.4): Escape closes it all the same.
    if (typeof d.showModal !== 'function') document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && state) shut(); });
    // On a document, the left and right arrow keys step between documents, like the arrows on screen.
    d.addEventListener('keydown', function (e) {
      if (!state || state.view !== 'file' || state.files.length < 2 || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowLeft' && state.at > 0) { e.preventDefault(); show(state.at - 1); }
      else if (e.key === 'ArrowRight' && state.at < state.files.length - 1) { e.preventDefault(); show(state.at + 1); }
    });
    d.addEventListener('close', function () {
      if (state) {
        state.run++;
        state.thumbRun++;
        clearPages();
        clearThumbs();
        var from = state.from;
        state = null;
        document.documentElement.classList.remove('fs-preview-open');
        if (from && from.isConnected) { try { from.focus(); } catch (e) {} }
      }
    });
    ui = { dialog: d, code: code, title: title, list: list, count: count, groups: groups, file: file, nav: nav, back: back, steps: steps, where: where, prev: prev, next: next, name: name, pages: pages, status: status };
  }

  function shut() {
    if (!ui) return;
    if (typeof ui.dialog.close === 'function') { if (ui.dialog.open) ui.dialog.close(); return; }
    ui.dialog.removeAttribute('open');
    ui.dialog.dispatchEvent(new Event('close'));
  }

  function clearPages() {
    Array.prototype.forEach.call(ui.pages.querySelectorAll('img'), function (img) {
      if (img.src.indexOf('blob:') === 0) URL.revokeObjectURL(img.src);
    });
    ui.pages.textContent = '';
  }
  function clearThumbs() {
    Array.prototype.forEach.call(ui.groups.querySelectorAll('img'), function (img) {
      if (img.src.indexOf('blob:') === 0) URL.revokeObjectURL(img.src);
    });
    ui.groups.textContent = '';
  }

  function say(text, link) {
    ui.status.textContent = text || '';
    ui.status.hidden = !text;
    if (link) {
      ui.status.appendChild(document.createTextNode(' '));
      var a = el('a', null, link.text);
      a.href = link.href;
      a.target = '_blank';
      a.rel = 'noopener';
      ui.status.appendChild(a);
    }
  }

  // A file's bytes, fetched once while the preview is open.
  function bytesOf(i) {
    if (!state.cache[i]) {
      var p = Promise.resolve().then(state.files[i].load);
      p.catch(function () {});
      state.cache[i] = p;
    }
    return state.cache[i];
  }

  function toPicture(canvas) {
    return new Promise(function (resolve) {
      if (canvas.toBlob) canvas.toBlob(function (b) { resolve(b ? URL.createObjectURL(b) : canvas.toDataURL('image/png')); }, 'image/png');
      else resolve(canvas.toDataURL('image/png'));
    });
  }
  function pagesWord(n) { return n + (n === 1 ? ' page' : ' pages'); }

  /* ---- The list ------------------------------------------------------------------------------ */
  function showList(focusAt) {
    if (!state) return;
    state.view = 'list';
    state.run++;
    clearPages();
    ui.list.hidden = false;
    ui.file.hidden = true;
    ui.dialog.classList.add('is-list');
    ui.dialog.classList.remove('is-file');
    if (!ui.groups.children.length) drawList();
    var b = ui.groups.querySelector('[data-i="' + (focusAt || 0) + '"]');
    if (b) { try { b.focus({ preventScroll: focusAt == null }); } catch (e) { b.focus(); } }
  }
  function drawList() {
    var n = state.files.length;
    ui.count.textContent = n + (n === 1 ? ' document' : ' documents');
    GROUPS.forEach(function (g) {
      var mine = [];
      state.files.forEach(function (f, i) { if (f.group === g[0]) mine.push(i); });
      if (!mine.length) return;
      var sec = el('section', 'fs-preview__group');
      var h = el('h3', 'fs-preview__group-title', g[1]);
      h.id = 'fs-preview-g-' + g[0];
      sec.setAttribute('aria-labelledby', h.id);
      sec.appendChild(h);
      var ul = el('ul', 'fs-preview__files');
      mine.forEach(function (i) {
        var f = state.files[i];
        var li = el('li');
        var b = el('button', 'fs-preview__doc');
        b.type = 'button';
        b.setAttribute('data-i', String(i));
        var thumb = el('span', 'fs-preview__thumb is-loading');
        thumb.setAttribute('aria-hidden', 'true');
        var text = el('span', 'fs-preview__doc-text');
        text.appendChild(el('span', 'fs-preview__doc-name', f.label));
        var lead = f.goesWith ? 'Goes with ' + f.goesWith : (f.note || '');
        var meta = el('span', 'fs-preview__doc-meta', lead);
        text.appendChild(meta);
        b.appendChild(thumb);
        b.appendChild(text);
        b.appendChild(icon('i-chev'));
        b.addEventListener('click', function () { show(i); });
        li.appendChild(b);
        ul.appendChild(li);
      });
      sec.appendChild(ul);
      ui.groups.appendChild(sec);
    });
    thumbs();
  }
  // Each document's first page, small, one after another (the bytes are kept for when it's opened).
  async function thumbs() {
    var run = ++state.thumbRun;
    var m;
    try { m = await pdfjs(); } catch (e) { return; }
    for (var i = 0; i < state.files.length; i++) {
      if (!state || run !== state.thumbRun) return;
      var b = ui.groups.querySelector('[data-i="' + i + '"]');
      if (!b) continue;
      var box = b.querySelector('.fs-preview__thumb');
      var meta = b.querySelector('.fs-preview__doc-meta');
      var doc = null;
      try {
        var bytes = await bytesOf(i);
        if (!state || run !== state.thumbRun) return;
        doc = await m.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
        var page = await doc.getPage(1);
        var base = page.getViewport({ scale: 1 });
        var dpr = Math.min(window.devicePixelRatio || 1, 2);
        var vp = page.getViewport({ scale: (THUMB_W * dpr * 1.5) / base.width });
        var canvas = document.createElement('canvas');
        canvas.width = Math.floor(vp.width);
        canvas.height = Math.floor(vp.height);
        var ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: vp, annotationMode: m.AnnotationMode.ENABLE }).promise;
        page.cleanup();
        var src = await toPicture(canvas);
        canvas.width = canvas.height = 0;
        if (!state || run !== state.thumbRun) { if (src.indexOf('blob:') === 0) URL.revokeObjectURL(src); return; }
        var img = el('img');
        img.alt = '';
        img.src = src;
        box.textContent = '';
        box.appendChild(img);
        box.classList.remove('is-loading');
        var pages = pagesWord(doc.numPages);
        var lead2 = state.files[i].goesWith ? 'Goes with ' + state.files[i].goesWith : (state.files[i].note || '');
        meta.textContent = lead2 ? lead2 + ' · ' + pages : pages;
      } catch (err) {
        box.classList.remove('is-loading');
        box.classList.add('is-missing');
      } finally {
        if (doc) doc.destroy();
      }
    }
  }

  /* ---- One document ---------------------------------------------------------------------------- */
  async function show(i) {
    if (!state || i < 0 || i >= state.files.length) return;
    state.at = i;
    state.view = 'file';
    var run = ++state.run;
    var f = state.files[i];
    var many = state.files.length > 1;
    ui.list.hidden = true;
    ui.file.hidden = false;
    ui.dialog.classList.add('is-file');
    ui.dialog.classList.remove('is-list');
    // One document: its name only (no list to go back to, nothing to step to).
    ui.back.hidden = !many;
    ui.steps.hidden = !many;
    ui.where.textContent = many ? (i + 1) + ' of ' + state.files.length : '';
    ui.prev.disabled = i === 0;
    ui.next.disabled = i === state.files.length - 1;
    ui.name.textContent = f.label;
    clearPages();
    ui.pages.scrollTop = 0;
    // Into the document (the row pressed in the list is hidden now): the arrow keys step from here.
    if (!ui.file.contains(document.activeElement)) { try { ui.pages.focus({ preventScroll: true }); } catch (e) { ui.pages.focus(); } }
    say(state.loading);
    var doc = null;
    try {
      var got = await Promise.all([pdfjs(), bytesOf(i)]);
      if (run !== state.run) return;
      var m = got[0];
      // pdf.js hands the bytes to its worker, which leaves them empty here: it gets a copy.
      doc = await m.getDocument({ data: got[1].slice(), isEvalSupported: false }).promise;
      if (run !== state.run) { doc.destroy(); return; }
      var n = doc.numPages;
      var canvas = document.createElement('canvas');
      var ctx = canvas.getContext('2d');
      var wide = Math.max(320, Math.min(ui.pages.clientWidth || 800, 1000) - 2);
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      for (var p = 1; p <= n; p++) {
        say('Showing page ' + p + ' of ' + n + '…');
        var page = await doc.getPage(p);
        var base = page.getViewport({ scale: 1 });
        var scale = (wide * Math.max(dpr, 1.5)) / base.width;
        if (base.width * base.height * scale * scale > MAX_PIXELS) scale = Math.sqrt(MAX_PIXELS / (base.width * base.height));
        var vp = page.getViewport({ scale: scale });
        canvas.width = Math.floor(vp.width);
        canvas.height = Math.floor(vp.height);
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        // AnnotationMode.ENABLE: the filled-in answers (form fields' own appearance) are drawn too.
        await page.render({ canvasContext: ctx, viewport: vp, annotationMode: m.AnnotationMode.ENABLE }).promise;
        page.cleanup();
        var src = await toPicture(canvas);
        if (run !== state.run) { if (src.indexOf('blob:') === 0) URL.revokeObjectURL(src); doc.destroy(); return; }
        var img = el('img', 'fs-preview__page');
        img.alt = 'Page ' + p + ' of ' + n + ' of ' + f.label;
        img.width = canvas.width;
        img.height = canvas.height;
        img.src = src;
        ui.pages.appendChild(img);
      }
      canvas.width = canvas.height = 0;   // let the drawing surface go (an iPhone counts every one)
      say('');
      ui.pages.setAttribute('aria-label', pagesWord(n) + ' of ' + f.label);
      if (many && i < state.files.length - 1) {
        var more = el('button', 'fs-btn fs-btn--secondary fs-btn--block fs-preview__more', 'Next: ' + state.files[i + 1].label + ' ');
        more.type = 'button';
        more.appendChild(icon('i-arrow'));
        more.addEventListener('click', function () { show(i + 1); });
        ui.pages.appendChild(more);
      }
    } catch (err) {
      if (!state || run !== state.run) return;
      console.error('Preview: couldn’t show ' + f.label, err);
      say('We couldn’t show this document here just now.', f.url ? { text: 'Open it in a new tab', href: f.url } : null);
    } finally {
      if (doc) doc.destroy();
    }
  }

  function open(opts) {
    var given = (opts && opts.files) || [];
    if (!given.length) return;
    if (!ui) build();
    shut();
    var files = arrange(given);
    var noun = opts.noun || 'Document';
    var at = Math.max(0, Math.min(given.length - 1, Number(opts.at) || 0));
    var atNow = Math.max(0, files.findIndex(function (f) { return f.given === at; }));
    state = { files: files, at: atNow, view: null, run: 0, thumbRun: 0, cache: [], from: opts.from || document.activeElement, noun: noun, loading: opts.loading || 'Getting your document…' };
    ui.prev.setAttribute('aria-label', 'Previous ' + noun.toLowerCase());
    ui.next.setAttribute('aria-label', 'Next ' + noun.toLowerCase());
    ui.back.setAttribute('aria-label', 'All forms: the list');
    ui.code.textContent = opts.code || '';
    ui.code.hidden = !opts.code;
    ui.title.textContent = opts.title || 'Your forms';
    clearThumbs();
    // A safety page (domestic violence) keeps its Quick exit in reach: the open preview covers the
    // page's own, so the preview carries a copy, above it.
    var exit = document.querySelector('.fs-quick-exit');
    if (exit && !ui.dialog.querySelector('.fs-quick-exit')) ui.dialog.appendChild(exit.cloneNode(true));
    document.documentElement.classList.add('fs-preview-open');
    if (typeof ui.dialog.showModal === 'function') ui.dialog.showModal();
    else ui.dialog.setAttribute('open', '');
    var view = opts.view || (files.length > 1 && opts.at == null ? 'list' : 'file');
    if (view === 'list' && files.length > 1) showList(null);
    else show(atNow);
    pdfjs().catch(function () {});
  }

  window.FormStarPreview = { open: open, close: shut, arrange: arrange };
})();
