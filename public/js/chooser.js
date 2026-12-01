/**
 * A card that asks first (business/FINDING-FORMS-PLAN.md): steps through the questions that
 * scripts/build-catalog.js wrote into the page from data/choosers.json, one at a time.
 *
 * - An answer shows the next question, or the form the answers lead to (with the court form's own
 *   words for why), whose Start opens that form's interview, unchanged.
 * - Back on the first question leaves, to the page of this site the person came from (else the
 *   category page). Back on a later one (the page's, or the browser's) returns one step: each step is a
 *   history entry, named by the step in the address (#fees). A reload starts over, since the answers
 *   before a step aren't kept.
 * - The answers are never saved or sent: they exist only as the steps shown.
 */
(function () {
  'use strict';
  var root = document.querySelector('[data-chooser]');
  if (!root) return;
  var steps = {};
  Array.prototype.forEach.call(root.querySelectorAll('[data-step]'), function (s) { steps[s.getAttribute('data-step')] = s; });
  var first = root.getAttribute('data-first');
  var current = null;

  function show(id, focus) {
    if (!steps[id]) id = first;
    Object.keys(steps).forEach(function (k) { steps[k].hidden = k !== id; });
    // A question opened again starts with "I'm not sure" closed.
    Array.prototype.forEach.call(steps[id].querySelectorAll('details[open]'), function (d) { d.open = false; });
    current = id;
    if (focus) {
      var h = steps[id].querySelector('h2');
      if (h) h.focus({ preventScroll: true });
      var top = root.getBoundingClientRect().top + window.pageYOffset - 16;
      if (window.pageYOffset > top) window.scrollTo(0, top);
    }
  }
  function stepFromAddress() {
    var id = decodeURIComponent((location.hash || '').slice(1));
    return steps[id] ? id : first;
  }

  root.addEventListener('click', function (e) {
    var go = e.target.closest && e.target.closest('[data-go]');
    if (go) {
      var id = go.getAttribute('data-go');
      history.pushState({ ask: id }, '', '#' + encodeURIComponent(id));
      show(id, true);
      return;
    }
    // The first question's Back: to the page of this site the person came from, where they were on it,
    // like an interview's Back; otherwise its link, the card's category page.
    if (e.target.closest && e.target.closest('[data-leave]')) {
      var ref = null;
      try { ref = document.referrer ? new URL(document.referrer) : null; } catch (err) { ref = null; }
      if (!ref || ref.origin !== location.origin || ref.pathname === location.pathname || history.length < 2) return;
      e.preventDefault();
      history.back();
      return;
    }
    if (e.target.closest && e.target.closest('[data-back]')) {
      // Back from a step this page opened; otherwise (no history inside the page) the first question.
      if (history.state && history.state.ask) history.back();
      else { history.replaceState(null, '', location.pathname + location.search); show(first, true); }
    }
  });
  window.addEventListener('popstate', function () { show(stepFromAddress(), true); });

  // Opened with a step in the address (a reload, or a copied link): start at the first question.
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  show(first, false);
})();
