// Firebase Configuration
const firebaseConfig = {
    apiKey: "AIzaSyDS-tSSn7fdLBgwzfHQ_1MPG1w8S_4qb04",
    authDomain: "formwiz-3f4fd.firebaseapp.com",
    projectId: "formwiz-3f4fd",
    storageBucket: "formwiz-3f4fd.firebasestorage.app",
    messagingSenderId: "404259212529",
    appId: "1:404259212529:web:15a33bce82383b21cfed50",
    measurementId: "G-P07YEN0HPD"
};

// Initialize Firebase
// js/firebase-init.js usually starts Firebase first; never start it twice.
const app = firebase.apps.length ? firebase.app() : firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();

// DOM Elements
const welcomeMessage = document.getElementById('welcome-message');
const settingsButton = document.getElementById('settings-button');
const logoutButton = document.getElementById('logout-button');
const settingsModal = document.getElementById('settings-modal');
const userSettingsForm = document.getElementById('user-settings-form');
const settingsError = document.getElementById('settings-error');
const myFormsList = document.getElementById('my-forms-list');
const availableFormsList = document.getElementById('available-forms-list');
const noFormsMessage = document.getElementById('no-forms-message');
const removeSelectedButton = document.getElementById('remove-selected-button');
const signInBtn = document.getElementById('sign-in-btn');

// Keep track of selected forms
const selectedForms = new Set();
const selectedDocuments = new Set();   // finished documents ticked in the same list

// Generate a unique portfolio ID for form sessions
function generatePortfolioId() {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let result = '';
    for (let i = 0; i < 20; i++) {
        result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return result;
}

// Modal Functions
function openSettings() {
    settingsModal.style.display = 'block';
}

function closeSettings() {
    settingsModal.style.display = 'none';
    // The account menu opens this with forms.html#settings. Left in the address, choosing Account
    // settings again changed nothing, so nothing opened it (November 25, 2026).
    if (location.hash === '#settings') history.replaceState(null, '', location.pathname + location.search);
    const opener = document.getElementById('user-settings-btn');
    if (opener && opener.offsetParent) opener.focus();
}
// Escape closes it, as every dialog should.
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && settingsModal && settingsModal.style.display === 'block') closeSettings();
});

window.onclick = function(event) {
    if (event.target == settingsModal) {
        closeSettings();
    }
    if (event.target == document.getElementById('duplicate-form-modal')) {
        closeDuplicateFormModal();
    }
    if (event.target == document.getElementById('county-modal')) {
        document.getElementById('county-modal').style.display = 'none';
        pendingCountyData = null;
        currentCounty = null;
    }
    if (event.target == document.getElementById('defendant-modal')) {
        document.getElementById('defendant-modal').style.display = 'none';
        pendingDefendantData = null;
    }
};

// Logout Function
logoutButton.addEventListener('click', () => {
    auth.signOut().then(() => {
        window.location.href = '../index.html';
    }).catch((error) => {
        console.error('Sign Out Error', error);
    });
});

// Form Management Functions
function timeAgo(date) {
    const now = new Date();
    const seconds = Math.floor((now - date) / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    const weeks = Math.floor(days / 7);
    const months = Math.floor(days / 30);
    const years = Math.floor(days / 365);
    if (years > 0) return years + (years === 1 ? ' year ago' : ' years ago');
    if (months > 0) return months + (months === 1 ? ' month ago' : ' months ago');
    if (weeks > 0) return weeks + (weeks === 1 ? ' week ago' : ' weeks ago');
    if (days > 0) return days + (days === 1 ? ' day ago' : ' days ago');
    if (hours > 0) return hours + (hours === 1 ? ' hour ago' : ' hours ago');
    if (minutes > 0) return minutes + (minutes === 1 ? ' minute ago' : ' minutes ago');
    return 'Just now';
}

function showSavingOverlay(msg, isError) {
    const overlay = document.getElementById('saving-overlay');
    const modal = document.getElementById('saving-modal-text');
    if (modal) {
        modal.textContent = msg || 'Saving...';
        if (isError) {
            modal.classList.add('error');
        } else {
            modal.classList.remove('error');
        }
    }
    if (overlay) overlay.style.display = 'flex';
}
function hideSavingOverlay() {
    const overlay = document.getElementById('saving-overlay');
    if (overlay) overlay.style.display = 'none';
}

function renderMyForms(forms) {
    myFormsList.innerHTML = '';
    // Only forms whose interview is still on the site (the old interviews were retired).
    forms = forms.filter((f) => { const e = fsCatalogEntry(f.originalFormId || f.formId); return e.form && e.form.status === 'live' && e.form.url; });
    if (forms.length === 0) {
        noFormsMessage.style.display = 'block';
        removeSelectedButton.style.display = 'none';
    } else {
        noFormsMessage.style.display = 'none';
        // Sort forms: newest lastOpened first, never opened at the bottom
        forms.sort((a, b) => {
            if (!a.lastOpened && !b.lastOpened) return 0;
            if (!a.lastOpened) return 1;
            if (!b.lastOpened) return -1;
            const aDate = a.lastOpened?.toDate ? a.lastOpened.toDate() : new Date(a.lastOpened);
            const bDate = b.lastOpened?.toDate ? b.lastOpened.toDate() : new Date(b.lastOpened);
            return bDate - aDate;
        });
        forms.forEach((form) => {
            const li = document.createElement('li');
            li.style.cursor = 'pointer';
            // Add last opened timestamp (top right)
            const lastOpenedDiv = document.createElement('div');
            lastOpenedDiv.className = 'last-opened';
            if (form.lastOpened) {
                const date = form.lastOpened.toDate ? form.lastOpened.toDate() : new Date(form.lastOpened);
                lastOpenedDiv.textContent = timeAgo(date);
            } else {
                lastOpenedDiv.textContent = 'Never opened';
            }
            li.appendChild(lastOpenedDiv);
            // Add checkbox for selection
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.classList.add('form-checkbox');
            checkbox.dataset.formId = form.id;
            checkbox.style.position = 'absolute';
            checkbox.style.top = '20px';
            checkbox.style.left = '20px';
            checkbox.style.width = '24px';
            checkbox.style.height = '24px';
            checkbox.style.cursor = 'pointer';
            checkbox.style.zIndex = '1';
            checkbox.addEventListener('change', function(e) {
                if (this.checked) {
                    selectedForms.add(form.id);
                } else {
                    selectedForms.delete(form.id);
                }
                updateRemoveSelectedButton();
                e.stopPropagation(); // Prevent li click
            });
            checkbox.addEventListener('click', function(e) {
                e.stopPropagation(); // Prevent li click
            });
            const a = document.createElement('a');
            a.href = '#';
            a.textContent = form.name;
            a.style.display = 'block';
            a.style.textAlign = 'center';
            a.addEventListener('click', function(e) { e.preventDefault(); });
            // Add county name under form name if present
            let defendantDiv = null;
            if (form.defendantName) {
                let capName = form.defendantName.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
                defendantDiv = document.createElement('div');
                defendantDiv.className = 'form-county';
                defendantDiv.style.fontWeight = 'bold';
                defendantDiv.style.color = '#e74c3c';
                defendantDiv.textContent = 'Defendant: ' + capName;
            }
            let countyDiv = null;
            if (form.countyName) {
                countyDiv = document.createElement('div');
                countyDiv.className = 'form-county';
                let countyText = form.countyName.trim();
                if (!countyText.toLowerCase().endsWith('county')) {
                    countyText += ' County';
                }
                countyDiv.textContent = countyText;
            }
            // Create Open button (visual only, no click handler)
            const openButton = document.createElement('button');
            openButton.textContent = 'Open';
            openButton.classList.add('form-action-button');
            openButton.style.maxWidth = '220px';
            openButton.style.width = '100%';
            openButton.style.margin = '12px auto 0 auto';
            openButton.style.display = 'block';
            openButton.tabIndex = -1;
            openButton.addEventListener('click', function(e) { e.preventDefault(); });
            // Make the whole li clickable except for the checkbox
            li.addEventListener('click', async function(e) {
                if (e.target === checkbox) return;
                showSavingOverlay('Saving...', false);
                console.log('[FormWiz] Attempting to update lastOpened for', form.id);
                // Update lastOpened in Firestore, then navigate
                const userId = auth.currentUser.uid;
                const formRef = db.collection('users').doc(userId).collection('forms').doc(form.id);
                try {
                    await formRef.set({ lastOpened: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
                    console.log('[FormWiz] lastOpened updated for', form.id);
                    hideSavingOverlay();
                    // Append county and portfolioId to the URL for autosave separation
                    const separator = form.url.includes('?') ? '&' : '?';
                    // Fix URL path to always point to ../Forms/ directory
                    let correctedUrl = form.url;
                    if (correctedUrl.includes('Pages/Forms/')) {
                        correctedUrl = correctedUrl.replace('Pages/Forms/', '../Forms/');
                    } else if (correctedUrl.startsWith('Pages/')) {
                        correctedUrl = correctedUrl.replace('Pages/', '../Forms/');
                    } else if (!correctedUrl.startsWith('../') && !correctedUrl.startsWith('http')) {
                        // If URL is just a filename or relative path, prefix with ../Forms/
                        correctedUrl = '../Forms/' + correctedUrl;
                    }
                    let url = correctedUrl + separator + 'county=' + encodeURIComponent(form.countyName || '') + '&portfolioId=' + encodeURIComponent(form.id);
                    url = appendCourtAddress(url, form.countyName);
                    window.location.href = url;
                } catch (err) {
                    console.error('[FormWiz] Failed to update lastOpened:', err);
                    hideSavingOverlay();
                    alert('Failed to save last opened timestamp. Please try again.');
                }
            });
            li.appendChild(checkbox);
            li.appendChild(a);
            if (defendantDiv) li.appendChild(defendantDiv);
            if (countyDiv) li.appendChild(countyDiv);
            li.appendChild(openButton);
            myFormsList.appendChild(li);
        });
    }
}

function updateRemoveSelectedButton() {
    const n = selectedForms.size + selectedDocuments.size;
    removeSelectedButton.style.display = n > 0 ? 'inline-flex' : 'none';
    fsJiggle(document.getElementById('my-forms-list'), n > 0);
}

/* While any card in a list is ticked, every card in it jiggles, the way iPhone apps do while you
   arrange them (owner's request, November 25, 2026). Each card gets its own pace and starting point
   so they never move in step, and the swing eases in and out (--jiggle-amt in css/formstar.css)
   instead of snapping. Reduced motion: no jiggle, the ticked outline only. */
function fsJiggle(list, on) {
    if (!list) return;
    clearTimeout(list._fsSettle);
    if (on) {
        // Starting points spread by the golden ratio, so neighbours never line up, and a little chance
        // on top so it doesn't look mechanical.
        list.querySelectorAll(':scope > .fs-saved').forEach((card, i) => {
            if (card.style.getPropertyValue('--jiggle-dur')) return;
            const dur = 0.12 + ((i * 0.381966) % 1) * 0.03 + Math.random() * 0.008;
            const phase = ((i * 0.618034) % 1) * 0.8 + Math.random() * 0.1;
            card.style.setProperty('--jiggle-dur', dur.toFixed(3) + 's');
            card.style.setProperty('--jiggle-delay', (-phase * dur).toFixed(3) + 's');
        });
        list.classList.add('is-wiggle');
        // The next frame, so the swing grows from nothing rather than starting full.
        requestAnimationFrame(() => { if (list.classList.contains('is-wiggle')) list.classList.add('is-jiggling'); });
    } else if (list.classList.contains('is-wiggle')) {
        list.classList.remove('is-jiggling');
        list._fsSettle = setTimeout(() => list.classList.remove('is-wiggle'), 280);
    }
}

// Remove selected forms. The ticked cards leave the list at once, before the server answers (owner's
// request, December 1, 2026: deleting must feel instant, with a visible transition, never a glitch):
// each fades and shrinks away, then the cards after it slide into their new places (FLIP). The list
// isn't redrawn while that plays (fsMine.hold; the listeners' own redraw waits for it), and a card being
// deleted stays out of it until the server has answered for it (fsMine.pending). The deletes run
// behind it, all at once; any that fails comes back, with a note saying so.
// Test: tools/tests/delete-selected.test.js.
function fsAnimateOut(list, going) {
    return new Promise((done) => {
        const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (!going.length || reduce) { going.forEach((li) => li.remove()); done(); return; }
        // The jiggle (a transform animation) would fight the slide: off first.
        list.classList.remove('is-jiggling', 'is-wiggle');
        going.forEach((li) => { li.classList.add('is-leaving'); li.setAttribute('aria-hidden', 'true'); });
        setTimeout(() => {
            const stay = Array.from(list.children).filter((li) => going.indexOf(li) < 0 && li.offsetParent !== null);
            const before = new Map(stay.map((li) => [li, li.getBoundingClientRect()]));
            going.forEach((li) => li.remove());
            stay.forEach((li) => {
                const was = before.get(li);
                const now = li.getBoundingClientRect();
                const dx = was.left - now.left;
                const dy = was.top - now.top;
                if (!dx && !dy) return;
                li.style.transition = 'none';
                li.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
            });
            // The next frame: from where each card was to where it is now.
            requestAnimationFrame(() => requestAnimationFrame(() => {
                stay.forEach((li) => { li.style.transition = ''; li.classList.add('is-sliding'); li.style.transform = ''; });
                setTimeout(() => { stay.forEach((li) => li.classList.remove('is-sliding')); done(); }, 320);
            }));
        }, 220);
    });
}
removeSelectedButton.addEventListener('click', async () => {
    const forms = Array.from(selectedForms);
    const docs = Array.from(selectedDocuments);
    if (!forms.length && !docs.length) return;
    if (docs.length && !confirm('Delete the selected forms? Finished copies you delete can\u2019t be downloaded again.')) return;
    const userId = auth.currentUser.uid;
    const going = Array.from(myFormsList.querySelectorAll(':scope > .fs-saved')).filter((li) => li.querySelector('.form-checkbox:checked'));
    // Hidden from the list until the server has answered for each: a listener's list that still has one
    // (another delete answered first) must not bring it back for a moment.
    forms.forEach((id) => fsMine.pending.add('form:' + id));
    docs.forEach((id) => fsMine.pending.add('doc:' + id));
    selectedForms.clear();
    selectedDocuments.clear();
    updateRemoveSelectedButton();
    fsMine.hold = true;
    const shown = fsAnimateOut(myFormsList, going).then(() => {
        fsMine.hold = false;
        renderMine();
    });
    // Every delete at once; each one that fails comes back.
    const failed = [];
    const settle = (key) => (err) => { if (err) { console.error('Error removing a selected form:', err); failed.push(key); } };
    const work = [];
    if (forms.length) {
        const batch = db.batch();
        forms.forEach((id) => batch.delete(db.collection('users').doc(userId).collection('forms').doc(id)));
        work.push(batch.commit().then(() => null, (e) => e).then((e) => forms.forEach((id) => settle('form:' + id)(e))));
    }
    docs.forEach((docId) => {
        work.push(db.collection('users').doc(userId).collection('documents').doc(docId).delete()
            .then(() => firebase.storage().ref().child(`users/${userId}/documents/${docId}.pdf`).delete().catch(() => { /* already gone */ }))
            .then(() => null, (e) => e).then((e) => settle('doc:' + docId)(e)));
    });
    await Promise.all(work);
    await shown;
    forms.forEach((id) => fsMine.pending.delete('form:' + id));
    docs.forEach((id) => fsMine.pending.delete('doc:' + id));
    renderMine();
    if (failed.length) fsMineNote('We couldn\u2019t delete ' + (failed.length === 1 ? 'one of them' : 'some of them') + '. ' + (failed.length === 1 ? 'It\u2019s' : 'They\u2019re') + ' back in your list; please try again.');
});
// A short note above the list (a failed delete).
function fsMineNote(text) {
    let note = document.getElementById('my-forms-note');
    if (!note) {
        note = document.createElement('p');
        note.id = 'my-forms-note';
        note.className = 'fs-notice fs-notice--error';
        note.setAttribute('role', 'alert');
        myFormsList.parentNode.insertBefore(note, myFormsList);
    }
    note.textContent = text;
    note.hidden = false;
    clearTimeout(note._t);
    note._t = setTimeout(() => { note.hidden = true; }, 8000);
}

let formsUnsubscribe = null;
function listenToMyForms(userId) {
    if (formsUnsubscribe) formsUnsubscribe();
    formsUnsubscribe = db.collection('users').doc(userId).collection('forms')
        .onSnapshot((querySnapshot) => {
            const forms = [];
            querySnapshot.forEach((doc) => {
                forms.push({
                    id: doc.id,
                    ...doc.data()
                });
            });
            renderMyForms(forms);
            selectedForms.clear();
            updateRemoveSelectedButton();
        }, (error) => {
            console.error('Error listening to user forms:', error);
        });
}

function normalizeFormStatus(status) {
    const normalized = String(status || '').trim().toLowerCase();
    if (normalized === 'archived') {
        return 'Archived';
    }
    return 'Public';
}

// Load available forms from Firebase
async function loadAvailableForms() {
    try {
        const snapshot = await db.collection('forms').get();
        const forms = [];
        
        snapshot.forEach(doc => {
            const formData = doc.data();
            formData.status = normalizeFormStatus(formData.status);
            formData.id = doc.id;
            
            // Transform URLs to use the correct format with Forms/ prefix and include portfolio ID
                const portfolioId = generatePortfolioId();
                
            if (formData.url) {
                // Respect the admin-configured path but normalize it and inject a fresh portfolioId
                let correctedUrl = formData.url;

                if (correctedUrl.includes('Pages/Forms/')) {
                    correctedUrl = correctedUrl.replace('Pages/Forms/', '../Forms/');
                } else if (correctedUrl.startsWith('Pages/')) {
                    correctedUrl = correctedUrl.replace('Pages/', '../Forms/');
                } else if (!correctedUrl.startsWith('../') && !correctedUrl.startsWith('http')) {
                    correctedUrl = '../Forms/' + correctedUrl;
                }

                // Ensure the URL has the current portfolioId
                if (correctedUrl.includes('portfolioId=')) {
                    correctedUrl = correctedUrl.replace(/portfolioId=[^&]*/i, `portfolioId=${portfolioId}`);
                } else {
                    const separator = correctedUrl.includes('?') ? '&' : '?';
                    correctedUrl += `${separator}portfolioId=${portfolioId}`;
                }

                formData.url = correctedUrl;
            } else {
                // Fallback for legacy forms: infer folder/filename from ID (e.g., sc500 -> SC-500/sc-500.html)
                const baseId = formData.id || '';
                const lowerId = baseId.toLowerCase();
                const hyphenated = lowerId.replace(/^([a-z]+)(\d+)$/, '$1-$2');
                const folderName = baseId.replace(/^([a-zA-Z]+)(\d+)$/, (_, letters, numbers) => `${letters.toUpperCase()}-${numbers}`);
                formData.url = `../Forms/${folderName}/${hyphenated}.html?formId=${lowerId}&portfolioId=${portfolioId}`;
            }
            
            forms.push(formData);
        });
        
        console.log('Loaded available forms from Firebase:', forms);
        return forms;
    } catch (error) {
        console.error('Error loading available forms from Firebase:', error);
        return [];
    }
}

// Small claims court filing address for a county, from ../CountyLookup/courtData.js.
// Returns "" when the lookup scripts are not loaded or the county is unknown.
function getCourtAddressForCounty(countyName) {
    if (typeof getCourtFromCounty !== 'function') return '';
    const info = getCourtFromCounty(countyName || '');
    return info && info.fullAddress ? info.fullAddress : '';
}

// Append court_address=<filing address> to a form URL, based on the county in it.
function appendCourtAddress(url, countyName) {
    const address = getCourtAddressForCounty(countyName);
    if (!address) return url;
    return url + (url.includes('?') ? '&' : '?') + 'court_address=' + encodeURIComponent(address);
}
let countyZipMap = null;
async function loadCountyZipMap() {
    if (countyZipMap) return countyZipMap;
    try {
        const response = await fetch('../JSON/county-zips.json');
        if (!response.ok) throw new Error('Failed to load county-zips.json');
        countyZipMap = await response.json();
        return countyZipMap;
    } catch (e) {
        console.error('Error loading county-zips.json:', e);
        return {};
    }
}

// Pagination logic for available forms
let availableFormsData = [];
let currentFormsPage = 0;
// Titles, categories, colors and icons for the cards come from data/catalog.json (the same file
// that builds the category pages); Firestore says which forms can be started, and where.
let FS_CATALOG = null;
const fsCatalogReady = fetch('../data/catalog.json').then((r) => r.json()).then((data) => {
    FS_CATALOG = { byStart: {}, cats: {} };
    data.categories.forEach((cat) => {
        FS_CATALOG.cats[cat.id] = cat;
        // Also by interview folder (/Forms/<folder>/): a finished form in Your documents names its folder.
        cat.forms.forEach((form) => { [form.start, form.id, ((form.url || '').match(/\/Forms\/([^/]+)\//) || [])[1]].filter(Boolean).forEach((k) => { FS_CATALOG.byStart[k] = { form, cat }; }); });
    });
    FS_CATALOG.other = FS_CATALOG.cats.other || { id: 'other', color: 'slate', icon: 'i-folder' };
}).catch(() => { FS_CATALOG = { byStart: {}, cats: {}, other: { id: 'other', color: 'slate', icon: 'i-folder' } }; });
function fsCatalogEntry(formId) {
    return (FS_CATALOG && FS_CATALOG.byStart[formId]) || { form: {}, cat: (FS_CATALOG && FS_CATALOG.other) || { id: 'other', color: 'slate', icon: 'i-folder' } };
}
const FORMS_PER_PAGE = 500; // every form on one page; the search narrows it
let showArchivedForms = false;

// Update renderAvailableForms to use county-based zip search
async function renderAvailableForms(page = 0, searchFilter = '', zipFilter = '') {
    if (window.FS_STATIC_CATALOG) return; // the forms page lists forms from data/catalog.json now
    try {
        if (!availableFormsData.length) {
            availableFormsData = await loadAvailableForms();
        }
        await fsCatalogReady;
        let forms = availableFormsData.filter(form => showArchivedForms || normalizeFormStatus(form.status) !== 'Archived');
        if (window.FS_CATEGORY_FILTER) forms = forms.filter(form => fsCatalogEntry(form.id).cat.id === window.FS_CATEGORY_FILTER);
        if (searchFilter) {
            const searchTerm = searchFilter.toLowerCase();
            // Create a prioritized list: title matches first, then description matches
            const titleMatches = forms.filter(form => form.name.toLowerCase().includes(searchTerm));
            const descriptionMatches = forms.filter(form => 
                form.description && 
                form.description.toLowerCase().includes(searchTerm) && 
                !form.name.toLowerCase().includes(searchTerm) // Exclude already matched titles
            );
            // Combine with title matches first, then description matches
            forms = [...titleMatches, ...descriptionMatches];
        }
        if (zipFilter) {
            const countyZipMap = await loadCountyZipMap();
            // Find counties that contain this zip
            const matchingCounties = Object.entries(countyZipMap)
                .filter(([county, zips]) => zips.includes(zipFilter))
                .map(([county]) => county);
            // Show forms that have any of those counties
            forms = forms.filter(form => Array.isArray(form.counties) && form.counties.some(c => matchingCounties.includes(c)));
        }
        const totalPages = Math.ceil(forms.length / FORMS_PER_PAGE);
        if (page < 0) page = 0;
        if (page >= totalPages) page = totalPages - 1;
        currentFormsPage = page;
        const start = page * FORMS_PER_PAGE;
        const end = start + FORMS_PER_PAGE;
        const formsToShow = forms.slice(start, end);
        // Animate out
        availableFormsList.classList.remove('fade-in');
        availableFormsList.classList.add('fade-out');
        setTimeout(() => {
            availableFormsList.innerHTML = '';
            if (!formsToShow.length) {
                const empty = document.createElement('li');
                empty.className = 'fs-empty';
                empty.textContent = (searchFilter || zipFilter)
                    ? 'No forms match that search. Try a different name, number or ZIP code.'
                    : (window.FS_CATEGORY_FILTER ? 'None of these forms are available yet. See what\u2019s coming soon below.' : 'No forms are available right now.');
                availableFormsList.appendChild(empty);
            }
            const svg = (id) => { const ns = 'http://www.w3.org/2000/svg'; const el = document.createElementNS(ns, 'svg'); el.setAttribute('aria-hidden', 'true'); const use = document.createElementNS(ns, 'use'); use.setAttribute('href', '#' + id); el.appendChild(use); return el; };
            const make = (tag, cls, text) => { const el = document.createElement(tag); if (cls) el.className = cls; if (text != null) el.textContent = text; return el; };
            formsToShow.forEach(form => {
                const { form: info, cat } = fsCatalogEntry(form.id);
                const free = !!(info.free || cat.free);
                const code = info.code || (String(form.name || '').match(/\b([A-Z]{1,5}-\d{2,4}[A-Z]?)\b/) || [])[1] || 'Court form';

                const li = make('li', 'fs-form-card fs-accent-' + (cat.color || 'slate'));
                li.dataset.category = cat.id;

                const head = make('div', 'fs-form-card__head');
                const tile = make('span', 'fs-icon-tile fs-icon-tile--accent');
                tile.appendChild(svg(cat.icon || 'i-file'));
                head.appendChild(tile);
                head.appendChild(make('span', 'fs-form-card__code', code));
                const pills = make('span', 'fs-form-card__pills');
                pills.appendChild(make('span', 'fs-pill fs-pill--live', 'Available'));
                if (free) pills.appendChild(make('span', 'fs-pill fs-pill--free', 'Free'));
                if (showArchivedForms && normalizeFormStatus(form.status) === 'Archived') pills.appendChild(make('span', 'fs-pill fs-pill--soon', 'Archived'));
                head.appendChild(pills);

                li.appendChild(head);
                li.appendChild(make('h3', '', info.title || form.name));
                li.appendChild(make('p', '', info.summary || form.description || 'Official California court form.'));
                if (info.who) {
                    const meta = make('ul', 'fs-form-card__meta');
                    const item = make('li');
                    item.appendChild(svg('i-check'));
                    item.appendChild(document.createTextNode(info.who));
                    meta.appendChild(item);
                    li.appendChild(meta);
                }

                const foot = make('div', 'fs-form-card__foot');
                if (!free) foot.appendChild(make('p', 'fs-form-card__price', 'You\u2019ll see the price before you pay'));
                const addButton = make('button', 'fs-btn fs-btn--block form-action-button', 'Start ' + code + ' ');
                addButton.type = 'button';
                addButton.appendChild(svg('i-arrow'));
                addButton.setAttribute('aria-label', 'Start ' + (info.title || form.name));
                addButton.dataset.formId = form.id;
                addButton.dataset.formUrl = form.url;
                addButton.dataset.formName = form.name;
                addButton.addEventListener('click', (e) => {
                    e.preventDefault();
                    addFormToPortfolio(form.id, form.url, form.name);
                });
                foot.appendChild(addButton);
                li.appendChild(foot);
                availableFormsList.appendChild(li);
            });
            // Animate in
            availableFormsList.classList.remove('fade-out');
            availableFormsList.classList.add('fade-in');
        }, 180);
        // Update pagination buttons
        const prevBtn = document.getElementById('forms-prev-btn');
        const nextBtn = document.getElementById('forms-next-btn');
        prevBtn.disabled = (page === 0);
        nextBtn.disabled = (page >= totalPages - 1);
    } catch (error) {
        console.error('Error rendering available forms:', error);
    }
}

function getAvailableFormsFilters() {
    const searchInput = document.getElementById('available-forms-search');
    const zipInput = document.getElementById('available-forms-zip');
    return {
        search: searchInput ? searchInput.value.trim() : '',
        zip: zipInput ? zipInput.value.trim() : ''
    };
}

function updateArchivedFormsIndicator() {
    const indicator = document.getElementById('archived-forms-indicator');
    if (!indicator) return;
    if (showArchivedForms) {
        indicator.textContent = 'Archived forms are visible (Ctrl/Cmd + CapsLock to hide)';
        indicator.style.display = 'block';
    } else {
        indicator.textContent = 'Archived forms are hidden (Ctrl/Cmd + CapsLock to show)';
        indicator.style.display = 'none';
    }
}

function toggleArchivedFormsVisibility() {
    showArchivedForms = !showArchivedForms;
    updateArchivedFormsIndicator();
    const filters = getAvailableFormsFilters();
    renderAvailableForms(0, filters.search, filters.zip);
}

// Variables to store pending form data for duplicate confirmation
let pendingFormData = null;

async function addFormToPortfolio(formId, formUrl, formName) {
    const user = auth.currentUser;
    if (!user) {
        window.location.href = formUrl;
        return;
    }
    // Require zip code to be entered, or use user settings zip
    const zipInput = document.getElementById('available-forms-zip');
    let zipValue = zipInput ? zipInput.value.trim() : '';
    let userZip = '';
    let userCounty = '';
    let userData = null;
    if (!zipValue) {
        // Try to get zip from user settings
        try {
            const userDoc = await db.collection('users').doc(user.uid).get();
            if (userDoc.exists) {
                userData = userDoc.data();
                userZip = userData.address && userData.address.zip ? userData.address.zip.trim() : '';
                zipValue = userZip;
            }
        } catch (e) {
            // fallback: do nothing
        }
        if (!zipValue) {
            alert('Please enter a zip code above or add your zip code in your user settings.');
            return;
        }
    }
    // Find county for this zip
    const countyZipMap = await loadCountyZipMap();
    let foundCounty = null;
    for (const [county, zips] of Object.entries(countyZipMap)) {
        if (zips.includes(zipValue)) {
            foundCounty = county;
            break;
        }
    }
    if (!foundCounty) {
        alert('No county found for this zip code.');
        return;
    }
    // Check if form supports this county
    let formObj = null;
    if (!availableFormsData.length) {
        availableFormsData = await loadAvailableForms();
    }
    formObj = availableFormsData.find(f => f.id === formId);
    if (formObj && (!Array.isArray(formObj.counties) || !formObj.counties.includes(foundCounty))) {
        alert(`This form is not offered in ${foundCounty} please select another form or try a different zip code.`);
        return;
    }
    const userId = user.uid;
    
    // Check if user already has this form for this county
    try {
        // Query all forms to check for duplicates of the same form type in the same county
        const formsSnapshot = await db.collection('users').doc(userId).collection('forms').get();
        let duplicateFound = false;
        
        formsSnapshot.forEach(doc => {
            const formData = doc.data();
            // Check if this is the same form type (by formId or originalFormId) and same county
            if ((formData.originalFormId === formId || doc.id === formId) && formData.countyName === foundCounty) {
                duplicateFound = true;
            }
        });
        
        if (duplicateFound) {
            // Show duplicate confirmation modal
            showDuplicateFormModal(formName, foundCounty, formId, formUrl, foundCounty);
            return;
        }
        
        // No duplicate found, proceed with adding the form
        await addFormToPortfolioInternal(formId, formUrl, formName, foundCounty);
    } catch (error) {
        console.error('Error checking for duplicate form:', error);
    }
}




async function addFormToPortfolioInternal(formId, formUrl, formName, countyName, isDuplicate = false, defendantName = null, zipCode = null) {
    const user = auth.currentUser;
    if (!user) {
        window.location.href = formUrl;
        return;
    }
    
    const userId = user.uid;
    try {
        if (isDuplicate) {
            // For duplicates, always create a new document with a unique ID
            const newFormRef = db.collection('users').doc(userId).collection('forms').doc();
            const formData = {
                originalFormId: formId, // Keep reference to original form ID
                name: formName,
                url: formUrl,
                addedAt: firebase.firestore.FieldValue.serverTimestamp(),
                lastOpened: firebase.firestore.FieldValue.serverTimestamp(),
                countyName: countyName,
                isDuplicate: true
            };
            await newFormRef.set(formData);
            // No need to call fetchMyForms, real-time listener will update
            // Append county information to the URL for autosave separation
            const separator = formUrl.includes('?') ? '&' : '?';
            let url = formUrl + separator + 'county=' + encodeURIComponent(countyName);
            url = appendCourtAddress(url, countyName);
            window.location.href = url;
        } else {
            // For new forms, check if it already exists for the same county
            const formsSnapshot = await db.collection('users').doc(userId).collection('forms').get();
            let existingFormDoc = null;
            
            formsSnapshot.forEach(doc => {
                const formData = doc.data();
                // Check if this is the same form type and same county
                if ((formData.originalFormId === formId || doc.id === formId) && formData.countyName === countyName) {
                    existingFormDoc = doc;
                }
            });
            
            if (existingFormDoc) {
                // Update lastOpened in Firestore for the existing form
                const updateData = {
                    lastOpened: firebase.firestore.FieldValue.serverTimestamp(),
                    countyName: countyName
                };
                await existingFormDoc.ref.update(updateData);
                // Append county information to the URL for autosave separation
                const separator = formUrl.includes('?') ? '&' : '?';
                let url = formUrl + separator + 'county=' + encodeURIComponent(countyName);
                url = appendCourtAddress(url, countyName);
                window.location.href = url;
            } else {
                // Create a new form document with auto-generated ID
                const newFormRef = db.collection('users').doc(userId).collection('forms').doc();
                const formData = {
                    originalFormId: formId, // Keep reference to original form ID
                    name: formName,
                    url: formUrl,
                    addedAt: firebase.firestore.FieldValue.serverTimestamp(),
                    lastOpened: firebase.firestore.FieldValue.serverTimestamp(),
                    countyName: countyName
                };
                await newFormRef.set(formData);
                // No need to call fetchMyForms, real-time listener will update
                // Append county information to the URL for autosave separation
                const separator = formUrl.includes('?') ? '&' : '?';
                let url = formUrl + separator + 'county=' + encodeURIComponent(countyName);
                url = appendCourtAddress(url, countyName);
                window.location.href = url;
            }
        }
    } catch (error) {
        console.error('Error handling form:', error);
    }
}




























   // Patch addFormToPortfolio to show county modal first
   const originalAddFormToPortfolio = addFormToPortfolio;
addFormToPortfolio = async function(formId, formUrl, formName) {
    const user = auth.currentUser;
    if (!user) {
        window.location.href = formUrl;
        return;
    }
    
    // Show county selection modal
    showCountyModal(formId, formUrl, formName);
};

// Patch addFormToPortfolioInternal to accept defendantName
const originalAddFormToPortfolioInternal = addFormToPortfolioInternal;
addFormToPortfolioInternal = async function(formId, formUrl, formName, countyName, isDuplicate = false, defendantName = null) {
    const user = auth.currentUser;
    if (!user) {
        window.location.href = formUrl;
        return;
    }
    const userId = user.uid;
    try {
        if (isDuplicate) {
            const newFormRef = db.collection('users').doc(userId).collection('forms').doc();
            await newFormRef.set({
                originalFormId: formId,
                name: formName,
                url: formUrl,
                addedAt: firebase.firestore.FieldValue.serverTimestamp(),
                lastOpened: firebase.firestore.FieldValue.serverTimestamp(),
                countyName: countyName,
                isDuplicate: true
            });
            const separator = formUrl.includes('?') ? '&' : '?';
            let url = formUrl + separator + 'county=' + encodeURIComponent(countyName);
            url = appendCourtAddress(url, countyName);
            window.location.href = url;
        } else {
            const formsSnapshot = await db.collection('users').doc(userId).collection('forms').get();
            let existingFormDoc = null;
            formsSnapshot.forEach(doc => {
                const formData = doc.data();
                if ((formData.originalFormId === formId || doc.id === formId) && formData.countyName === countyName) {
                    existingFormDoc = doc;
                }
            });
            if (existingFormDoc) {
                await existingFormDoc.ref.update({
                    lastOpened: firebase.firestore.FieldValue.serverTimestamp(),
                    countyName: countyName,
                    defendantName: null,
                    zipCode: null
                });
                const separator = formUrl.includes('?') ? '&' : '?';
                let url = formUrl + separator + 'county=' + encodeURIComponent(countyName);
                url = appendCourtAddress(url, countyName);
                window.location.href = url;
            } else {
                const newFormRef = db.collection('users').doc(userId).collection('forms').doc();
                await newFormRef.set({
                    originalFormId: formId,
                    name: formName,
                    url: formUrl,
                    addedAt: firebase.firestore.FieldValue.serverTimestamp(),
                    lastOpened: firebase.firestore.FieldValue.serverTimestamp(),
                    countyName: countyName
                });
                const separator = formUrl.includes('?') ? '&' : '?';
                let url = formUrl + separator + 'county=' + encodeURIComponent(countyName);
                url = appendCourtAddress(url, countyName);
                window.location.href = url;
            }
        }
    } catch (error) {
        console.error('Error handling form:', error);
    }
};

// Patch renderMyForms to show defendant name if present

// One card design for "Your forms" and "Your documents" (styles: .fs-saved in css/formstar.css).
function fsSavedCard(opts) {
    const { form: info, cat } = fsCatalogEntry(opts.formId);
    const ns = 'http://www.w3.org/2000/svg';
    const svg = (id) => { const el = document.createElementNS(ns, 'svg'); el.setAttribute('aria-hidden', 'true'); const u = document.createElementNS(ns, 'use'); u.setAttribute('href', '#' + id); el.appendChild(u); return el; };
    const make = (tag, cls, text) => { const el = document.createElement(tag); if (cls) el.className = cls; if (text != null) el.textContent = text; return el; };
    const titleText = info.title || opts.title || 'Court form';
    const code = info.code || opts.code || (String(opts.title || '').match(/\b([A-Z]{1,5}-\d{2,4}[A-Z]?)\b/) || [])[1] || '';

    const li = make('li', 'fs-saved fs-accent-' + (cat.color || 'slate'));
    const top = make('div', 'fs-saved__top');
    const select = make('label', 'fs-saved__select');
    const checkbox = make('input', 'form-checkbox');
    checkbox.type = 'checkbox';
    checkbox.setAttribute('aria-label', 'Select ' + titleText);
    if (opts.dataset) Object.assign(checkbox.dataset, opts.dataset);
    checkbox.addEventListener('change', (e) => { opts.onSelect(checkbox.checked); e.stopPropagation(); });
    checkbox.addEventListener('click', (e) => e.stopPropagation());
    select.addEventListener('click', (e) => e.stopPropagation());
    select.appendChild(checkbox);
    const tile = make('span', 'fs-icon-tile fs-icon-tile--accent');
    tile.appendChild(svg(cat.icon || 'i-file'));
    top.appendChild(tile);
    top.appendChild(make('span', 'fs-saved__time', opts.time));
    top.appendChild(select);
    li.appendChild(top);

    // Where it stands: in progress, finished (saved from the finish screen) or purchased (the old checkout).
    const STATUS = { progress: 'In progress', finished: 'Finished', purchased: 'Purchased' };
    if (code || opts.status) {
        const row = make('p', 'fs-saved__code');
        if (code) row.appendChild(document.createTextNode(code));
        if (opts.status) row.appendChild(make('span', 'fs-saved__status fs-saved__status--' + opts.status, STATUS[opts.status]));
        li.appendChild(row);
    }
    li.appendChild(make('h3', 'fs-saved__title', titleText));

    const meta = make('ul', 'fs-saved__meta');
    const addMeta = (icon, text) => { const m = make('li'); m.appendChild(svg(icon)); m.appendChild(document.createTextNode(text)); meta.appendChild(m); };
    if (opts.county) addMeta('i-map', /county$/i.test(opts.county.trim()) ? opts.county.trim() : opts.county.trim() + ' County');
    if (opts.party) addMeta('i-users', 'Other party: ' + opts.party.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' '));
    if (opts.files > 1) addMeta('i-file', opts.files + ' files');
    if (meta.children.length) li.appendChild(meta);

    const actions = make('div', 'fs-saved__actions');
    // A finished form's Preview, above its Download (owner's request, November 30, 2026).
    if (opts.preview) {
        const look = make('button', 'fs-btn fs-btn--secondary fs-btn--block fs-saved__preview', opts.preview.text + ' ');
        look.type = 'button';
        look.appendChild(svg('i-eye'));
        look.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); opts.preview.onOpen(look, li); });
        actions.appendChild(look);
    }
    const button = make('button', 'fs-btn fs-btn--block', opts.buttonText + ' ');
    button.type = 'button';
    button.appendChild(svg(opts.buttonIcon || 'i-arrow'));
    button.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); opts.onOpen(button, li); });
    actions.appendChild(button);
    li.appendChild(actions);
    li.addEventListener('click', () => opts.onOpen(button, li));
    return li;
}

const originalRenderMyForms = renderMyForms;
renderMyForms = function(forms) {
    fsMine.forms = forms;
    fsMine.formsIn = true;
    renderMine();
};
function formCard(form) {
    const when = (v) => v && v.toDate ? v.toDate() : new Date(v);
    const open = async () => {
        showSavingOverlay('Opening your form…', false);
        const userId = auth.currentUser.uid;
        const formRef = db.collection('users').doc(userId).collection('forms').doc(form.id);
        try {
            await formRef.set({ lastOpened: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
            const doc = await formRef.get();
            const defendantName = doc.exists ? doc.data().defendantName : '';
            hideSavingOverlay();
            const separator = form.url.includes('?') ? '&' : '?';
            // Always point at the ../Forms/ folder
            let correctedUrl = form.url;
            if (correctedUrl.includes('Pages/Forms/')) {
                correctedUrl = correctedUrl.replace('Pages/Forms/', '../Forms/');
            } else if (correctedUrl.startsWith('Pages/')) {
                correctedUrl = correctedUrl.replace('Pages/', '../Forms/');
            } else if (!correctedUrl.startsWith('../') && !correctedUrl.startsWith('http')) {
                correctedUrl = '../Forms/' + correctedUrl;
            }
            let url = correctedUrl + separator + 'county=' + encodeURIComponent(form.countyName || '') + '&portfolioId=' + encodeURIComponent(form.id);
            url = appendCourtAddress(url, form.countyName);
            window.location.href = url;
        } catch (err) {
            hideSavingOverlay();
            alert('We couldn’t open that form. Please try again.');
        }
    };
    return fsSavedCard({
        formId: form.originalFormId || form.formId || '',
        status: 'progress',
        title: form.name,
        time: form.lastOpened ? 'Last opened ' + timeAgo(when(form.lastOpened)) : 'Not opened yet',
        county: form.countyName,
        party: form.defendantName,
        buttonText: 'Continue',
        dataset: { formId: form.id },
        onSelect: (on) => { if (on) selectedForms.add(form.id); else selectedForms.delete(form.id); updateRemoveSelectedButton(); },
        onOpen: open
    });
}

/* A form finished signed out (owner's request, December 1, 2026: "the moment they sign in/create an account,
   they will see their form entry in Your forms"). Its finish screen's Continue (js/my-documents.js) left
   fs_pending_save in this tab and came here by way of signing in. Its card shows at once, "Saving to My Forms",
   while this tab's copy of the form, its answers kept in this tab (js/interview.js), opens in a hidden frame
   with ?fs_save=1 and saves itself the way a signed-in finish does; it says when it's done. No PDF is kept in
   the browser on the way (a safety packet keeps nothing past the tab). If it can't, the card says so and opens
   the form, whose finish screen saves it. Test: tools/tests/my-documents.test.js. */
function fsPendingSave() {
    let job = null;
    try { job = JSON.parse(sessionStorage.getItem('fs_pending_save') || 'null'); sessionStorage.removeItem('fs_pending_save'); } catch (e) { job = null; }
    if (!job || !/^[A-Za-z0-9_-]+$/.test(job.folder || '') || !/^[A-Za-z0-9_-]+\.html$/.test(job.page || '') || !/^[A-Za-z0-9_-]+$/.test(job.copy || '')) return;
    if (Date.now() - (job.at || 0) > 3 * 60 * 60 * 1000) return;   // an old one, from a tab left open
    const formUrl = '../Forms/' + job.folder + '/' + job.page + '?portfolioId=' + encodeURIComponent(job.copy);
    fsMine.saving = Object.assign({}, job, { url: formUrl });
    renderMine();
    const frame = document.createElement('iframe');
    frame.title = 'Saving your forms';
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText = 'position:absolute;left:-10000px;top:0;width:1024px;height:768px;border:0;visibility:hidden;';
    let over = false;
    const end = (ok) => {
        if (over) return;
        over = true;
        window.removeEventListener('message', onMessage);
        clearTimeout(timer);
        frame.remove();   // it has said it is done; nothing of it is needed
        if (ok) fsMine.saving = null;
        else fsMine.saving = Object.assign({}, fsMine.saving, { failed: true });
        renderMine();
    };
    const onMessage = (e) => {
        if (e.origin !== location.origin || e.source !== frame.contentWindow || !e.data || e.data.type !== 'fs-save') return;
        if (e.data.copy && e.data.copy !== job.copy) return;
        end(!!e.data.ok);
    };
    window.addEventListener('message', onMessage);
    const timer = setTimeout(() => end(false), 5 * 60 * 1000);
    frame.src = formUrl + '&fs_save=1';
    document.body.appendChild(frame);
}
function fsSavingCard(job) {
    const li = fsSavedCard({
        formId: job.folder,
        status: 'finished',
        title: job.title || getFormDisplayName(job.folder),
        time: job.failed ? 'Not saved yet' : 'Saving to My Forms…',
        buttonText: job.failed ? 'Open the form to save it' : 'Saving…',
        onSelect: () => {},
        onOpen: () => { if (job.failed) window.location.href = job.url; }
    });
    li.classList.add(job.failed ? 'is-save-failed' : 'is-saving');
    li.setAttribute('aria-busy', job.failed ? 'false' : 'true');
    li.querySelectorAll('.form-checkbox').forEach((b) => { b.disabled = true; });
    if (!job.failed) li.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    else {
        const note = document.createElement('p');
        note.className = 'fs-saved__note';
        note.textContent = 'We couldn\u2019t save it to My Forms just now. Open the form: its finish screen saves it.';
        li.insertBefore(note, li.querySelector('.fs-saved__actions') || null);
    }
    return li;
}

/* Your forms: every form in progress and every finished or purchased document, newest first, with a
   status on each card and All / In progress / Finished above them. */
const fsMine = { forms: [], docs: [], formsIn: false, docsIn: false, filter: 'all', pending: new Set(), hold: false, saving: null };
function renderMine() {
    if (!FS_CATALOG) { fsCatalogReady.then(renderMine); return; }
    if (fsMine.hold) return;   // cards are leaving (Delete selected); it redraws when they're gone
    const when = (v) => (v && v.toDate ? v.toDate() : (v ? new Date(v) : null));
    const items = [];
    // Not the ones being deleted (Delete selected), whatever a listener's list still says.
    fsMine.forms.filter((form) => !fsMine.pending.has('form:' + form.id)).forEach((form) => items.push({ status: 'progress', at: when(form.lastOpened), card: () => formCard(form) }));
    const docs = fsMine.docs.filter((d) => !fsMine.pending.has('doc:' + d.id) && !(fsMine.saving && !fsMine.saving.failed && d.caseId === fsMine.saving.copy))
        .sort((a, b) => (when(b.purchaseDate) || 0) - (when(a.purchaseDate) || 0));
    groupDocumentsByFormAndTime(docs).forEach((group) => {
        const at = group.reduce((d, x) => { const t = when(x.purchaseDate); return t && (!d || t > d) ? t : d; }, null);
        items.push({ status: 'finished', at: at || new Date(), card: () => renderDocumentGroup(group) });
    });
    items.sort((a, b) => (b.at || 0) - (a.at || 0));
    // The form being saved from the finish screen's Continue (fsPendingSave), first, until it's saved.
    if (fsMine.saving) items.unshift({ status: 'finished', at: new Date(), card: () => fsSavingCard(fsMine.saving) });
    selectedForms.clear();
    selectedDocuments.clear();
    myFormsList.innerHTML = '';
    items.forEach((it) => { const li = it.card(); li.dataset.status = it.status; myFormsList.appendChild(li); });
    const counts = { all: items.length, progress: items.filter((i) => i.status === 'progress').length, finished: items.filter((i) => i.status === 'finished').length };
    const bar = document.getElementById('my-forms-filter');
    if (bar) {
        bar.hidden = items.length === 0;
        bar.querySelectorAll('[data-mine]').forEach((b) => {
            const k = b.getAttribute('data-mine');
            b.querySelector('.fs-mine-count').textContent = counts[k];
            b.setAttribute('aria-pressed', fsMine.filter === k ? 'true' : 'false');
        });
    }
    applyMineFilter();
    // Nothing in it: no section at all (owner's request, November 25, 2026); My Forms goes straight to
    // Start a new form. It appears with the first form started or finished.
    noFormsMessage.style.display = 'none';
    const section = document.getElementById('portfolio-section');
    if (section) section.style.display = items.length ? 'block' : 'none';
    updateRemoveSelectedButton();
}
function applyMineFilter() {
    let shown = 0;
    myFormsList.querySelectorAll(':scope > li').forEach((li) => {
        const on = fsMine.filter === 'all' || li.dataset.status === fsMine.filter || (fsMine.filter === 'finished' && li.dataset.status === 'purchased');
        li.classList.toggle('is-filtered-out', !on);
        if (on) shown++;
    });
    const none = document.getElementById('my-forms-none');
    if (none) none.hidden = shown > 0 || myFormsList.children.length === 0;
}
document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-mine]');
    if (!b) return;
    fsMine.filter = b.getAttribute('data-mine');
    document.querySelectorAll('#my-forms-filter [data-mine]').forEach((x) => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
    applyMineFilter();
});

function showDuplicateFormModal(formName, countyName, formId, formUrl, newCountyName) {
    const modal = document.getElementById('duplicate-form-modal');
    const message = document.getElementById('duplicate-form-message');
    const yesBtn = document.getElementById('duplicate-form-yes-btn');
    const cancelBtn = document.getElementById('duplicate-form-cancel-btn');
    
    // Set the message
    message.textContent = `You already have a ${formName} form for ${countyName} County in your portfolio, would you like to add another?`;
    
    // Store the pending form data (preserve zipCode from pendingCountyData if available)
    pendingFormData = {
        formId: formId,
        formUrl: formUrl,
        formName: formName,
        countyName: newCountyName,
        zipCode: pendingCountyData ? pendingCountyData.zipCode : null
    };
    
    // Show the modal
    modal.style.display = 'block';
    
    // Add event listeners for the buttons
    yesBtn.onclick = async function() {
        closeDuplicateFormModal();
        if (pendingFormData) {
            // Check if the form requires a defendant
            let formObj = null;
            if (!availableFormsData.length) {
                availableFormsData = await loadAvailableForms();
            }
            formObj = availableFormsData.find(f => f.id === pendingFormData.formId);
            
            if (formObj && formObj.defendant && formObj.defendant.toUpperCase() === 'YES') {
                // Show defendant modal for duplicate
                showDefendantModal(formObj, pendingFormData.formId, pendingFormData.formUrl, pendingFormData.formName, pendingFormData.countyName, true);
            } else {
                // No defendant required, add directly
                await addFormToPortfolioInternal(pendingFormData.formId, pendingFormData.formUrl, pendingFormData.formName, pendingFormData.countyName, true, null, pendingFormData.zipCode);
            }
            pendingFormData = null;
        }
    };
    
    cancelBtn.onclick = function() {
        closeDuplicateFormModal();
        pendingFormData = null;
    };
}

function closeDuplicateFormModal() {
    const modal = document.getElementById('duplicate-form-modal');
    modal.style.display = 'none';
}

// Available Forms Click Handler - Keep existing functionality
availableFormsList.addEventListener('click', async (e) => {
    e.preventDefault();
    if (e.target.tagName === 'A') {
        const formId = e.target.getAttribute('data-form-id');
        const formUrl = e.target.getAttribute('data-form-url');
        const formName = e.target.textContent;
        
        addFormToPortfolio(formId, formUrl, formName);
    }
});

// User Settings Form Handler
// The address is checked before it's saved: every interview's court county starts from it
// (js/address-check.js; owner's request, November 25, 2026).
const checkSettingsAddress = window.FormStarAddress ? window.FormStarAddress.attach({
    street: document.getElementById('settings-street'), city: document.getElementById('settings-city'),
    state: document.getElementById('settings-state'), zip: document.getElementById('settings-zip'),
    hint: document.getElementById('settings-zip-place') }) : null;
userSettingsForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!isSettingsChanged()) {
        closeSettings();
        return;
    }
    settingsError.textContent = '';
    if (checkSettingsAddress) {
        const addressCheck = await checkSettingsAddress();
        if (!addressCheck.ok) { settingsError.textContent = Object.values(addressCheck.errors)[0]; return; }
    }
    const userId = auth.currentUser.uid;
    const signInEmail = auth.currentUser.email || '';
    const wantedEmail = document.getElementById('settings-email').value.trim();
    const changingEmail = !!wantedEmail && wantedEmail.toLowerCase() !== signInEmail.toLowerCase();
    const updatedData = {
        firstName: document.getElementById('settings-first-name').value.trim(),
        lastName: document.getElementById('settings-last-name').value.trim(),
        email: document.getElementById('settings-email').value.trim(),
        phone: document.getElementById('settings-phone').value.trim(),
        address: {
            street: document.getElementById('settings-street').value.trim(),
            city: document.getElementById('settings-city').value.trim(),
            state: document.getElementById('settings-state').value,
            zip: document.getElementById('settings-zip').value.trim()
        },
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    };
    // The profile keeps the sign-in email until the new one is confirmed (fsSyncProfileEmail): it was
    // saved first and then refused by Firebase, leaving a profile email nobody could sign in with
    // (November 30, 2026 audit).
    if (changingEmail) updatedData.email = signInEmail;
    try {
        // Update user document (create if doesn't exist)
        await db.collection('users').doc(userId).set(updatedData, { merge: true });
        // The interviews pick the court's county from this ZIP (js/site.js keeps it for them).
        if (window.FormStarAccount) window.FormStarAccount.remember(updatedData.address || {});
        // Update welcome message if it exists
        if (welcomeMessage) {
            welcomeMessage.textContent = `Welcome ${updatedData.firstName} ${updatedData.lastName}`;
        }
        // Update portfolio welcome message if it exists

        if (changingEmail) {
            await fsChangeSignInEmail(wantedEmail);
            return;   // Settings stays open, saying where the link went.
        }
        closeSettings();
    } catch (error) {
        settingsError.classList.remove('is-info');
        settingsError.textContent = fsAccountError(error);
        console.error('Error updating profile:', error);
    }
});

// --- Confirm it's you ---
// Firebase deletes an account, or changes its sign-in email, only within about five minutes of signing
// in ("auth/requires-recent-login"), and sessions here last for days. Before November 30, 2026, Delete
// my account removed every form and document and was then refused, leaving an empty account; the email
// change was refused the same way. Both now ask for the password first (#reauth-modal, Pages/forms.html).
// Resolves once Firebase accepts the password; rejects { cancelled: true } if the person cancels.
// Test: tools/tests/account-settings.test.js.
function fsConfirmPassword(message) {
    return new Promise((resolve, reject) => {
        const modal = document.getElementById('reauth-modal');
        const input = document.getElementById('reauth-password');
        const err = document.getElementById('reauth-error');
        const ok = document.getElementById('reauth-submit');
        const cancel = document.getElementById('reauth-cancel');
        const user = auth.currentUser;
        if (!modal || !user || !user.email) { reject(new Error('no password check here')); return; }
        document.getElementById('reauth-message').textContent = message;
        const who = document.getElementById('reauth-username');   // for the password manager (Pages/forms.html)
        if (who) who.value = user.email;
        input.value = '';
        err.style.display = 'none';
        modal.style.display = 'block';
        setTimeout(() => input.focus(), 0);
        const off = new AbortController();
        const done = () => { off.abort(); input.value = ''; modal.style.display = 'none'; };
        const say = (text) => { err.textContent = text; err.style.display = 'block'; };
        const submit = async () => {
            if (!input.value) { say('Enter your password.'); return; }
            ok.disabled = true;
            try {
                await user.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(user.email, input.value));
                done();
                resolve();
            } catch (e) {
                const code = (e && e.code) || '';
                say(/wrong-password|invalid-credential|invalid-login-credentials/.test(code) ? 'That password isn’t right. Try again.'
                    : code === 'auth/too-many-requests' ? 'Too many tries. Wait a few minutes, then try again.'
                    : 'We couldn’t check your password just now. Try again.');
                input.select();
            } finally { ok.disabled = false; }
        };
        const quit = () => { done(); reject(Object.assign(new Error('cancelled'), { cancelled: true })); };
        ok.addEventListener('click', submit, { signal: off.signal });
        cancel.addEventListener('click', quit, { signal: off.signal });
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); submit(); } else if (e.key === 'Escape') { e.preventDefault(); quit(); }
        }, { signal: off.signal });
    });
}

// The sign-in email changes only through a link Firebase sends to the new address: the project has
// email enumeration protection on, which refuses a direct change (updateEmail) every time.
async function fsChangeSignInEmail(newEmail) {
    const box = document.getElementById('settings-email');
    try {
        await fsConfirmPassword('Enter your password to change your sign-in email to ' + newEmail + '.');
    } catch (e) {
        if (box) box.value = auth.currentUser.email || '';
        settingsError.classList.remove('is-info');
        settingsError.textContent = 'Your other changes are saved. Your sign-in email wasn’t changed.';
        return;
    }
    await auth.currentUser.verifyBeforeUpdateEmail(newEmail);
    if (box) box.value = auth.currentUser.email || '';
    if (typeof storeOriginalSettings === 'function') storeOriginalSettings();
    settingsError.classList.add('is-info');
    settingsError.textContent = 'We sent a link to ' + newEmail + '. Your sign-in email changes to it when you open that link. Until then, keep signing in with ' + (auth.currentUser.email || 'your current email') + '.';
}

// What went wrong, in words a person can act on.
function fsAccountError(e) {
    const code = e && e.code;
    if (code === 'auth/email-already-in-use') return 'That email already has a FormStar account.';
    if (code === 'auth/invalid-email') return 'That doesn’t look like an email address.';
    if (code === 'auth/requires-recent-login') return 'For your safety, sign out and back in, then try again.';
    if (code === 'auth/too-many-requests') return 'Too many tries. Wait a few minutes, then try again.';
    return (e && e.message) || 'Something went wrong. Try again.';
}

// After the person opens the link, Firebase's sign-in email is the new one: the profile follows it.
function fsSyncProfileEmail(user, userData) {
    if (!user || !user.email || !userData || userData.email === user.email) return;
    db.collection('users').doc(user.uid).set({ email: user.email }, { merge: true }).catch((e) => console.warn('Profile email not updated', e));
}

// Phone number auto-formatting for xxx-xxx-xxxx
const phoneInput = document.getElementById('settings-phone');
if (phoneInput) {
    phoneInput.addEventListener('input', function(e) {
        let value = phoneInput.value.replace(/\D/g, '');
        if (value.length > 3 && value.length <= 6) {
            value = value.replace(/(\d{3})(\d+)/, '$1-$2');
        } else if (value.length > 6) {
            value = value.replace(/(\d{3})(\d{3})(\d+)/, '$1-$2-$3');
        }
        phoneInput.value = value;
    });
}

// Update the auth state listener in forms.html
auth.onAuthStateChanged(async (user) => {
    if (user) {
        // Your forms shows itself once it has something in it (renderMine).
        if (settingsButton) settingsButton.style.display = 'inline-block';
        if (logoutButton) logoutButton.style.display = 'block';
        if (signInBtn) signInBtn.style.display = 'none';
        try {
            // Get user document from Firestore with retry logic for new users
            let userDoc = await db.collection('users').doc(user.uid).get();
            let retryCount = 0;
            const maxRetries = 3;
            
            // If user document doesn't exist, wait a bit and retry (for new users)
            while (!userDoc.exists && retryCount < maxRetries) {
                console.log(`User document not found, retrying... (${retryCount + 1}/${maxRetries})`);
                await new Promise(resolve => setTimeout(resolve, 1000)); // Wait 1 second
                userDoc = await db.collection('users').doc(user.uid).get();
                retryCount++;
            }
            
            if (userDoc.exists) {
                const userData = userDoc.data();
                // Update welcome message with actual name
                if (welcomeMessage) welcomeMessage.textContent = `${userData.firstName} ${userData.lastName}`;

                // Pre-populate settings form
                document.getElementById('settings-first-name').value = userData.firstName || '';
                document.getElementById('settings-last-name').value = userData.lastName || '';
                // The sign-in email, which is the one that works (a change waits for its link).
                document.getElementById('settings-email').value = user.email || userData.email || '';
                fsSyncProfileEmail(user, userData);
                document.getElementById('settings-phone').value = userData.phone || '';
                document.getElementById('settings-street').value = userData.address?.street || '';
                document.getElementById('settings-city').value = userData.address?.city || '';
                document.getElementById('settings-state').value = userData.address?.state || '';
                document.getElementById('settings-zip').value = userData.address?.zip || '';
                // Load user's forms
                listenToMyForms(user.uid);
                // Render available forms with buttons
                await renderAvailableForms();
            } else {
                // Create user document if it doesn't exist (fallback for users who somehow don't have data)
                const newUserData = {
                    firstName: '',
                    lastName: '',
                    email: user.email,
                    phone: '',
                    address: {
                        street: '',
                        city: '',
                        state: '',
                        zip: ''
                    },
                    createdAt: firebase.firestore.FieldValue.serverTimestamp()
                };
                await db.collection('users').doc(user.uid).set(newUserData);
                if (welcomeMessage) welcomeMessage.textContent = `Welcome User`;
                // Render available forms with buttons
                await renderAvailableForms();
                listenToMyForms(user.uid);
            }
        } catch (error) {
            console.error('Error loading user data:', error);
            if (welcomeMessage) welcomeMessage.textContent = 'Welcome User';
            listenToMyForms(user.uid);
        }
        if (settingsButton) settingsButton.addEventListener('click', openSettings);
        // Listen to My Documents
        listenToMyDocuments(user.uid);
        // A form just finished signed out, whose finish screen sent them to sign in: saved now.
        fsPendingSave();
    } else {
        const portfolioSection = document.getElementById('portfolio-section');
        if (portfolioSection) portfolioSection.style.display = 'none';
        if (settingsButton) settingsButton.style.display = 'none';
        if (logoutButton) logoutButton.style.display = 'none';
        if (signInBtn) signInBtn.style.display = 'inline-block';
        if (formsUnsubscribe) formsUnsubscribe();
        if (documentsUnsubscribe) documentsUnsubscribe();
    }
});

// Dropdown for Forms nav (copied from index.html)
document.addEventListener('DOMContentLoaded', function() {
    const formsWrapper = document.getElementById('forms-dropdown-wrapper');
    const formsLink = document.getElementById('forms-nav-link');
    const dropdownMenu = document.getElementById('forms-dropdown-menu');
    if (!formsWrapper || !formsLink) return; // the shared header (js/site.js) runs its own menu
    let dropdownOpen = false;
    function openDropdown() {
        formsWrapper.classList.add('open');
        dropdownOpen = true;
    }
    function closeDropdown() {
        formsWrapper.classList.remove('open');
        dropdownOpen = false;
    }
    formsLink.addEventListener('click', function(e) {
        e.preventDefault();
        dropdownOpen ? closeDropdown() : openDropdown();
    });
    document.addEventListener('mousedown', function(e) {
        if (!formsWrapper.contains(e.target)) {
            closeDropdown();
        }
    });
    formsLink.addEventListener('keydown', function(e) {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            dropdownOpen ? closeDropdown() : openDropdown();
        }
    });
});

// Ensure sign-in button only shows when not logged in
document.addEventListener('DOMContentLoaded', function() {
    const signInBtn = document.querySelector('.sign-in-btn');
    const auth = firebase.auth();
    auth.onAuthStateChanged(function(user) {
        if (user) {
            if (signInBtn) signInBtn.style.display = 'none';
        } else {
            if (signInBtn) signInBtn.style.display = 'block';
        }
    });
});

// Show/hide User Settings button based on auth state
const userSettingsBtn = document.getElementById('user-settings-btn');
auth.onAuthStateChanged(function(user) {
    if (user) {
        if (userSettingsBtn) userSettingsBtn.style.display = 'block';
    } else {
        if (userSettingsBtn) userSettingsBtn.style.display = 'none';
    }
});

// Update cart count
function updateCartCount() {
    const cartCountElement = document.getElementById('cart-count');
    if (cartCountElement && typeof getCartCount === 'function') {
        const count = getCartCount();
        cartCountElement.textContent = count;
        cartCountElement.style.display = count > 0 ? 'inline' : 'none';
    }
}

// Update cart count on page load and periodically
document.addEventListener('DOMContentLoaded', function() {
    updateCartCount();
    // Update cart count every 5 seconds
    setInterval(updateCartCount, 5000);
});
// Open settings modal on click, always autofill with latest user data
if (userSettingsBtn) {
    userSettingsBtn.addEventListener('click', async function() {
        const user = auth.currentUser;
        if (user) {
            try {
                const userDoc = await db.collection('users').doc(user.uid).get();
                if (userDoc.exists) {
                    const userData = userDoc.data();
                    document.getElementById('settings-first-name').value = userData.firstName || '';
                    document.getElementById('settings-last-name').value = userData.lastName || '';
                    document.getElementById('settings-email').value = user.email || userData.email || '';
                    document.getElementById('settings-phone').value = userData.phone || '';
                    document.getElementById('settings-street').value = userData.address?.street || '';
                    document.getElementById('settings-city').value = userData.address?.city || '';
                    document.getElementById('settings-state').value = userData.address?.state || '';
                    document.getElementById('settings-zip').value = userData.address?.zip || '';
                }
            } catch (error) {
                // fallback: do nothing
            }
        }
        openSettings();
    });
}

// Add search functionality for available forms
document.addEventListener('DOMContentLoaded', function() {
    const searchInput = document.getElementById('available-forms-search');
    if (searchInput) {
        searchInput.addEventListener('input', function() {
            const filters = getAvailableFormsFilters();
            renderAvailableForms(0, filters.search, filters.zip);
        });
    }
    
    // Load available forms for all users
    renderAvailableForms(0);
});

// Update cart count badge in header
function updateCartCountBadge() {
    const cartCountElement = document.getElementById('cart-count-badge');
    if (cartCountElement) {
        let count = 0;
        
        // Try getCartCount function first
        if (typeof getCartCount === 'function') {
            count = getCartCount();
        } else {
            // Fallback to checking both cookie and localStorage
            try {
                // Check cookie first
                function getCookie(name) {
                    const eq = name + '=';
                    const parts = document.cookie.split(';');
                    for (let c of parts) {
                        while (c.charAt(0) === ' ') c = c.slice(1);
                        if (c.indexOf(eq) === 0) return c.slice(eq.length);
                    }
                    return null;
                }
                
                let cartData = getCookie('formwiz_cart');
                if (!cartData) {
                    cartData = localStorage.getItem('formwiz_cart');
                }
                
                if (cartData) {
                    const decodedData = cartData.startsWith('%') ? decodeURIComponent(cartData) : cartData;
                    const cart = JSON.parse(decodedData);
                    count = Array.isArray(cart) ? cart.length : 0;
                }
            } catch (e) {
                console.error('Error getting cart count:', e);
                count = 0;
            }
        }
        
        cartCountElement.textContent = count;
        if (count > 0) {
            cartCountElement.style.display = 'flex';
        } else {
            cartCountElement.style.display = 'none';
        }
    }
}
document.addEventListener('DOMContentLoaded', function() {
    updateCartCountBadge();
    setInterval(updateCartCountBadge, 5000);
});

document.addEventListener('DOMContentLoaded', function() {
    const prevBtn = document.getElementById('forms-prev-btn');
    const nextBtn = document.getElementById('forms-next-btn');
    const searchInput = document.getElementById('available-forms-search');
    const zipInput = document.getElementById('available-forms-zip');
    if (prevBtn) {
        prevBtn.addEventListener('click', function() {
            const filters = getAvailableFormsFilters();
            renderAvailableForms(currentFormsPage - 1, filters.search, filters.zip);
        });
    }
    if (nextBtn) {
        nextBtn.addEventListener('click', function() {
            const filters = getAvailableFormsFilters();
            renderAvailableForms(currentFormsPage + 1, filters.search, filters.zip);
        });
    }
    if (searchInput) {
        searchInput.addEventListener('input', function() {
            const filters = getAvailableFormsFilters();
            renderAvailableForms(0, filters.search, filters.zip);
        });
    }
    if (zipInput) {
        zipInput.addEventListener('input', function(e) {
            // Only allow numbers, max 5 digits
            let val = zipInput.value.replace(/\D/g, '');
            if (val.length > 5) val = val.slice(0, 5);
            zipInput.value = val;
            const filters = getAvailableFormsFilters();
            renderAvailableForms(0, filters.search, filters.zip);
        });
    }
    // Initial render
    renderAvailableForms(0);
    updateArchivedFormsIndicator();
});

document.addEventListener('keydown', function(e) {
    const isToggle = (e.ctrlKey || e.metaKey) && (e.key === 'CapsLock' || e.code === 'CapsLock');
    if (isToggle && !e.repeat) {
        e.preventDefault();
        toggleArchivedFormsVisibility();
    }
});

document.addEventListener('DOMContentLoaded', function() {
    // Scroll to Available Forms
    const newFormBtn = document.getElementById('new-form-btn');
    if (newFormBtn) {
        newFormBtn.addEventListener('click', function() {
            const availableSection = document.querySelector('.main-forms-wrapper .forms-card:nth-of-type(2)');
            if (availableSection) {
                const rect = availableSection.getBoundingClientRect();
                const scrollTop = window.pageYOffset || document.documentElement.scrollTop;
                const sectionMiddle = rect.top + scrollTop + rect.height / 2;
                const viewportMiddle = window.innerHeight / 2;
                window.scrollTo({
                    top: sectionMiddle - viewportMiddle,
                    behavior: 'smooth'
                });
            }
        });
    }
    // Scroll to My Forms
    const myFormsBtn = document.getElementById('my-forms-btn');
    if (myFormsBtn) {
        myFormsBtn.addEventListener('click', function() {
            const portfolioSection = document.getElementById('portfolio-section');
            if (portfolioSection) {
                portfolioSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        });
    }
    // Scroll to My Documents
    const documentsBtn = document.getElementById('documents-btn');
    if (documentsBtn) {
        documentsBtn.addEventListener('click', function() {
            const documentsSection = document.getElementById('documents-section');
            if (documentsSection) {
                documentsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        });
    }
    // Open Settings Modal
    const settingsBtn = document.getElementById('settings-btn');
    if (settingsBtn) {
        settingsBtn.addEventListener('click', function() {
            openSettings();
        });
    }
});

// Settings modal logout button
const settingsLogoutBtn = document.getElementById('settings-logout-btn');
if (settingsLogoutBtn) {
    settingsLogoutBtn.addEventListener('click', function() {
        auth.signOut().then(() => {
            window.location.href = '../index.html';
        }).catch((error) => {
            alert('Sign Out Error: ' + error.message);
        });
    });
}

// New logic for settings modal buttons
const settingsSaveBtn = document.getElementById('settings-save-btn');
let originalSettings = {};
function getSettingsFormData() {
    return {
        firstName: document.getElementById('settings-first-name').value.trim(),
        lastName: document.getElementById('settings-last-name').value.trim(),
        email: document.getElementById('settings-email').value.trim(),
        phone: document.getElementById('settings-phone').value.trim(),
        street: document.getElementById('settings-street').value.trim(),
        city: document.getElementById('settings-city').value.trim(),
        state: document.getElementById('settings-state').value,
        zip: document.getElementById('settings-zip').value.trim()
    };
}
function isSettingsChanged() {
    const data = getSettingsFormData();
    return (
        data.firstName !== (originalSettings.firstName || '') ||
        data.lastName !== (originalSettings.lastName || '') ||
        data.email !== (originalSettings.email || '') ||
        data.phone !== (originalSettings.phone || '') ||
        data.street !== (originalSettings.street || '') ||
        data.city !== (originalSettings.city || '') ||
        data.state !== (originalSettings.state || '') ||
        data.zip !== (originalSettings.zip || '')
    );
}
// "Back" (nothing changed) closes without the browser's checks: an account saved before the address
// was required couldn't be closed with Back, because its empty boxes failed them.
if (settingsSaveBtn) settingsSaveBtn.addEventListener('click', (e) => {
    if (!isSettingsChanged()) { e.preventDefault(); closeSettings(); }
});
function updateSettingsSaveBtn() {
    if (isSettingsChanged()) {
        settingsSaveBtn.textContent = 'Save Changes';
        settingsSaveBtn.disabled = false;
    } else {
        settingsSaveBtn.textContent = 'Back';
        settingsSaveBtn.disabled = false;
    }
}
// On modal open, store original values
function storeOriginalSettings() {
    originalSettings = getSettingsFormData();
    updateSettingsSaveBtn();
}
// Attach to modal open logic
if (userSettingsBtn) {
    userSettingsBtn.addEventListener('click', async function() {
        storeOriginalSettings();
    });
}
// Also attach to openSettings()
function openSettings() {
    settingsModal.style.display = 'block';
    storeOriginalSettings();
    const zipBox = document.getElementById('settings-zip');
    if (zipBox) zipBox.dispatchEvent(new Event('change'));   // the county line under it
}
// Listen for changes
['settings-first-name','settings-last-name','settings-email','settings-phone','settings-street','settings-city','settings-state','settings-zip'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
        el.addEventListener('input', updateSettingsSaveBtn);
        el.addEventListener('change', updateSettingsSaveBtn);
    }
});

document.addEventListener('visibilitychange', function() {
    if (document.visibilityState === 'visible' && auth.currentUser) {
        listenToMyForms(auth.currentUser.uid);
    }
});

document.addEventListener('DOMContentLoaded', function() {
    // ... existing code ...
    // Delete Account button logic
    const deleteBtn = document.getElementById('settings-delete-btn');
    if (deleteBtn) {
        deleteBtn.addEventListener('click', async function() {
            if (!confirm('Are you sure you want to delete your account? This cannot be undone.')) return;
            const user = auth.currentUser;
            if (!user) return;
            // The password first: Firebase deletes a sign-in only within minutes of signing in, and the
            // data below would otherwise be gone before the sign-in was refused (fsConfirmPassword).
            try { await fsConfirmPassword('Enter your password to delete your account, your forms and your documents.'); } catch (e) { return; }
            try {
                // Everything the account holds goes: its forms list, saved answers and saved documents
                // (Firestore), the documents' PDFs (Storage), then the profile and the sign-in. Saved
                // documents and their PDFs were left behind before November 21, 2026.
                const userRef = db.collection('users').doc(user.uid);
                const deleteAll = async (name) => {
                    const docs = (await userRef.collection(name).get()).docs;
                    for (let i = 0; i < docs.length; i += 400) {
                        const batch = db.batch();
                        docs.slice(i, i + 400).forEach(doc => batch.delete(doc.ref));
                        await batch.commit();
                    }
                };
                await deleteAll('forms');
                await deleteAll('formAnswers');
                await deleteAll('documents');
                if (typeof firebase.storage === 'function') {
                    const folder = firebase.storage().ref().child('users/' + user.uid + '/documents');
                    const listed = await folder.listAll();
                    await Promise.all(listed.items.map(item => item.delete()));
                }
                await userRef.delete();
                // The sign-in last. If it took long enough that Firebase wants the password again, ask.
                try { await user.delete(); } catch (e) {
                    if (!e || e.code !== 'auth/requires-recent-login') throw e;
                    await fsConfirmPassword('One more time: enter your password to finish deleting your account.');
                    await user.delete();
                }
                window.location.href = 'index.html';
            } catch (err) {
                alert('Failed to delete account: ' + (err && err.message ? err.message : err));
            }
        });
    }
});

// --- Your documents, in the one Your forms list ---
// What you're working on and what you've finished, in one place (owner's request, November 25, 2026):
// finished and purchased documents are cards in #my-forms-list beside the forms in progress, and one
// "Delete selected" removes either kind.
const myDocumentsList = myFormsList;

function renderMyDocuments(docs) {
    fsMine.docs = docs;
    fsMine.docsIn = true;
    renderMine();
}

function groupDocumentsByFormAndTime(docs) {
    const groups = [];
    const processed = new Set();
    
    docs.forEach((doc, index) => {
        if (processed.has(index)) return;
        
        const group = [doc];
        processed.add(index);
        
        // Find related documents (same portfolio ID, or same original form ID and similar purchase time)
        const portfolioId = doc.portfolioId;
        const originalFormId = doc.originalFormId || doc.formId;
        const docTime = doc.purchaseDate?.toDate ? doc.purchaseDate.toDate() : new Date(doc.purchaseDate || 0);
        
        docs.forEach((otherDoc, otherIndex) => {
            if (processed.has(otherIndex) || otherIndex === index) return;
            
            const otherPortfolioId = otherDoc.portfolioId;
            const otherOriginalFormId = otherDoc.originalFormId || otherDoc.formId;
            const otherTime = otherDoc.purchaseDate?.toDate ? otherDoc.purchaseDate.toDate() : new Date(otherDoc.purchaseDate || 0);
            
            // Primary grouping: same portfolio ID
            // Secondary grouping: same original form and within 1 minute
            const samePortfolio = portfolioId && otherPortfolioId && portfolioId === otherPortfolioId;
            const sameFormAndTime = originalFormId && otherOriginalFormId && originalFormId === otherOriginalFormId && 
                                  Math.abs(docTime - otherTime) < 60000; // 1 minute in milliseconds
            
            if (samePortfolio || sameFormAndTime) {
                group.push(otherDoc);
                processed.add(otherIndex);
            }
        });
        
        groups.push(group);
    });
    
    return groups;
}

function renderSingleDocument(doc) {
    return renderDocumentGroup([doc]);
}

function getFormDisplayName(formId) {
    const formNameMap = { sc100: 'SC-100', sc500: 'SC-500', sc120: 'SC-120', 'custom-form': 'Custom Form' };
    return formNameMap[formId] || String(formId || '').toUpperCase();
}

function renderDocumentGroup(docs) {
    // In the order the finish screen made them (main forms first, then what goes with them), when it
    // says (js/my-documents.js, "order", since November 30, 2026); older entries keep their order.
    docs = docs.map((d, i) => ({ d, i })).sort((a, b) => ((a.d.order ?? 1e6) - (b.d.order ?? 1e6)) || (a.i - b.i)).map((x) => x.d);
    const when = (v) => v && v.toDate ? v.toDate() : new Date(v || 0);
    const latest = docs.reduce((d, doc) => (when(doc.purchaseDate) > d ? when(doc.purchaseDate) : d), new Date(0));
    const first = docs[0];
    const formId = first.originalFormId || first.formId;
    const download = (button, card) => fsDownloadDocuments(docs, button, card);
    return fsSavedCard({
        formId,
        status: first.kind === 'finished' ? 'finished' : 'purchased',
        // A finished interview (js/my-documents.js) reads as its packet: "FW-001 / Request to Waive Court Fees".
        code: first.packetCode || '',
        title: first.packetTitle || (docs.length > 1 ? getFormDisplayName(formId) : (first.name || first.title || getFormDisplayName(formId))),
        time: latest.getTime() ? (first.kind === 'finished' ? 'Finished ' : 'Purchased ') + timeAgo(latest) : (first.kind === 'finished' ? 'Just finished' : 'Purchase date unknown'),
        county: first.countyName,
        party: first.defendantName,
        files: docs.length,
        buttonText: docs.length > 1 ? 'Download all' : 'Download',
        buttonIcon: 'i-download',
        preview: docs.some((d) => d.downloadUrl) ? { text: docs.length > 1 ? 'Preview all' : 'Preview', onOpen: (button) => fsPreviewDocuments(docs, button) } : null,
        dataset: { docId: docs.map((d) => d.id).join(',') },
        onSelect: (on) => { docs.forEach((d) => { if (on) selectedDocuments.add(d.id); else selectedDocuments.delete(d.id); }); updateRemoveSelectedButton(); },
        onOpen: download
    });
}
function updateDeleteDocumentsButton() { updateRemoveSelectedButton(); }

// --- Download and Download all ---
// Download all opened each file in its own new tab, half a second apart (until November 30, 2026). A
// click lets a page open one tab, so Chrome's popup blocker stopped every file after the first: a
// finished case of 13 files gave one, its attachment never among them. Now each file is fetched and
// saved: one file under its own name, several as one .zip named after the form.
// Each file comes from this site (/api/my-documents/<id>/file, website/my-documents.js), because the
// storage bucket lets only the sites on its own list read files from a page, and www.form-star.com
// isn't on it. If the site can't give it, it's fetched from its download address. If that fails too,
// nothing half-made is saved: the card lists every file as its own link, each a click (and a tab).
// Test: tools/tests/download-all.test.js.
async function fsFetchDocument(d) {
    try {
        const user = auth.currentUser;
        if (user && d.id) {
            const res = await fetch('/api/my-documents/' + encodeURIComponent(d.id) + '/file', { headers: { Authorization: 'Bearer ' + await user.getIdToken() }, cache: 'no-store' });
            if (res.ok) return new Uint8Array(await res.arrayBuffer());
            console.warn('My Forms: the site gave ' + res.status + ' for ' + d.id + '; trying its download address');
        }
    } catch (e) { console.warn('My Forms: the site couldn’t give ' + d.id + '; trying its download address', e); }
    const res = await fetch(d.downloadUrl);
    if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + fsDocFileName(d));
    return new Uint8Array(await res.arrayBuffer());
}
// The zip and the saving: js/fs-zip.js (FormStarFiles), shared with the interviews' finish screen.
function fsCleanName(name) { return window.FormStarFiles.cleanName(name); }
function fsDocFileName(d) {
    const name = fsCleanName(d.fileName || ((d.name || d.title || 'form') + '.pdf')) || 'form.pdf';
    return /\.pdf$/i.test(name) ? name : name + '.pdf';
}
// The last resort: every file as its own link on the card.
function fsShowFileLinks(card, files) {
    if (!card) return;
    const old = card.querySelector('.fs-saved__files');
    if (old) old.remove();
    const box = document.createElement('div');
    box.className = 'fs-saved__files';
    box.setAttribute('role', 'status');
    box.addEventListener('click', (e) => e.stopPropagation());
    const p = document.createElement('p');
    p.textContent = files.length > 1
        ? 'We couldn’t put your files together just now. Open them one at a time:'
        : 'We couldn’t download it just now. Open it here:';
    box.appendChild(p);
    const list = document.createElement('ul');
    files.forEach((d) => {
        const li = document.createElement('li');
        const a = document.createElement('a');
        a.href = d.downloadUrl;
        a.target = '_blank';
        a.rel = 'noopener';
        a.textContent = fsDocFileName(d);
        li.appendChild(a);
        list.appendChild(li);
    });
    box.appendChild(list);
    const actions = card.querySelector('.fs-saved__actions');
    card.insertBefore(box, actions || null);
}
async function fsDownloadDocuments(docs, button, card) {
    const files = docs.filter((d) => d.downloadUrl);
    if (!files.length) { alert('This document isn’t ready to download yet.'); return; }
    if (button && button.disabled) return;
    const label = button ? Array.from(button.childNodes).find((n) => n.nodeType === 3) : null;
    const was = label ? label.textContent : '';
    const say = (text) => { if (label) label.textContent = text + ' '; };
    if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); }
    try {
        const got = [];
        for (let i = 0; i < files.length; i++) {
            say(files.length > 1 ? 'Getting your files: ' + (i + 1) + ' of ' + files.length + '…' : 'Getting your file…');
            got.push({ name: fsDocFileName(files[i]), bytes: await fsFetchDocument(files[i]) });
        }
        const first = files[0];
        await window.FormStarFiles.save(got, [first.packetCode, first.packetTitle || getFormDisplayName(first.originalFormId || first.formId)].filter(Boolean).join(' ') || 'My forms');
        const old = card && card.querySelector('.fs-saved__files');
        if (old) old.remove();
    } catch (err) {
        console.error('Download from My Forms failed; listing each file instead', err);
        fsShowFileLinks(card, files);
    } finally {
        say(was.trim());
        if (button) { button.disabled = false; button.removeAttribute('aria-busy'); }
    }
}

// --- Preview ---
// Every page of each file, drawn in this page (js/fs-preview.js), one file at a time; each file comes
// the way Download gets it (fsFetchDocument). Test: tools/tests/my-forms-preview.test.js.
function fsPreviewDocuments(docs, button) {
    const files = docs.filter((d) => d.downloadUrl);
    if (!files.length) { alert('This document isn’t ready to preview yet.'); return; }
    // The viewer didn't load (a dropped connection): the browser's own viewer, in a tab.
    if (!window.FormStarPreview) { window.open(files[0].downloadUrl, '_blank', 'noopener'); return; }
    const first = files[0];
    window.FormStarPreview.open({
        code: first.packetCode || '',
        title: first.packetTitle || (files.length > 1 ? getFormDisplayName(first.originalFormId || first.formId) : (first.name || first.title || getFormDisplayName(first.originalFormId || first.formId))),
        // Its group and shown name, saved with it since December 1, 2026 (js/my-documents.js); older ones
        // are placed by their names (js/fs-preview.js arrange). The same list as the finish screen's.
        files: files.map((d) => ({ name: fsDocFileName(d), label: d.label, group: d.group, goesWith: d.goesWith, note: d.note, order: typeof d.order === 'number' ? d.order : undefined,
            url: d.downloadUrl, load: () => fsFetchDocument(d) })),
        view: files.length > 1 ? 'list' : 'file',
        from: button
    });
}

let documentsUnsubscribe = null;
function listenToMyDocuments(userId) {
    if (documentsUnsubscribe) documentsUnsubscribe();
    documentsUnsubscribe = db.collection('users').doc(userId).collection('documents')
        .onSnapshot((querySnapshot) => {
            const docs = [];
            querySnapshot.forEach((doc) => {
                docs.push({
                    id: doc.id,
                    ...doc.data()
                });
            });
            renderMyDocuments(docs);
        }, (error) => {
            console.error('Error listening to user documents:', error);
        });
}

/* ---------- smooth scroll helper ---------- */
function scrollToSection(sectionEl, offset = 50) {
    const y = sectionEl.getBoundingClientRect().top + window.pageYOffset - offset;
    window.scrollTo({ top: y, behavior: 'smooth' });
}

document.addEventListener('DOMContentLoaded', function () {
    /* NEW FORM → Available Forms card */
    const newFormBtn      = document.getElementById('new-form-btn');
    const availableCard   = document.querySelector('.main-forms-wrapper .forms-card:nth-of-type(3)'); // the "Available Forms" card
    if (newFormBtn && availableCard) {
        newFormBtn.addEventListener('click', () => scrollToSection(availableCard));
    }

    /* MY FORMS → My Form Portfolio card */
    const myFormsBtn      = document.getElementById('my-forms-btn');
    const portfolioCard   = document.getElementById('portfolio-section');
    if (myFormsBtn && portfolioCard) {
        myFormsBtn.addEventListener('click', () => scrollToSection(portfolioCard));
    }

    /* MY DOCUMENTS → My Documents card */
    const documentsBtn    = document.getElementById('documents-btn');
    const documentsCard   = document.getElementById('documents-section');
    if (documentsBtn && documentsCard) {
        documentsBtn.addEventListener('click', () => scrollToSection(documentsCard));
    }
});

document.addEventListener('DOMContentLoaded', function() {
  // ... existing code ...
  // Enforce numeric-only input for ZIP code in settings
  var settingsZipInput = document.getElementById('settings-zip');
  if (settingsZipInput) {
    settingsZipInput.addEventListener('input', function() {
      let val = settingsZipInput.value.replace(/\D/g, '');
      if (val.length > 5) val = val.slice(0, 5);
      settingsZipInput.value = val;
    });
  }
});

// --- CART SIDE MENU LOGIC ---
function openCartSideMenu() {
    const cartOverlay = document.getElementById('cart-overlay');
    const cartSideMenu = document.getElementById('cart-side-menu');
    cartOverlay.classList.add('active');
    cartSideMenu.classList.add('active');
    cartOverlay.style.opacity = '1';
    cartOverlay.style.visibility = 'visible';
    document.body.style.overflow = 'hidden';
}
function closeCartSideMenu() {
    const cartOverlay = document.getElementById('cart-overlay');
    const cartSideMenu = document.getElementById('cart-side-menu');
    cartOverlay.classList.remove('active');
    cartSideMenu.classList.remove('active');
    cartOverlay.style.opacity = '0';
    cartOverlay.style.visibility = 'hidden';
    document.body.style.overflow = '';
}
// Cart icon click handler
document.addEventListener('DOMContentLoaded', function() {
    if (window.__FORMS_INLINE_SIDECART__ === true) return;
    const cartIconLink = document.getElementById('cart-icon-link');
    const cartOverlay = document.getElementById('cart-overlay');
    const cartSideMenu = document.getElementById('cart-side-menu');
    const cartCloseBtn = document.getElementById('cart-close-btn');
    const cartContent = document.getElementById('cart-content');
    const cartMessage = document.getElementById('cart-message');
    const cartDescription = document.getElementById('cart-description');
    const cartSignupBtn = document.getElementById('cart-signup-btn');
    const cartItemsList = document.getElementById('cart-items-list');
    const cartCheckoutBtn = document.getElementById('cart-checkout-btn');
    if (cartIconLink) {
        cartIconLink.addEventListener('click', async function(e) {
            e.preventDefault();

            if (auth.currentUser) {
                cartMessage.style.display = 'none';
                cartDescription.style.display = 'none';
                cartSignupBtn.style.display = 'none';
                cartItemsList.style.display = 'block';
                cartCheckoutBtn.style.display = 'none';
                cartItemsList.innerHTML = '';
                // --- Use formwiz_cart cookie for cart data (like cart.html) ---
                function getCookie(name) {
                    const eq = name + '=';
                    const parts = document.cookie.split(';');
                    for (let c of parts) {
                        while (c.charAt(0) === ' ') c = c.slice(1);
                        if (c.indexOf(eq) === 0) return c.slice(eq.length);
                    }
                    return null;
                }
                let cart = [];
                try {
                    // Try cookie first, then localStorage as fallback
                    let cartData = getCookie('formwiz_cart');
                    if (!cartData) {
                        cartData = localStorage.getItem('formwiz_cart');
                    }
                    if (cartData) {
                        // Decode URL-encoded data if needed
                        const decodedData = cartData.startsWith('%') ? decodeURIComponent(cartData) : cartData;
                        cart = JSON.parse(decodedData);
                    }
                } catch (e) { 
                    console.error('Error parsing cart data:', e);
                    cart = []; 
                }
                if (!Array.isArray(cart) || cart.length === 0) {
                    cartItemsList.innerHTML = '<div style="color:#7f8c8d;font-size:1.1em;margin-top:18px;">Your cart is empty.</div>';
                    cartCheckoutBtn.style.display = 'none';
                    return;
                }
                let total = 0;
                // Fetch prices for all items (simulate fetchStripePrice)
                async function fetchStripePrice(priceId) {
                    try {
                        const res = await fetch(`/stripe-price/${priceId}`, { mode: 'cors' });
                        if (!res.ok) return null;
                        const data = await res.json();
                        return data;
                    } catch {
                        return null;
                    }
                }
                // Render cart items with price fetch
                cartItemsList.innerHTML = '<div style="color:#7f8c8d;font-size:1.1em;margin-top:18px;">Loading cart...</div>';
                let html = '';
                let totalAmount = 0;
                let itemCount = 0;
                for (const item of cart) {
                    const priceInfo = await fetchStripePrice(item.priceId);
                    let display = '...';
                    let priceVal = 0;
                    if (priceInfo && priceInfo.unit_amount != null) {
                        display = `$${(priceInfo.unit_amount / 100).toFixed(2)}`;
                        priceVal = priceInfo.unit_amount / 100;
                        totalAmount += priceVal;
                    }
                    // Capitalize defendant's name if present
                    let defendantDisplay = '';
                    if (item.defendantName) {
                        const capName = String(item.defendantName)
                          .split(/\s+/)
                          .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
                          .join(' ');
                        defendantDisplay = `<div style='font-weight:bold;color:#e74c3c;'>Defendant: ${capName}</div>`;
                    }
                    html += `
                        <div class="cart-item">
                            <div class="cart-item-info">
                                <div class="cart-item-title">${item.title || 'Form'}</div>
                                ${defendantDisplay}
                                ${item.countyName ? `<div class='cart-item-county' style='font-size:0.98em;color:#153a5b;margin-bottom:2px;'>${item.countyName}${item.countyName.toLowerCase().includes('county') ? '' : ' County'}</div>` : ''}
                                <div class="cart-item-price">${display}</div>
                            </div>
                            <button class="remove-item" title="Remove" onclick="(function(){const cart=JSON.parse(decodeURIComponent(document.cookie.split('; ').find(row=>row.startsWith('formwiz_cart='))?.split('=')[1]||'[]'));cart.splice(${itemCount},1);document.cookie='formwiz_cart='+encodeURIComponent(JSON.stringify(cart))+';path=/;max-age=2592000';window.location.reload();})()">
                                <svg xmlns='http://www.w3.org/2000/svg' width='18' height='18' viewBox='0 0 20 20' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><polyline points='3 6 5 6 21 6'></polyline><path d='M19 6l-2 14H7L5 6'></path><path d='M10 11v6'></path><path d='M14 11v6'></path><path d='M5 6V4a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v2'></path></svg>
                            </button>
                        </div>
                    `;
                    itemCount++;
                }
                // Total and checkout
                html += `<div class="cart-summary">
                    <div class="summary-label">Total:</div>
                    <div class="total-amount">$${totalAmount.toFixed(2)}</div>
                </div>`;
                cartItemsList.innerHTML = html;
                cartCheckoutBtn.style.display = 'block';
            } else {
                cartMessage.style.display = 'block';
                cartDescription.style.display = 'block';
                cartSignupBtn.style.display = 'inline-block';
                cartItemsList.style.display = 'none';
                cartCheckoutBtn.style.display = 'none';
            }
        });
    }
    if (cartCloseBtn) {
        cartCloseBtn.addEventListener('click', closeCartSideMenu);
    }
    if (cartOverlay) {
        cartOverlay.addEventListener('click', function(e) {
            if (e.target === cartOverlay) closeCartSideMenu();
        });
    }
    document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape') closeCartSideMenu();
    });
    if (cartCheckoutBtn) {
        cartCheckoutBtn.addEventListener('click', function() {
            window.location.href = 'cart.html';
        });
    }
});

// County Selection Modal
let pendingCountyData = null;
let currentCounty = null;

function showCountyModal(formId, formUrl, formName) {
    const modal = document.getElementById('county-modal');
    const closeBtn = document.getElementById('county-modal-close');
    const submitBtn = document.getElementById('county-modal-submit');
    const cancelBtn = document.getElementById('county-modal-cancel');
    const zipInput = document.getElementById('county-zip-input');
    const errorDiv = document.getElementById('county-modal-error');
    const title = document.getElementById('county-modal-title');
    const message = document.getElementById('county-modal-message');
    const buttons = document.getElementById('county-modal-buttons');
    
    // Reset modal to initial state
    title.textContent = 'Which county are you filing in?';
    message.textContent = 'Enter your zip code below to determine your county.';
    zipInput.style.display = 'block';
    zipInput.value = '';
    errorDiv.style.display = 'none';
    errorDiv.textContent = '';
    submitBtn.textContent = 'Submit';
    submitBtn.style.display = 'block';
    cancelBtn.style.display = 'block';
    modal.style.display = 'block';
    
    pendingCountyData = { formId, formUrl, formName };
    currentCounty = null;
    
    function closeModal() {
        modal.style.display = 'none';
        pendingCountyData = null;
        currentCounty = null;
    }
    
    closeBtn.onclick = closeModal;
    cancelBtn.onclick = closeModal;
    
    window.onclick = function(event) {
        if (event.target == modal) closeModal();
    };
    
    // Handle zip code input - only allow numbers
    zipInput.addEventListener('input', function() {
        let val = zipInput.value.replace(/\D/g, '');
        if (val.length > 5) val = val.slice(0, 5);
        zipInput.value = val;
    });
    
    submitBtn.onclick = async function() {
        if (!currentCounty) {
            // First step: validate zip code and find county
            const zipValue = zipInput.value.trim();
            if (!zipValue || zipValue.length !== 5) {
                errorDiv.textContent = 'Please enter a valid 5-digit zip code.';
                errorDiv.style.display = 'block';
                return;
            }
            
            // Find county for this zip. Prefer ../CountyLookup/zipData.js (population-majority
            // county for split ZIPs, PO-box ZIPs included); fall back to county-zips.json.
            let foundCounty = null;
            if (typeof getCountyFromZip === 'function') {
                foundCounty = getCountyFromZip(zipValue);
            }
            if (!foundCounty) {
                const countyZipMap = await loadCountyZipMap();
                for (const [county, zips] of Object.entries(countyZipMap)) {
                    if (zips.includes(zipValue)) {
                        // county-zips.json keys have no spaces ("SanDiego"); admin config does.
                        foundCounty = county.replace(/([a-z])([A-Z])/g, '$1 $2');
                        break;
                    }
                }
            }
            
            if (!foundCounty) {
                errorDiv.textContent = 'No county found for this zip code.';
                errorDiv.style.display = 'block';
                return;
            }
            
            // Check if form supports this county
            let formObj = null;
            if (!availableFormsData.length) {
                availableFormsData = await loadAvailableForms();
            }
            formObj = availableFormsData.find(f => f.id === formId);
            if (formObj && (!Array.isArray(formObj.counties) || !formObj.counties.includes(foundCounty))) {
                errorDiv.textContent = `This form is not offered in ${foundCounty} County. Please try a different zip code.`;
                errorDiv.style.display = 'block';
                return;
            }
            
            // Show confirmation step
            currentCounty = foundCounty;
            // Store the zip code for later use
            if (pendingCountyData) {
                pendingCountyData.zipCode = zipValue;
            }
            title.textContent = 'Confirm County';
            message.textContent = `Great, you're filing in ${foundCounty} County right?`;
            zipInput.style.display = 'none';
            errorDiv.style.display = 'none';
            submitBtn.textContent = 'Yes';
            cancelBtn.textContent = 'No';
            
        } else {
            // Second step: user confirmed county, proceed with form addition
            modal.style.display = 'none';
            
            if (pendingCountyData) {
                // Check for duplicates
                const userId = auth.currentUser.uid;
                try {
                    const formsSnapshot = await db.collection('users').doc(userId).collection('forms').get();
                    let duplicateFound = false;
                    
                    formsSnapshot.forEach(doc => {
                        const formData = doc.data();
                        if ((formData.originalFormId === formId || doc.id === formId) && formData.countyName === currentCounty) {
                            duplicateFound = true;
                        }
                    });
                    
                    if (duplicateFound) {
                        showDuplicateFormModal(pendingCountyData.formName, currentCounty, pendingCountyData.formId, pendingCountyData.formUrl, currentCounty);
                    } else {
                        // Check if form requires defendant
                        let formObj = null;
                        if (!availableFormsData.length) {
                            availableFormsData = await loadAvailableForms();
                        }
                        formObj = availableFormsData.find(f => f.id === pendingCountyData.formId);
                        
                        if (formObj && formObj.defendant && formObj.defendant.toUpperCase() === 'YES') {
                            showDefendantModal(formObj, pendingCountyData.formId, pendingCountyData.formUrl, pendingCountyData.formName, currentCounty);
                        } else {
                            await addFormToPortfolioInternal(pendingCountyData.formId, pendingCountyData.formUrl, pendingCountyData.formName, currentCounty, false, null, pendingCountyData.zipCode);
                        }
                    }
                } catch (error) {
                    console.error('Error checking for duplicate form:', error);
                }
                
                pendingCountyData = null;
                currentCounty = null;
            }
        }
    };
    
    // Handle "No" button - go back to zip code input
    cancelBtn.onclick = function() {
        if (currentCounty) {
            // Go back to zip code input
            title.textContent = 'Which county are you filing in?';
            message.textContent = 'Enter your zip code below to determine your county.';
            zipInput.style.display = 'block';
            zipInput.value = '';
            errorDiv.style.display = 'none';
            errorDiv.textContent = '';
            submitBtn.textContent = 'Submit';
            cancelBtn.textContent = 'Cancel';
            currentCounty = null;
        } else {
            closeModal();
        }
    };
}

// Defendant Name Modal
let pendingDefendantData = null;

function showDefendantModal(formObj, formId, formUrl, formName, countyName, isDuplicate = false) {
    // The other party's name is never asked here (November 21, 2026): it was saved to the account and put
    // in the interview's address, where browser history keeps it, a risk for anyone hiding from an abuser.
    // The interview asks for it on its own page, and nothing keeps it.
    return addFormToPortfolioInternal(formId, formUrl, formName, countyName, isDuplicate);
    const modal = document.getElementById('defendant-modal');
    const closeBtn = document.getElementById('defendant-modal-close');
    const submitBtn = document.getElementById('defendant-modal-submit');
    const cancelBtn = document.getElementById('defendant-modal-cancel');
    const input = document.getElementById('defendant-name-input');
    const errorDiv = document.getElementById('defendant-modal-error');
    input.value = '';
    errorDiv.style.display = 'none';
    errorDiv.textContent = '';
    modal.style.display = 'block';
    // Get zipCode from pendingCountyData or pendingFormData
    const zipCode = (pendingCountyData && pendingCountyData.zipCode) || (pendingFormData && pendingFormData.zipCode) || null;
    pendingDefendantData = { formObj, formId, formUrl, formName, countyName, isDuplicate, zipCode: zipCode };
    function closeModal() {
        modal.style.display = 'none';
        pendingDefendantData = null;
    }
    closeBtn.onclick = closeModal;
    cancelBtn.onclick = closeModal;
    window.onclick = function(event) {
        if (event.target == modal) closeModal();
    };
    submitBtn.onclick = async function() {
        const defendantName = input.value.trim();
        if (!defendantName) {
            errorDiv.textContent = 'Please enter the defendant\'s name.';
            errorDiv.style.display = 'block';
            return;
        }
        modal.style.display = 'none';
        if (pendingDefendantData) {
            await addFormToPortfolioInternal(
                pendingDefendantData.formId,
                pendingDefendantData.formUrl,
                pendingDefendantData.formName,
                pendingDefendantData.countyName,
                pendingDefendantData.isDuplicate,
                defendantName,
                pendingDefendantData.zipCode
            );
            pendingDefendantData = null;
        }
    };
}