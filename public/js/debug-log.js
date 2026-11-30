/* The debug log, in a browser an approver switched it on in (owner's request, November 29, 2026:
   "debugging console logs that are recorded in a log file so as I do stuff you can debug better").

   Every FormStar page's head starts this file only when localStorage fs_debug_log holds a key
   (partials/head.html, partials/interview-head.html), so it runs before the page's own scripts and no
   one else's browser loads it at all. It records, in order:
     page        the page opened (address, title, window size, how long it took to load)
     log/info/warn/error/debug   every console message, as the console shows it
     uncaught, rejection         errors nothing caught; resource: a script, picture or style that didn't load
     fetch       a request that failed, was slow (over 3 s), or sent something (not GET)
     click       the label of what was clicked (never what was typed into a box)
     nav         the address changed without a new page; visibility: the tab hidden or shown again
     note        FormStarDebugLog.note(...) from the site's own code
   and sends them every 1.5 s to /api/debug-log (debug-log.js beside server.js), which queues them for
   the log file on the Mac (~/Library/Logs/FormStar/browser.log, scripts/debug-log-pull.js).

   The Approvals panel switches it on and off (public/js/approvals.js). A key the server no longer
   knows (switched off in another tab) switches this browser off too.
   debug-log.js.map marks this file as library code for Chrome's DevTools, so a console line still
   shows the place in the page that logged it rather than this file. */
(function () {
  'use strict';
  var KEY_NAME = 'fs_debug_log';
  var UNSENT = 'fs_debug_log_unsent';
  var key = null;
  try { key = localStorage.getItem(KEY_NAME); } catch (e) {}
  if (!key || window.FormStarDebugLog) return;

  var pageId = Math.random().toString(36).slice(2, 7);
  var seq = 0;   // each entry's number on this page load: the server drops one it has had already
  var queue = [];
  var MAX_QUEUE = 3000;
  var stopped = false;
  var sending = false;
  var timer = null;
  var fails = 0;
  var realFetch = window.fetch;

  /* ---- Turning anything into a line of text ------------------------------------------ */
  function describeEl(el) {
    if (!el || !el.tagName) return String(el);
    var s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    if (typeof el.className === 'string' && el.className.trim()) s += '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.');
    return s;
  }
  function textOf(v) {
    try {
      if (typeof v === 'string') return v;
      if (v === undefined) return 'undefined';
      if (v === null || typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') return String(v);
      if (typeof v === 'function') return 'function ' + (v.name || '(anonymous)');
      if (typeof v === 'symbol') return v.toString();
      if (v instanceof Error || (v && typeof v.stack === 'string' && typeof v.message === 'string')) {
        var st = String(v.stack || '');
        var head = (v.name || 'Error') + ': ' + v.message;
        return st.indexOf(v.message) >= 0 ? st.split('\n').slice(0, 10).join('\n') : head + (st ? '\n' + st.split('\n').slice(0, 8).join('\n') : '');
      }
      if (typeof Element !== 'undefined' && v instanceof Element) return '<' + describeEl(v) + '>';
      if (typeof Event !== 'undefined' && v instanceof Event) return 'Event ' + v.type + (v.target ? ' on ' + describeEl(v.target) : '');
      var seen = [];
      var out = JSON.stringify(v, function (k, x) {
        if (typeof x === 'object' && x !== null) {
          if (typeof Element !== 'undefined' && x instanceof Element) return '<' + describeEl(x) + '>';
          if (seen.indexOf(x) >= 0) return '[circular]';
          seen.push(x);
        }
        if (typeof x === 'function') return 'function ' + (x.name || '');
        return x;
      });
      return out === undefined ? String(v) : out.length > 2000 ? out.slice(0, 2000) + '…' : out;
    } catch (e) { try { return String(v); } catch (e2) { return '[unprintable]'; } }
  }
  function argsText(args) {
    var parts = [];
    for (var i = 0; i < args.length; i++) parts.push(textOf(args[i]));
    // console.log('%c styled', 'color: red'): drop the %c markers and their styles.
    if (typeof args[0] === 'string' && args[0].indexOf('%c') >= 0) {
      var n = (args[0].match(/%c/g) || []).length;
      parts = [parts[0].replace(/%c/g, '')].concat(parts.slice(1 + n));
    }
    return parts.join(' ');
  }

  /* ---- The queue, and sending it ----------------------------------------------------- */
  function add(kind, message, at) {
    if (stopped) return;
    if (queue.length >= MAX_QUEUE) {
      queue.splice(0, 500);
      queue.push({ t: Date.now(), k: 'note', p: pageId, m: '500 entries dropped here: more than ' + MAX_QUEUE + ' waiting to be sent' });
    }
    queue.push({ t: at || Date.now(), k: kind, p: pageId, i: ++seq, m: String(message).slice(0, 4000) });
    schedule(1500);
  }
  function schedule(ms) {
    if (!timer && !stopped) timer = setTimeout(function () { timer = null; send(); }, ms);
  }
  function take(maxBytes) {
    var batch = [];
    var size = 0;
    while (queue.length && batch.length < 300) {
      var s = JSON.stringify(queue[0]).length;
      if (batch.length && size + s > maxBytes) break;
      batch.push(queue.shift());
      size += s;
    }
    return batch;
  }
  function stop() {
    stopped = true;
    queue = [];
    try { localStorage.removeItem(KEY_NAME); sessionStorage.removeItem(UNSENT); } catch (e) {}
  }
  function send() {
    if (stopped || sending || !queue.length) return;
    var batch = take(200000);
    sending = true;
    realFetch.call(window, '/api/debug-log', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit',
      body: JSON.stringify({ key: key, url: location.href, entries: batch })
    }).then(function (r) {
      if (r.status === 403) return stop();   // switched off (here or in another tab): stop
      if (!r.ok) throw new Error('status ' + r.status);
      fails = 0;
    }).catch(function () {
      // Offline or the server busy: put them back and try again, less often each time.
      queue = batch.concat(queue).slice(-MAX_QUEUE);
      fails++;
    }).then(function () {
      sending = false;
      if (queue.length) schedule(fails ? Math.min(30000, 2000 * fails) : 200);
    });
  }
  // The page is closing: send what's left in one last request that outlives the page (closing the tab
  // or the browser leaves no next page). Whether or not it arrives, the same entries wait in this tab
  // and the next page here sends them again; the server drops the ones it already has (by page load
  // and number).
  function sendLast() {
    if (stopped || !queue.length) return;
    var left = queue.slice(-1000);
    try { sessionStorage.setItem(UNSENT, JSON.stringify(left)); } catch (e) {}
    var batch = take(56000);
    var body = JSON.stringify({ key: key, url: location.href, entries: batch });
    try {
      realFetch.call(window, '/api/debug-log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, keepalive: true, credentials: 'omit' }).catch(function () {});
    } catch (e) {
      try { navigator.sendBeacon('/api/debug-log', new Blob([body], { type: 'text/plain' })); } catch (e2) {}
    }
    queue = [];
  }
  try {
    var left = JSON.parse(sessionStorage.getItem(UNSENT) || '[]');
    sessionStorage.removeItem(UNSENT);
    if (Array.isArray(left)) queue = left.slice(-1000);
  } catch (e) {}

  /* ---- Console messages and errors --------------------------------------------------- */
  ['log', 'info', 'warn', 'error', 'debug'].forEach(function (k) {
    var real = console[k];
    if (typeof real !== 'function') return;
    console[k] = function () {
      try { add(k, argsText(arguments)); } catch (e) {}
      return real.apply(this, arguments);
    };
  });
  window.addEventListener('error', function (e) {
    if (e && e.target && e.target !== window && e.target.tagName) {
      var t = e.target;
      add('resource', describeEl(t) + ' didn’t load: ' + (t.currentSrc || t.src || t.href || ''));
      return;
    }
    add('uncaught', (e.error ? textOf(e.error) : e.message) + (e.filename ? '\n    at ' + e.filename + ':' + e.lineno + ':' + e.colno : ''));
  }, true);
  window.addEventListener('unhandledrejection', function (e) { add('rejection', textOf(e.reason)); });

  /* ---- Requests ---------------------------------------------------------------------- */
  function where(url) {
    try {
      var u = new URL(url, location.href);
      return (u.origin === location.origin ? '' : u.origin) + u.pathname + (u.search.length > 300 ? u.search.slice(0, 300) + '…' : u.search);
    } catch (e) { return String(url).slice(0, 300); }
  }
  function noteRequest(method, url, status, ms, failed) {
    method = String(method || 'GET').toUpperCase();
    if (!failed && status < 400 && ms < 3000 && method === 'GET') return;
    add('fetch', method + ' ' + where(url) + ' → ' + (failed ? 'failed (' + failed + ')' : status) + ' in ' + Math.round(ms) + ' ms');
  }
  if (realFetch) {
    window.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url) || String(input);
      var method = (init && init.method) || (input && input.method) || 'GET';
      var t0 = performance.now();
      var p = realFetch.apply(this, arguments);
      p.then(function (r) { noteRequest(method, url, r.status, performance.now() - t0); },
        function (err) { noteRequest(method, url, 0, performance.now() - t0, err && err.name === 'AbortError' ? 'stopped' : (err && err.message) || 'network'); });
      return p;
    };
  }
  if (window.XMLHttpRequest) {
    var open = XMLHttpRequest.prototype.open;
    var xsend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url) { this.__fsDebug = { method: method, url: url }; return open.apply(this, arguments); };
    XMLHttpRequest.prototype.send = function () {
      var x = this;
      var d = x.__fsDebug;
      if (d) {
        var t0 = performance.now();
        x.addEventListener('loadend', function () { noteRequest(d.method, d.url, x.status, performance.now() - t0, x.status ? '' : 'network'); });
      }
      return xsend.apply(this, arguments);
    };
  }

  /* ---- What the person did ----------------------------------------------------------- */
  function labelOf(el) {
    var s = el.getAttribute('aria-label') || '';
    if (!s && el.tagName === 'INPUT' && /^(button|submit|reset)$/i.test(el.type)) s = el.value;
    if (!s && el.tagName === 'INPUT' && el.labels && el.labels[0]) s = el.labels[0].innerText;
    if (!s && el.tagName !== 'SELECT') s = el.innerText || el.textContent || '';
    if (!s) s = el.getAttribute('title') || el.getAttribute('name') || '';
    return s.replace(/\s+/g, ' ').trim().slice(0, 100);
  }
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest && e.target.closest('button, a, summary, label, select, [role="button"], [role="tab"], [role="menuitem"], input[type="button"], input[type="submit"], input[type="checkbox"], input[type="radio"], .fs-form-card');
    if (!el) return;
    var href = el.tagName === 'A' && el.getAttribute('href') ? ' → ' + where(el.href || el.getAttribute('href')) : '';
    add('click', describeEl(el) + ' "' + labelOf(el) + '"' + href);
  }, true);
  window.addEventListener('hashchange', function () { add('nav', location.href); });
  window.addEventListener('popstate', function () { add('nav', 'back/forward: ' + location.href); });
  ['pushState', 'replaceState'].forEach(function (k) {
    var real = history[k];
    if (typeof real !== 'function') return;
    history[k] = function (st, title, url) {
      var r = real.apply(this, arguments);
      if (url != null) add('nav', k + ': ' + location.href);
      return r;
    };
  });
  document.addEventListener('visibilitychange', function () {
    add('visibility', document.visibilityState === 'hidden' ? 'tab hidden' : 'tab shown again');
    if (document.visibilityState === 'hidden') send();
  });
  window.addEventListener('pagehide', sendLast);

  /* ---- The page itself --------------------------------------------------------------- */
  add('page', location.href + (document.referrer ? '  (from ' + where(document.referrer) + ')' : '') + '  ' + window.innerWidth + 'x' + window.innerHeight + '  ' + navigator.userAgent);
  document.addEventListener('DOMContentLoaded', function () { add('page', 'ready: "' + document.title + '"'); });
  window.addEventListener('load', function () {
    var nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    add('page', 'loaded in ' + Math.round(nav ? nav.loadEventStart || nav.duration : performance.now()) + ' ms');
  });

  window.FormStarDebugLog = {
    pageId: pageId,
    note: function () { add('note', argsText(arguments)); },
    flush: send,
    stop: stop
  };
})();
//# sourceMappingURL=debug-log.js.map
