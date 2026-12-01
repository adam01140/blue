/**
 * FormStarPreview: shows finished forms in the page, every page of each, one file at a time.
 * My Forms' Preview button (forms.js, fsPreviewDocuments) opens it (owner's request, November 30, 2026:
 * "there should be a preview document button on top of the Download all button").
 *
 * Each page is drawn by pdf.js (the copy the site serves at /vendor/pdfjs-legacy, server.js), not shown
 * in a frame: Chrome on Android shows nothing for a PDF in a frame, and an iPhone shows its first page
 * only. Each drawn page becomes a picture and its drawing surface is let go, because an iPhone stops
 * drawing once a page holds too much canvas.
 *
 *   FormStarPreview.open({
 *     code: 'FW-002', title: 'Request to Waive Additional Court Fees',
 *     files: [{ name: 'FW-002 ….pdf', load: () => Promise<Uint8Array>, url: '<its download address>' }, …],
 *     from: <the button to give focus back to>,
 *     at: <which file to show first, default 0>,
 *     noun: 'Form' (default 'File': "File 2 of 5", "Next file"), loading: <what it says while a file comes>
 *   });
 * The arrows on screen and the left and right arrow keys step between the files.
 * The blank forms under "Includes" on a form card open it too (js/packet-details.js).
 *
 * If pdf.js can't load (an old browser, no connection) or a file can't be read, the viewer says so and
 * offers that file's own address, which opens in the browser's own viewer.
 * Test: tools/tests/my-forms-preview.test.js.
 */
(function () {
  'use strict';
  var HERE = (document.currentScript && document.currentScript.src) || location.href;
  var PDFJS = new URL('../vendor/pdfjs-legacy/pdf.min.mjs', HERE).href;
  var WORKER = new URL('../vendor/pdfjs-legacy/pdf.worker.min.mjs', HERE).href;
  var MAX_PIXELS = 4.2e6;   // per page picture: about 1450 x 1880 for a letter page, sharp on a phone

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

  var ui = null;
  var state = null;   // { files, at, run, cache, from }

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

    var nav = el('div', 'fs-preview__nav');
    var prev = el('button', 'fs-iconbtn fs-preview__step');
    prev.type = 'button';
    prev.setAttribute('aria-label', 'Previous file');
    prev.appendChild(icon('i-chev'));
    var pick = el('select', 'fs-preview__pick');
    pick.setAttribute('aria-label', 'Which file');
    var next = el('button', 'fs-iconbtn fs-preview__step fs-preview__step--next');
    next.type = 'button';
    next.setAttribute('aria-label', 'Next file');
    next.appendChild(icon('i-chev'));
    nav.appendChild(prev);
    nav.appendChild(pick);
    nav.appendChild(next);

    var name = el('p', 'fs-preview__name');
    var pages = el('div', 'fs-preview__pages');
    pages.tabIndex = 0;
    pages.setAttribute('aria-label', 'Pages');
    var status = el('p', 'fs-preview__status');
    status.setAttribute('role', 'status');

    d.appendChild(bar);
    d.appendChild(nav);
    d.appendChild(name);
    d.appendChild(status);
    d.appendChild(pages);
    document.body.appendChild(d);

    close.addEventListener('click', shut);
    prev.addEventListener('click', function () { show(state.at - 1); });
    next.addEventListener('click', function () { show(state.at + 1); });
    pick.addEventListener('change', function () { show(Number(pick.value)); });
    // A click on the dark backdrop (the dialog itself, outside its content) closes it.
    d.addEventListener('click', function (e) {
      if (e.target !== d) return;
      var r = d.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) shut();
    });
    // A browser without <dialog> (before Safari 15.4): Escape closes it all the same.
    if (typeof d.showModal !== 'function') document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && state) shut(); });
    // The left and right arrow keys step between the files, like the arrows on screen (not while the
    // file list has the focus, where they change its choice already).
    d.addEventListener('keydown', function (e) {
      if (!state || state.files.length < 2 || e.altKey || e.ctrlKey || e.metaKey || e.target === pick) return;
      if (e.key === 'ArrowLeft' && state.at > 0) { e.preventDefault(); show(state.at - 1); }
      else if (e.key === 'ArrowRight' && state.at < state.files.length - 1) { e.preventDefault(); show(state.at + 1); }
    });
    d.addEventListener('close', function () {
      if (state) {
        state.run++;
        clearPages();
        var from = state.from;
        state = null;
        document.documentElement.classList.remove('fs-preview-open');
        if (from && from.isConnected) { try { from.focus(); } catch (e) {} }
      }
    });
    ui = { dialog: d, code: code, title: title, nav: nav, prev: prev, next: next, pick: pick, name: name, pages: pages, status: status };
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

  function bytesOf(f) {
    if (!state.cache[state.at]) {
      var p = Promise.resolve().then(f.load);
      p.catch(function () {});
      state.cache[state.at] = p;
    }
    return state.cache[state.at];
  }

  function toPicture(canvas) {
    return new Promise(function (resolve) {
      if (canvas.toBlob) canvas.toBlob(function (b) { resolve(b ? URL.createObjectURL(b) : canvas.toDataURL('image/png')); }, 'image/png');
      else resolve(canvas.toDataURL('image/png'));
    });
  }

  async function show(i) {
    if (!state || i < 0 || i >= state.files.length) return;
    state.at = i;
    var run = ++state.run;
    var f = state.files[i];
    var many = state.files.length > 1;
    ui.nav.hidden = !many;
    ui.pick.value = String(i);
    ui.prev.disabled = i === 0;
    ui.next.disabled = i === state.files.length - 1;
    ui.name.textContent = many ? state.noun + ' ' + (i + 1) + ' of ' + state.files.length + ': ' + f.name : f.name;
    clearPages();
    ui.pages.scrollTop = 0;
    say(state.loading);
    var doc = null;
    try {
      var got = await Promise.all([pdfjs(), bytesOf(f)]);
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
        img.alt = 'Page ' + p + ' of ' + n + ' of ' + f.name;
        img.width = canvas.width;
        img.height = canvas.height;
        img.src = src;
        ui.pages.appendChild(img);
      }
      canvas.width = canvas.height = 0;   // let the drawing surface go (an iPhone counts every one)
      say('');
      ui.pages.setAttribute('aria-label', n + (n === 1 ? ' page' : ' pages') + ' of ' + f.name);
      if (many && i < state.files.length - 1) {
        var more = el('button', 'fs-btn fs-btn--secondary fs-btn--block fs-preview__more', 'Next ' + state.noun.toLowerCase() + ': ' + state.files[i + 1].name + ' ');
        more.type = 'button';
        more.appendChild(icon('i-arrow'));
        more.addEventListener('click', function () { show(i + 1); });
        ui.pages.appendChild(more);
      }
    } catch (err) {
      if (!state || run !== state.run) return;
      console.error('Preview: couldn’t show ' + f.name, err);
      say('We couldn’t show this file here just now.', f.url ? { text: 'Open it in a new tab', href: f.url } : null);
    } finally {
      if (doc) doc.destroy();
    }
  }

  function open(opts) {
    var files = (opts && opts.files) || [];
    if (!files.length) return;
    if (!ui) build();
    shut();
    var noun = opts.noun || 'File';
    state = { files: files, at: 0, run: 0, cache: [], from: opts.from || document.activeElement, noun: noun, loading: opts.loading || 'Getting your file…' };
    ui.prev.setAttribute('aria-label', 'Previous ' + noun.toLowerCase());
    ui.next.setAttribute('aria-label', 'Next ' + noun.toLowerCase());
    ui.pick.setAttribute('aria-label', 'Which ' + noun.toLowerCase());
    ui.code.textContent = opts.code || '';
    ui.code.hidden = !opts.code;
    ui.title.textContent = opts.title || 'Your forms';
    ui.pick.textContent = '';
    files.forEach(function (f, i) {
      var o = el('option', null, (i + 1) + '. ' + f.name);
      o.value = String(i);
      ui.pick.appendChild(o);
    });
    // A safety page (domestic violence) keeps its Quick exit in reach: the open preview covers the
    // page's own, so the preview carries a copy, above it.
    var exit = document.querySelector('.fs-quick-exit');
    if (exit && !ui.dialog.querySelector('.fs-quick-exit')) ui.dialog.appendChild(exit.cloneNode(true));
    document.documentElement.classList.add('fs-preview-open');
    if (typeof ui.dialog.showModal === 'function') ui.dialog.showModal();
    else ui.dialog.setAttribute('open', '');
    show(Math.max(0, Math.min(files.length - 1, Number(opts.at) || 0)));
    pdfjs().catch(function () {});
  }

  window.FormStarPreview = { open: open, close: shut };
})();
