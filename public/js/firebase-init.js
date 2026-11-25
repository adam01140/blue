/* Starts Firebase once, for every page. Load it right after the Firebase SDK scripts and
   before anything that calls firebase.auth() or firebase.firestore() (cart.js, page scripts).
   This is the web app's public config, not a secret: Firebase security rules protect the data. */
(function () {
  if (typeof firebase === 'undefined') return;
  var config = {
    apiKey: 'AIzaSyDS-tSSn7fdLBgwzfHQ_1MPG1w8S_4qb04',
    authDomain: 'formwiz-3f4fd.firebaseapp.com',
    projectId: 'formwiz-3f4fd',
    storageBucket: 'formwiz-3f4fd.firebasestorage.app',
    messagingSenderId: '404259212529',
    appId: '1:404259212529:web:15a33bce82383b21cfed50',
    measurementId: 'G-P07YEN0HPD'
  };
  if (!firebase.apps.length) firebase.initializeApp(config);
  window.firebaseConfig = window.firebaseConfig || config;
})();
