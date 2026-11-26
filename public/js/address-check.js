/* FormStar: the mailing address on an account, checked where it is given (Pages/account.html sign-up)
   and changed (Account settings on Pages/forms.html).

   Owner's request, November 25, 2026: an account's address must be a real one, because the court's
   county in every interview starts from it (js/interview.js, "The court's county from your account").
   - Street: a number and a street ("27537 Crowne Point Lane"), or a P.O. box. A P.O. box or a Safe at
     Home address is fine: someone keeping their home address private still gets a county.
   - City: letters, spaces, periods, hyphens and apostrophes.
   - State: chosen from the list.
   - ZIP: five digits, and in California one of California's ZIP codes (CountyLookup/zipData.js,
     loaded when first needed). Its county shows under the box, so a typo is seen at once.

   FormStarAddress.check({ street, city, state, zip }) -> Promise<{ ok, errors, county, place }>
   FormStarAddress.attach({ street, city, state, zip, hint }) wires the live county line; it returns
   check() for the form's own submit. Tested by tools/tests/account-county.test.js. */
(function () {
  'use strict';
  var loading = null;
  function zipData() {
    if (typeof window.getCountyFromZip === 'function') return Promise.resolve();
    if (!loading) {
      loading = new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = '/CountyLookup/zipData.js';
        s.onload = resolve;
        s.onerror = function () { loading = null; reject(new Error('zip data')); };
        document.head.appendChild(s);
      });
    }
    return loading;
  }
  var STREET = /^\s*(\d+[A-Za-z]?(?:[-/]\d+[A-Za-z]?)?\s+\S.*|p\.?\s*o\.?\s*box\s+\d+.*)$/i;
  var CITY = /^[A-Za-z][A-Za-z .'-]*[A-Za-z.]$/;

  async function check(a) {
    var street = String(a.street || '').trim();
    var city = String(a.city || '').trim();
    var state = String(a.state || '').trim();
    var zip = String(a.zip || '').trim();
    var errors = {};
    if (!street) errors.street = 'Enter your street address.';
    else if (!STREET.test(street) || street.length < 5) errors.street = 'Enter a street address with its number, like 123 Main Street, or a P.O. box.';
    if (!city) errors.city = 'Enter your city.';
    else if (!CITY.test(city)) errors.city = 'Enter the city with letters only.';
    if (!state) errors.state = 'Choose your state.';
    if (!/^\d{5}$/.test(zip)) errors.zip = 'Enter your 5-digit ZIP code.';
    var county = null;
    var place = null;
    if (!errors.zip && (state === 'CA' || state === 'California')) {
      try {
        await zipData();
        county = window.getCountyFromZip(zip);
        var d = window.zipCodeDetails && window.zipCodeDetails[zip];
        if (!county) errors.zip = 'That isn’t a California ZIP code. Check it, or choose your state.';
        else place = (d && d.city ? d.city + ', ' : '') + county + ' County';
      } catch (e) { /* the list didn't load: the format check stands */ }
    }
    return { ok: !Object.keys(errors).length, errors: errors, county: county, place: place };
  }

  function attach(f) {
    var hint = f.hint;
    var shown = function (r) {
      ['street', 'city', 'state', 'zip'].forEach(function (k) {
        if (f[k]) f[k].setAttribute('aria-invalid', r && r.errors[k] ? 'true' : 'false');
      });
    };
    var live = async function () {
      if (!hint) return;
      var zip = String(f.zip.value || '').trim();
      if (!/^\d{5}$/.test(zip)) { hint.textContent = ''; return; }
      var r = await check({ street: 'x', city: 'x', state: f.state.value, zip: zip });
      hint.textContent = r.place ? r.place : (r.errors.zip || '');
      hint.classList.toggle('is-error', !!r.errors.zip);
    };
    [f.zip, f.state].forEach(function (el) { if (el) { el.addEventListener('input', live); el.addEventListener('change', live); } });
    live();
    return async function () {
      var r = await check({ street: f.street.value, city: f.city.value, state: f.state.value, zip: f.zip.value });
      shown(r);
      return r;
    };
  }

  window.FormStarAddress = { check: check, attach: attach };
})();
