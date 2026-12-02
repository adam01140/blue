/* A card's intro page (Pages/start-<card id>.html, scripts/build-catalog.js): its Back returns to the page of
   this site the person came from, where they were on it (the category page, the Forms page, the home page),
   or else the card's category page, its link (owner's request, December 1, 2026, the same as an
   interview's Back). */
(function () {
  'use strict';
  var back = document.querySelector('.fs-intro [data-leave]');
  if (!back) return;
  back.addEventListener('click', function (e) {
    var ref = null;
    try { ref = document.referrer ? new URL(document.referrer) : null; } catch (err) { ref = null; }
    if (!ref || ref.origin !== location.origin || ref.pathname === location.pathname || window.history.length < 2) return;
    e.preventDefault();
    window.history.back();
  });
})();
