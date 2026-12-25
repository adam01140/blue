#!/usr/bin/env node
/**
 * The rules every guide keeps (public/data/guides/<card id>.json): a card's intro page, shown when Start is
 * pressed (owner's request, December 1, 2026: "a page which explains what the process is and how it works
 * ... so they don't start something without knowing what's going on"), and the filing checklist of each
 * interview behind it, shown at the end and printed as "Your Filing Checklist.pdf" ("all interviews have a
 * 'Your filing checklist' at the end"). scripts/build-catalog.js builds the pages and data/checklists.json
 * from them.
 *
 *   - Every live card on the site has a guide, and every live interview a checklist.
 *   - The shape: intro (title, lead, 2-4 "for you", 0-3 "not for you" naming a card that exists or none,
 *     4-7 steps, 3-6 things to have ready, time, cost, 1-4 sources), checklists of 6-12 steps.
 *   - A step only for some packets ("if": { "anyForms": [...] }) names forms that packet has (packets.json).
 *   - Plain words (owner's rule: "accessible to everybody ... not regurgitate legal jargon"): no sentence over
 *     32 words, an average under 20, none of the words on the list below, and a legal term explained.
 *   - Sources are official: the courts', the state's or the federal agency's own sites.
 *   - Where the forms go ("destination") and who to ask for help ("referral"), kinds from data/destinations.json:
 *     every live interview has both; the destination's own steps are in its checklist and nothing there
 *     contradicts it (a court one never says "Nothing is filed with a court", and no step sends the papers
 *     elsewhere); the referral fits the destination; each finish line fits on one line on a desktop
 *     (scripts/destination-rules.js).
 *
 *   - No step sends the filer to the clerk or a website for a form in their packet or made by a FormStar interview.
 *   - No change to a checklist takes out a line a saved scenario expects (tools/scenarios/<folder>/, expect.checklist.has)
 *     that the committed guide had.
 *
 *   node scripts/check-guides.js                 the published guides
 *   node scripts/check-guides.js --dir <folder>  guides somewhere else (before they're copied in)
 */
'use strict';
const fs = require('fs');
const { stepCountProblem } = require('./checklist-step-rule');
// "How it works" step titles: each character's width in px in their font (Inter 700, 17px), measured in Chrome
// on December 1, 2026, and each step's column width on a desktop (64rem page: 3, 4 or 5 steps across).
const HOW_CHAR = {"0":11.44,"1":7.25,"2":10.6,"3":10.9,"4":11.43,"5":10.5,"6":10.98,"7":10.09,"8":11.01,"9":10.98," ":3.71,"!":5.75,"\"":9.5,"#":10.91,"$":11.01,"%":17.21,"&":11.35,"'":5.73,"(":6.28,")":6.28,"*":9.53,"+":11.43,",":5.67,"-":7.81,".":5.67,"/":6.53,":":5.67,";":5.8,"<":11.43,"=":11.43,">":11.43,"?":9.51,"@":17.27,"A":12.96,"B":11.1,"C":12.44,"D":12.11,"E":10.18,"F":9.8,"G":12.61,"H":12.54,"I":4.64,"J":9.81,"K":12.22,"L":9.44,"M":15.77,"N":12.82,"O":12.95,"P":10.88,"Q":13.08,"R":11.04,"S":11.01,"T":11.26,"U":12.23,"V":12.96,"W":17.99,"X":12.58,"Y":12.44,"Z":11.24,"[":6.28,"\\":5.74,"]":6.28,"^":8.16,"_":7.99,"`":6.19,"a":9.76,"b":10.61,"c":9.89,"d":10.61,"e":10,"f":6.01,"g":10.63,"h":10.53,"i":4.54,"j":4.54,"k":9.8,"l":4.54,"m":15.47,"n":10.52,"o":10.3,"p":10.61,"q":10.61,"r":6.95,"s":9.47,"t":5.99,"u":10.53,"v":10.16,"w":14.39,"x":9.81,"y":10.2,"z":9.63,"{":7.95,"|":6.29,"}":7.95,"~":11.43,"’":5.28,"‘":5.28,"“":9.35,"”":9.19,"–":8.33,"—":16.83,"é":10,"ñ":10.52};
const HOW_COLUMN = { 3: 306.67, 4: 225, 5: 175.59 };
const titleWidth = (t) => Array.from(t).reduce((n, ch) => n + (HOW_CHAR[ch] || HOW_CHAR.W), 0);
const path = require('path');
const PUBLIC = path.join(__dirname, '..', 'public');
const dirArg = process.argv.indexOf('--dir');
const DIR = dirArg > 0 ? process.argv[dirArg + 1] : path.join(PUBLIC, 'data', 'guides');
const catalog = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data', 'catalog.json'), 'utf8'));
const rules = require('./destination-rules');
const destinations = rules.load(PUBLIC);
const packets = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data', 'packets.json'), 'utf8'));

const all = [];
catalog.categories.forEach((c) => c.forms.forEach((f) => all.push(f)));
const folderOf = (f) => ((f.url || '').match(/\/Forms\/([^/]+)\//) || [])[1] || '';
const live = all.filter((f) => f.status === 'live' && f.url);
const cards = live.filter((f) => !f.shownIn);
const membersOf = (card) => (card.chooser ? live.filter((m) => m.shownIn === card.id) : [card]);
const ids = new Set(all.map((f) => f.id));

// Words that say nothing to most people, or say it the hard way.
const JARGON = /\b(pursuant|herein|hereinafter|aforementioned|thereof|therein|heretofore|shall|forthwith|notwithstanding|in lieu of|inter alia|said (party|form)|wherein|whereas)\b/i;
// The courts' (a county superior court's own site, such as occourts.org, too), the state's and the federal agencies'.
const OFFICIAL = /^https:\/\/([a-z0-9-]+\.)*(courts\.ca\.gov|ca\.gov|[a-z-]*courts?\.org|uscis\.gov|irs\.gov|ssa\.gov|usa\.gov|state\.gov|dhs\.gov|justice\.gov|uscourts\.gov)(\/|$)/i;

let failed = 0;
const problems = [];
const bad = (card, what) => { failed++; problems.push(card + ': ' + what); };
const sentences = (t) => String(t).replace(/\b(e\.g|i\.e|etc|St|No|Ave|Dr|Mr|Mrs|Ms|U\.S|a\.m|p\.m)\./g, '$1').split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/).filter((x) => x.trim());
const words = (t) => String(t).trim().split(/\s+/).filter(Boolean).length;

function plain(card, where, text) {
  if (typeof text !== 'string' || !text.trim()) return bad(card, where + ' is empty');
  if (JARGON.test(text)) bad(card, where + ' uses "' + text.match(JARGON)[0] + '"');
  sentences(text).forEach((s) => { if (words(s) > 32) bad(card, where + ' has a sentence of ' + words(s) + ' words: "' + s.slice(0, 70) + '…"'); });
}

const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => f.endsWith('.json')) : [];
const guides = {};
files.forEach((f) => {
  try { guides[f.replace(/\.json$/, '')] = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')); } catch (e) { bad(f, 'is not JSON: ' + e.message); }
});
cards.forEach((c) => { if (!guides[c.id]) bad(c.id, 'live card with no guide'); });

// A name on an interview's page: a question, an answer's box, a box of a question, or a box the page works out
// (its published gui.json says it, in quotes).
const pageText = {};
function pageHas(folder, name) {
  if (!(folder in pageText)) {
    try { pageText[folder] = fs.readFileSync(path.join(PUBLIC, 'Forms', folder, 'gui.json'), 'utf8'); } catch (e) { pageText[folder] = ''; }
  }
  return pageText[folder].indexOf('"' + name + '"') !== -1;
}
// A dropdown question's answers on the interview's page, by its name (null: not a question with a list of answers,
// so its answers aren't checked).
const pageQuestions = {};
function pageOptions(folder, name) {
  if (!(folder in pageQuestions)) {
    pageQuestions[folder] = {};
    try {
      const g = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'Forms', folder, 'gui.json'), 'utf8'));
      (g.sections || []).forEach((sec) => (sec.questions || []).forEach((q) => {
        if (q.nameId && Array.isArray(q.options) && q.options.length) pageQuestions[folder][q.nameId] = q.options.map((o) => (typeof o === 'string' ? o : (o && (o.text || o.label)) || ''));
      }));
    } catch (e) { /* no page */ }
  }
  return pageQuestions[folder][name] || null;
}

// Whether the interview can draw a page for more space (an overflow link in its published gui.json: a long answer, or
// a caption's other parties). That page downloads as an MC-025 sheet and js/my-documents.js packetHas counts it as
// MC-025, so a step may wait on it ("if": { "anyForms": ["MC-025"] }) though MC-025 isn't one of the blank forms
// packets.json lists. SC-136's step for its extra-parties page was refused until December 15, 2026
// (website/tests/check-guides-overflow.test.js).
const morePages = {};
function makesMoreSpacePages(folder) {
  if (!(folder in morePages)) {
    try { morePages[folder] = (JSON.parse(fs.readFileSync(path.join(PUBLIC, 'Forms', folder, 'gui.json'), 'utf8')).overflowLinks || []).length > 0; }
    catch (e) { morePages[folder] = false; }
  }
  return morePages[folder];
}

let allWords = 0, allSentences = 0;
Object.entries(guides).forEach(([id, g]) => {
  const card = cards.find((c) => c.id === id);
  if (!card) return bad(id, 'no live card has this id');
  if (g.card !== id) bad(id, 'its "card" says ' + g.card);
  const i = g.intro || {};
  const count = (k, lo, hi) => { const n = (i[k] || []).length; if (n < lo || n > hi) bad(id, 'intro.' + k + ' has ' + n + ' (wants ' + lo + '-' + hi + ')'); };
  // Every card's intro page is the one standard template (owner, December 1, 2026: "update all the form info
  // pages", after approving it on the living trust's); formats 1 to 3 still build, but no card may use them.
  if (i.format !== 4) bad(id, 'the intro isn\'t the standard template ("format": 4; copy the shape of living-trust.json)');
  if (i.format === 4) {
    // The standard intro page (owner, December 1, 2026: "build this with scalability in mind", "a lot of content"):
    // fixed slots, each held to its length, so every page reads the same and none grows long.
    ['title', 'lead'].forEach((k) => plain(id, 'intro.' + k, i[k]));
    if (words(i.lead || '') > 35) bad(id, 'the lead is ' + words(i.lead) + ' words (35 at most)');
    const blockWords = (list) => (list || []).reduce((n, b) => n + JSON.stringify(b).replace(/"(type|icon|tone|items|steps|columns|assets|outcomes|rows|head|title|text|label|note|foot|now|later|who|value|name|means|term|also|small)":/g, ' ').replace(/i-[a-z-]+/g, ' ').split(/\s+/).filter((w) => /[a-z]/i.test(w)).length, 0);
    if (!(i.what || []).length) bad(id, 'no "what" (what it is)');
    if (blockWords(i.what) > 90) bad(id, '"what" is ' + blockWords(i.what) + ' words (90 at most)');
    if (!i.fit || !(i.fit.yes || []).length) bad(id, 'no "fit" (is it right for you)');
    else {
      if (i.fit.yes.length > 4 || (i.fit.no || []).length > 4) bad(id, '"fit" has more than 4 a side');
      i.fit.yes.forEach((t, k) => { plain(id, 'fit.yes[' + k + ']', t); if (words(t) > 20) bad(id, 'fit.yes[' + k + '] is ' + words(t) + ' words (20 at most)'); });
      (i.fit.no || []).forEach((n, k) => { plain(id, 'fit.no[' + k + ']', n.text); if (words(n.text) > 25) bad(id, 'fit.no[' + k + '] is ' + words(n.text) + ' words (25 at most)'); if (n.card != null && !ids.has(n.card)) bad(id, 'fit.no[' + k + '] names a card that isn\'t there: ' + n.card); });
    }
    const how = i.how || [];
    if (how.length < 3 || how.length > 5) bad(id, '"how" has ' + how.length + ' steps (3 to 5)');
    // Each title on one line on a desktop (owner, December 1, 2026), where the steps sit side by side: its width in
    // the title's own font (Inter, 17px, bold; HOW_CHAR below) must leave 2% of its column free (the site serves
    // Inter itself, so every browser draws it the same, give or take hinting). tools/tests/intro-pages.test.js
    // measures the real width in Chrome too.
    const col = HOW_COLUMN[Math.min(Math.max(how.length, 3), 5)];
    how.forEach((st, k) => { const w = titleWidth(st.title || ''); if (w > col * 0.98) bad(id, 'how[' + k + '] title "' + st.title + '" is ' + Math.round(w) + 'px wide; with ' + how.length + ' steps a title gets ' + Math.round(col * 0.98) + 'px (98% of its ' + Math.round(col) + 'px column), so shorten it');
      plain(id, 'how[' + k + ']', st.title); plain(id, 'how[' + k + ']', st.text); if (words(st.text) > 22) bad(id, 'how[' + k + '] is ' + words(st.text) + ' words (22 at most)'); if (/\bFormStar\b/.test(st.title)) bad(id, 'how[' + k + '] is about FormStar, not the process'); });
    (i.papers || []).forEach((x, k) => { plain(id, 'papers[' + k + ']', x.text); if (words(x.text) > 30) bad(id, 'papers[' + k + '] is ' + words(x.text) + ' words (30 at most)'); });
    const after = i.after || [];
    if (after.length > 8) bad(id, '"after" has ' + after.length + ' steps (8 at most)');
    after.forEach((st, k) => { plain(id, 'after[' + k + ']', st.text); if (words(st.text) > 30) bad(id, 'after[' + k + '] is ' + words(st.text) + ' words (30 at most)'); });
    if ((i.faq || []).length > 8) bad(id, '"faq" has ' + i.faq.length + ' questions (8 at most)');
    (i.faq || []).forEach((f, k) => plain(id, 'faq[' + k + '].q', f.q));
    const r = i.ready || {};
    ['title', 'time', 'cost', 'who'].forEach((k) => plain(id, 'ready.' + k, r[k]));
    if ((r.have || []).length > 5) bad(id, 'ready.have has ' + r.have.length + ' (5 at most)');
    count('sources', 1, 4);
    (i.sources || []).forEach((x, k) => { if (!OFFICIAL.test(x.url || '')) bad(id, 'sources[' + k + '] isn\'t an official site: ' + x.url); });
    [i.lead].concat((how).map((x) => x.text), after.map((x) => x.text)).forEach((t) => { sentences(t || '').forEach((x) => { allWords += words(x); allSentences++; }); });
  } else if (i.format === 3) {
    // The questions an ordinary person has, each answered in its own card (owner, December 1, 2026).
    ['title', 'lead'].forEach((k) => plain(id, 'intro.' + k, i[k]));
    const secs = i.sections || [];
    if (secs.length < 5) bad(id, 'intro.sections has ' + secs.length + ' (wants 5 or more questions)');
    const TYPES = ['p', 'container', 'cards', 'flow', 'example', 'compare', 'two', 'list', 'terms', 'papers', 'steps'];
    const texts = (b) => {
      const out = [];
      const add = (t) => { if (typeof t === 'string' && t.trim() && !/^(yes|no)(\|.*)?$/.test(t)) out.push(t.replace(/^(yes|no)\|/, '')); };
      ['text', 'title', 'now', 'later', 'foot', 'note', 'who'].forEach((k) => add(b[k]));
      (b.items || []).forEach((x) => { if (typeof x === 'string') add(x); else ['label', 'title', 'text', 'name', 'means', 'term'].forEach((k) => add(x[k])); });
      (b.columns || []).forEach((c) => { add(c.title); (c.items || []).forEach(add); (c.steps || []).forEach((st) => { add(st.label); add(st.note); }); });
      (b.assets || []).forEach((a) => add(a.label));
      (b.outcomes || []).forEach((o) => { add(o.title); add(o.text); });
      (b.rows || []).forEach((r) => r.forEach(add));
      return out;
    };
    secs.forEach((sec, k) => {
      if (!sec.id || !/^[a-z0-9-]+$/.test(sec.id)) bad(id, 'sections[' + k + '] needs an id');
      plain(id, 'sections[' + k + '].q', sec.q);
      (sec.blocks || []).forEach((b, j) => {
        if (!TYPES.includes(b.type)) bad(id, sec.id + ' block ' + j + ' has type ' + b.type);
        texts(b).forEach((t) => { plain(id, sec.id + ' block ' + j, t); sentences(t).forEach((x) => { allWords += words(x); allSentences++; }); });
      });
    });
    const r = i.ready || {};
    ['title', 'time', 'cost', 'fit'].forEach((k) => plain(id, 'ready.' + k, r[k]));
    count('sources', 1, 4);
    (i.sources || []).forEach((x, k) => { if (!OFFICIAL.test(x.url || '')) bad(id, 'sources[' + k + '] isn\'t an official site: ' + x.url); if (!x.name) bad(id, 'sources[' + k + '] has no name'); });
  } else {
  ['title', 'lead', 'time', 'cost'].forEach((k) => plain(id, 'intro.' + k, i[k]));
  count('forYou', 2, 4); count('notForYou', 0, 3); count('steps', 4, 7); count('have', 3, 6); count('sources', 1, 4);
  (i.forYou || []).forEach((t, k) => plain(id, 'forYou[' + k + ']', t));
  (i.notForYou || []).forEach((n, k) => { plain(id, 'notForYou[' + k + ']', n.text); if (n.card != null && !ids.has(n.card)) bad(id, 'notForYou[' + k + '] names a card that isn\'t there: ' + n.card); });
  (i.steps || []).forEach((s, k) => { plain(id, 'steps[' + k + '].title', s.title); plain(id, 'steps[' + k + '].text', s.text); });
  // Answering FormStar's questions comes first, or second after a first look ("Check your deadline").
  if (!(i.steps || []).slice(0, 2).some((s) => /FormStar|question/i.test(s.title + ' ' + s.text))) bad(id, 'answering FormStar\'s questions isn\'t step 1 or 2');
  (i.have || []).forEach((t, k) => plain(id, 'have[' + k + ']', t));
  (i.sources || []).forEach((s, k) => { if (!OFFICIAL.test(s.url || '')) bad(id, 'sources[' + k + '] isn\'t an official site: ' + s.url); if (!s.name) bad(id, 'sources[' + k + '] has no name'); });
  [i.lead].concat(i.forYou || [], (i.steps || []).map((s) => s.text)).forEach((t) => { sentences(t || '').forEach((s) => { allWords += words(s); allSentences++; }); });
  }
  // Checklists: one for each interview behind the card.
  const want = membersOf(card).map(folderOf).filter(Boolean);
  const got = Object.keys(g.checklists || {});
  want.forEach((f) => { if (!got.includes(f)) bad(id, 'no checklist for ' + f); });
  got.forEach((f) => {
    if (!want.includes(f)) bad(id, 'a checklist for ' + f + ', which isn\'t behind this card');
    const steps = g.checklists[f] || [];
    // 6-12 steps a person gets, or up to 30 that follow the answers (scripts/checklist-step-rule.js).
    const stepProblem = stepCountProblem(steps);
    if (stepProblem) bad(id, f + ' has ' + stepProblem);
    const codes = new Set(((packets[f] || {}).forms || []).flatMap((x) => String(x.code).split('/')).concat(((packets[f] || {}).forms || []).map((x) => x.code)));
    if (codes.size && makesMoreSpacePages(f)) codes.add('MC-025');
    steps.forEach((s, k) => {
      plain(id, f + '[' + k + ']', s.text);
      sentences(s.text || '').forEach((x) => { allWords += words(x); allSentences++; });
      if (s.if) {
        const any = (s.if.anyForms || []);
        const ticked = (s.if.ticked || []);
        const answered = Object.keys(s.if.answer || {}).concat(Object.keys(s.if.answerNot || {}), Object.keys(s.if.answerAny || {}));
        if (!any.length && !ticked.length && !answered.length) bad(id, f + '[' + k + '] has an "if" with no forms');
        Object.keys(s.if).filter((key) => !['anyForms', 'ticked', 'answer', 'answerNot', 'answerAny'].includes(key)).forEach((key) => bad(id, f + '[' + k + '] "if" has ' + key + ', which js/my-documents.js doesn\'t read'));
        // "answer" / "answerNot" (December 10, 2026): a question of the interview's own page and its answers
        // (js/my-documents.js answersHold); an answer ending in "*" is the start of one.
        ['answer', 'answerNot', 'answerAny'].forEach((kind) => Object.keys(s.if[kind] || {}).forEach((n) => {
          if (!pageHas(f, n)) { bad(id, f + '[' + k + '] "if" ' + kind + ' names ' + n + ', which its interview\'s page doesn\'t have'); return; }
          const opts = pageOptions(f, n);
          [].concat(s.if[kind][n]).forEach((w) => {
            w = String(w);
            const ok = !opts || (w.slice(-1) === '*' ? opts.some((o) => o.indexOf(w.slice(0, -1)) === 0) : opts.includes(w));
            if (!ok) bad(id, f + '[' + k + '] "if" ' + kind + ' ' + n + ' = "' + w + '" is none of its answers');
          });
        }));
        any.forEach((c) => { if (codes.size && !codes.has(c) && !String(c).split('/').some((x) => codes.has(x))) bad(id, f + '[' + k + '] names ' + c + ', which isn\'t in its packet'); });
        // "ticked" (December 2, 2026): boxes of the interview's own page (js/my-documents.js checklistSteps).
        ticked.forEach((n) => { if (!pageHas(f, n)) bad(id, f + '[' + k + '] "if" ticked names ' + n + ', which its interview\'s page doesn\'t have'); });
      }
      // "{{name}}" is the person's own answer under that name (js/my-documents.js stepText); the name must be on the page.
      String(s.text || '').replace(/\{\{([A-Za-z0-9_]+)\}\}/g, (m, n) => { if (!pageHas(f, n)) bad(id, f + '[' + k + '] says {{' + n + '}}, which its interview\'s page doesn\'t have'); return m; });
    });
  });
  // Where the forms go and who to ask for help (data/destinations.json; scripts/destination-rules.js): every live
  // interview names both, and neither may contradict its checklist (the finish screen said "file them with the
  // court" on every interview, the living trust's and the USCIS forms' too: independent review, December 1, 2026).
  if (g.destination && typeof g.destination === 'object') Object.keys(g.destination).forEach((f) => { if (!want.includes(f)) bad(id, '"destination" names ' + f + ', which isn\'t behind this card'); });
  want.forEach((f) => rules.problemsFor(destinations, g, f, (g.checklists || {})[f] || []).forEach((p) => bad(id, p)));
  // A finish line that follows the answers ("destinationWhen", December 15, 2026): its folders are behind this card, and
  // its "if" reads the page as a checklist step's does (js/my-documents.js drawFinishLine uses the same test).
  if (g.destinationWhen !== undefined) {
    if (!g.destinationWhen || typeof g.destinationWhen !== 'object' || Array.isArray(g.destinationWhen)) bad(id, '"destinationWhen" must be { "<folder>": [ { "if", "kind" } ] }');
    else Object.keys(g.destinationWhen).forEach((f) => {
      if (!want.includes(f)) { bad(id, '"destinationWhen" names ' + f + ', which isn\'t behind this card'); return; }
      const codes = new Set(((packets[f] || {}).forms || []).flatMap((x) => String(x.code).split('/')));
      if (codes.size && makesMoreSpacePages(f)) codes.add('MC-025');
      [].concat(g.destinationWhen[f] || []).forEach((v, k) => {
        const at = f + ' destinationWhen[' + k + ']';
        const c = (v && v.if) || {};
        Object.keys(c).filter((key) => !['anyForms', 'ticked', 'answer', 'answerNot', 'answerAny'].includes(key)).forEach((key) => bad(id, at + ' "if" has ' + key + ', which js/my-documents.js doesn\'t read'));
        ['answer', 'answerNot', 'answerAny'].forEach((kind) => Object.keys(c[kind] || {}).forEach((n) => {
          if (!pageHas(f, n)) { bad(id, at + ' "if" ' + kind + ' names ' + n + ', which its interview\'s page doesn\'t have'); return; }
          const opts = pageOptions(f, n);
          [].concat(c[kind][n]).forEach((w) => {
            w = String(w);
            const ok = !opts || (w.slice(-1) === '*' ? opts.some((o) => o.indexOf(w.slice(0, -1)) === 0) : opts.includes(w));
            if (!ok) bad(id, at + ' "if" ' + kind + ' ' + n + ' = "' + w + '" is none of its answers');
          });
        }));
        (c.ticked || []).forEach((n) => { if (!pageHas(f, n)) bad(id, at + ' "if" ticked names ' + n + ', which its interview\'s page doesn\'t have'); });
        (c.anyForms || []).forEach((x) => { if (codes.size && !codes.has(x)) bad(id, at + ' names ' + x + ', which isn\'t in its packet'); });
      });
    });
  }
});
// No step sends the filer to the clerk or a website for a form that is in their packet or that a live FormStar
// interview makes (December 9, 2026; the December 2 finding that the checklists sent people to courts.ca.gov or the
// clerk for forms already in their packet, the summary dissolution's "Print it at courts.ca.gov" for FL-830 the last
// one). Name the packet's copy, or the FormStar interview that makes it, by its catalog name.
{
  const madeBy = {};
  Object.keys(packets).forEach((folder) => ((packets[folder] || {}).forms || []).forEach((fm) => String(fm.code).split('/').forEach((c) => { (madeBy[c] = madeBy[c] || []).push(folder); })));
  const CODE = /\b([A-Z]{1,6}-\d{2,4}[A-Z]?(?:-[A-Z]{2,4})?|[A-Z]-\d{3,4}[A-Z]?)\b/g;
  const SENDS = /\b(get|download|pick up|find|print)\b[^.]{0,80}\b(from|at|on)\b[^.]{0,40}\b(clerk|courts\.ca\.gov|court'?s? website|self-help|uscis\.gov|irs\.gov|website)\b|\b(at|from) courts\.ca\.gov\b/i;
  Object.keys(guides).forEach((id) => {
    const g = guides[id];
    Object.keys(g.checklists || {}).forEach((folder) => {
      const own = new Set(((packets[folder] || {}).forms || []).flatMap((fm) => String(fm.code).split('/')));
      (g.checklists[folder] || []).forEach((st, k) => {
        const sentences = String(st.text || '').split(/(?<=[.?!])\s+/);
        sentences.forEach((sn, j) => {
          const next = sentences[j + 1] || '';
          if (!SENDS.test(sn) && !(SENDS.test(next) && /^\s*(Get|Download|Find|Print) it\b/.test(next))) return;
          (sn.match(CODE) || []).forEach((c) => {
            if (own.has(c)) bad(id, folder + '[' + k + '] sends the filer for ' + c + ', which is in their packet: "' + sn.slice(0, 90) + '"');
            else if (madeBy[c]) bad(id, folder + '[' + k + '] sends the filer for ' + c + ', which FormStar makes (' + madeBy[c][0] + '): "' + sn.slice(0, 90) + '"');
          });
        });
      });
    });
  });
}
// A checklist line a saved scenario expects ("expect.checklist.has", tools/scenarios/<folder>/) that the committed guide
// has and this one no longer does: the wording changed under the scenario, which then fails only in the publish's
// Chrome run (December 25, 2026: FW-001's "Attach the extra-space page (MC-025)" became "Attach each extra-space
// page", and the MC-025 publish failed on 2-danielle half an hour in). Lines worked out from answers (names,
// counties) were never in the guide's words, so they are left alone. Only for the published guides, in git.
// GUIDES_BEFORE_DIR / GUIDES_SCENARIOS_DIR: the guides to compare with and the scenarios, for tests/guide-scenario-lines.test.js.
if (dirArg < 0) {
  const REPO = path.join(__dirname, '..', '..');
  const SCN = process.env.GUIDES_SCENARIOS_DIR || path.join(REPO, 'tools', 'scenarios');
  const BEFORE = process.env.GUIDES_BEFORE_DIR || '';
  const { execFileSync } = require('child_process');
  const texts = (g, folder) => ((g && g.checklists && g.checklists[folder]) || []).map((st) => String((st && st.text) || ''));
  Object.keys(guides).forEach((id) => {
    let old = null;
    try {
      old = JSON.parse(BEFORE ? fs.readFileSync(path.join(BEFORE, id + '.json'), 'utf8')
        : execFileSync('git', ['-C', REPO, 'show', 'HEAD:website/public/data/guides/' + id + '.json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 26 }));
    } catch (e) { return; }
    Object.keys(guides[id].checklists || {}).forEach((folder) => {
      const was = texts(old, folder), now = texts(guides[id], folder);
      const dir = path.join(SCN, folder);
      if (!was.length || !fs.existsSync(dir)) return;
      fs.readdirSync(dir).filter((n) => n.endsWith('.json')).forEach((n) => {
        let sc; try { sc = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')); } catch (e) { return; }
        (((sc.expect || {}).checklist || {}).has || []).forEach((line) => {
          if (typeof line !== 'string' || !line) return;
          if (was.some((t) => t.includes(line)) && !now.some((t) => t.includes(line))) {
            bad(id, folder + ': tools/scenarios/' + folder + '/' + n + ' expects the checklist line "' + line.slice(0, 90) + '", which this change took out; update the scenario to the new words');
          }
        });
      });
    });
  });
}
rules.vocabularyProblems(destinations).forEach((p) => bad('data/destinations.json', p));
const avg = allSentences ? allWords / allSentences : 0;
if (avg >= 20) { failed++; problems.push('the average sentence is ' + avg.toFixed(1) + ' words (wants under 20)'); }
problems.forEach((p) => console.log('FAIL  ' + p));
console.log(Object.keys(guides).length + ' guide(s), ' + cards.length + ' live card(s); average sentence ' + avg.toFixed(1) + ' words');
console.log(failed ? failed + ' problem(s)' : 'all passed');
process.exit(failed ? 1 : 0);
