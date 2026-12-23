/**
 * Where each interview's forms go, and who to ask for help: the words in data/destinations.json, the kinds each
 * guide names, and the rules that hold them to the guide's checklist. Shared by scripts/build-catalog.js (which
 * writes each interview's finish line and referral into data/checklists.json), scripts/check-guides.js (which
 * fails a guide whose kinds are missing or contradict its checklist) and tools/tests/content-audit.js (which
 * checks what a visitor actually gets: the finish screen and Your Filing Checklist.pdf).
 *
 * Why (independent review of the living trust, December 1, 2026): every finish screen said "file them with the
 * court" and every checklist PDF sent people to "your court's free self-help center", also on the trust (nothing
 * goes to a court), the immigration forms (USCIS), the W-9, the W-4 and the Live Scan request.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const PUBLIC = path.join(__dirname, '..', 'public');
function load(dir = PUBLIC) {
  return JSON.parse(fs.readFileSync(path.join(dir, 'data', 'destinations.json'), 'utf8'));
}

// The finish line's own type (Inter 500, 16px), each character's width in px, measured in Chrome on December 1,
// 2026 (the line under "Your forms are ready" on the trust's finish screen). The column it sits in is 678px on a
// desktop (the finish box is 758px wide at 1024px and up, less 40px padding a side). A line may take 96% of it.
const FINISH_CHAR = {"0":10.33,"1":6.64,"2":9.86,"3":10.03,"4":10.5,"5":9.65,"6":10.08,"7":9.44,"8":10.07,"9":10.08," ":4.26,"!":4.87,"\"":7.91,"#":10.22,"$":10.34,"%":15.89,"&":10.45,"'":5.01,"(":5.9,")":5.9,"*":8.32,"+":10.68,",":4.85,"-":7.4,".":4.85,"/":5.91,":":4.85,";":5.05,"<":10.68,"=":10.68,">":10.68,"?":8.44,"@":15.72,"A":11.56,"B":10.51,"C":11.74,"D":11.55,"E":9.65,"F":9.43,"G":11.96,"H":11.91,"I":4.36,"J":9.2,"K":11,"L":9.05,"M":14.61,"N":12.1,"O":12.27,"P":10.27,"Q":12.3,"R":10.37,"S":10.34,"T":10.45,"U":11.84,"V":11.56,"W":16.4,"X":11.21,"Y":11.14,"Z":10.25,"[":5.9,"\\":5.17,"]":5.9,"^":7.62,"_":7.4,"`":5.39,"a":9.09,"b":9.89,"c":9.23,"d":9.89,"e":9.4,"f":5.46,"g":9.91,"h":9.63,"i":4.03,"j":4.03,"k":8.95,"l":4.03,"m":14.21,"n":9.62,"o":9.67,"p":9.89,"q":9.89,"r":6.38,"s":8.62,"t":5.39,"u":9.63,"v":9.19,"w":13.26,"x":8.92,"y":9.2,"z":8.94,"{":7.05,"|":5.53,"}":7.05,"~":10.68,"’":4.44,"‘":4.44,"“":7.58,"”":7.54,"–":8,"—":16,"é":9.4,"ñ":9.62};
const FINISH_COLUMN = 678;
const FINISH_MAX = Math.floor(FINISH_COLUMN * 0.96);
const finishWidth = (t) => Array.from(String(t)).reduce((n, ch) => n + (FINISH_CHAR[ch] || FINISH_CHAR.W), 0);

const re = (s) => new RegExp(s, 'i');
const folderOf = (f) => ((f.url || '').match(/\/Forms\/([^/]+)\//) || [])[1] || '';

/** The destination kind a guide gives one of its interviews (a string for all of them, or { folder: kind }). */
function destinationOf(guide, folder) {
  const d = guide && guide.destination;
  if (!d) return null;
  return typeof d === 'string' ? d : (d[folder] || null);
}

// Said without a kind (a guide written before "destination", or a new one): the court's line only where the
// checklist itself files the papers with a court and never says they aren't; otherwise a line that sends the
// person to their checklist and names no place. scripts/check-guides.js fails the guide either way.
const NEUTRAL = { kind: null, line: 'Download them below, then print them and follow your checklist.', court: false };
function inferred(data, steps) {
  const court = data.finish.court;
  const texts = (steps || []).map((s) => s.text || '');
  const files = court.evidence.every((r) => texts.some((t) => re(r).test(t)));
  const denies = court.contradicts.some((r) => texts.some((t) => re(r).test(t)));
  return files && !denies ? { kind: 'court', line: court.line, court: true, inferred: true } : Object.assign({ inferred: true }, NEUTRAL);
}

/** What one interview's finish screen says: { kind, line, court }. */
function finishFor(data, guide, folder, steps) {
  const kind = destinationOf(guide, folder);
  const k = kind && data.finish[kind];
  if (!k) return inferred(data, steps);
  return { kind, line: k.line, court: !!k.court };
}

/** Who Your Filing Checklist.pdf and the intro page send the person to for help: { kind, text, html }. */
function referralFor(data, guide, finish) {
  let kind = guide && guide.referral;
  if (!kind || !data.referral[kind]) kind = finish && finish.court ? 'court' : null;
  if (!kind) return { kind: null, text: '', html: '' };
  return { kind, text: data.referral[kind].text, html: data.referral[kind].html };
}

/**
 * The finish lines that follow the answers (December 15, 2026): a guide's "destinationWhen": { "<folder>": [ { "if":
 * { ...as a checklist step's "if" }, "kind": "<kind>" }, ... ] }. The finish screen shows the first kind whose "if"
 * holds for the person's answers, else the interview's own "destination" (js/my-documents.js drawFinishLine). MC-031's
 * witness was told "print, sign and file them with the court" while her checklist said "You don't file it yourself."
 */
function variantsOf(guide, folder) {
  const w = guide && guide.destinationWhen;
  return (w && Array.isArray(w[folder])) ? w[folder].filter((v) => v && v.if && v.kind) : [];
}
function variantsFor(data, guide, folder) {
  return variantsOf(guide, folder).filter((v) => data.finish[v.kind])
    .map((v) => ({ if: v.if, kind: v.kind, line: data.finish[v.kind].line, court: !!data.finish[v.kind].court }));
}
const sameIf = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);

/**
 * What one finish kind says against the checklist steps one person gets (their texts): each of its evidence matches a
 * step, no step contradicts it, and a court kind's steps send the papers nowhere else. "who" names whose checklist it is
 * in the message. Read by problemsFor (each interview's steps) and tools/tests/content-lint.test.js (each saved
 * scenario's own steps).
 */
function kindProblems(data, kind, texts, who) {
  const out = [];
  const k = data.finish[kind];
  if (!k) return [who + ': destination "' + kind + '" isn\'t in data/destinations.json'];
  k.evidence.forEach((r) => { if (!texts.some((t) => re(r).test(t))) out.push(who + ': destination "' + kind + '" says "' + k.line + '", but no checklist step matches /' + r + '/'); });
  k.contradicts.forEach((r) => texts.forEach((t, i) => { const m = t.match(re(r)); if (m) out.push(who + ': destination "' + kind + '" contradicts step ' + (i + 1) + ' ("' + (m[0].trim() || t.slice(0, 70) + '…') + '")'); }));
  // Papers filed with a court: no step may send them somewhere else instead (another kind's destination step).
  if (k.court) Object.entries(data.finish).filter(([, o]) => !o.court).forEach(([other, o]) => texts.forEach((t, i) => {
    const m = t.match(re(o.evidence[0]));
    if (m) out.push(who + ': destination "' + kind + '" files with a court, but step ' + (i + 1) + ' sends the papers elsewhere ("' + (m[0].trim() || t.slice(0, 70) + '…') + '", destination "' + other + '")');
  }));
  return out;
}

/**
 * Each problem with one interview's kinds against its checklist (the guide's steps, every "if" included). A step whose
 * "if" is a variant's own (destinationWhen) is read with that variant's kind, together with the steps everyone gets;
 * the rest are read with the interview's own kind.
 */
function problemsFor(data, guide, folder, steps) {
  const out = [];
  const kind = destinationOf(guide, folder);
  const variants = variantsOf(guide, folder);
  const list = steps || [];
  const forVariant = (s) => s && s.if && variants.some((v) => sameIf(v.if, s.if));
  const texts = list.filter((s) => !forVariant(s)).map((s) => s.text || '');
  if (!kind) out.push('no "destination" for ' + folder + ' (one of: ' + Object.keys(data.finish).join(', ') + ')');
  else if (!data.finish[kind]) out.push(folder + ': destination "' + kind + '" isn\'t in data/destinations.json');
  else {
    const k = data.finish[kind];
    kindProblems(data, kind, texts, folder).forEach((p) => out.push(p));
    const ref = guide.referral;
    if (!ref) out.push('no "referral" (one of: ' + Object.keys(data.referral).join(', ') + ')');
    else if (!data.referral[ref]) out.push('referral "' + ref + '" isn\'t in data/destinations.json');
    else if (!(k.referrals || []).includes(ref)) out.push(folder + ': referral "' + ref + '" doesn\'t fit destination "' + kind + '" (fits: ' + (k.referrals || []).join(', ') + ')');
  }
  const w = guide && guide.destinationWhen;
  if (w && w[folder] !== undefined && !Array.isArray(w[folder])) out.push(folder + ': "destinationWhen" must be a list of { "if", "kind" }');
  variants.forEach((v, i) => {
    const at = folder + ' destinationWhen[' + i + ']';
    if (!data.finish[v.kind]) { out.push(at + ': destination "' + v.kind + '" isn\'t in data/destinations.json'); return; }
    if (v.kind === kind) out.push(at + ': "' + v.kind + '" is the interview\'s own destination already');
    const mine = list.filter((s) => !s.if || sameIf(s.if, v.if)).map((s) => s.text || '');
    kindProblems(data, v.kind, mine, at).forEach((p) => out.push(p));
    const ref = guide.referral;
    if (ref && data.referral[ref] && !(data.finish[v.kind].referrals || []).includes(ref)) out.push(at + ': referral "' + ref + '" doesn\'t fit destination "' + v.kind + '"');
  });
  ((w && Array.isArray(w[folder])) ? w[folder] : []).forEach((v, i) => { if (!v || !v.if || !v.kind) out.push(folder + ' destinationWhen[' + i + '] needs an "if" and a "kind"'); });
  return out;
}

/** Problems with the words themselves: each line on one desktop line, the court said only where it is. */
function vocabularyProblems(data) {
  const out = [];
  Object.entries(data.finish).forEach(([kind, k]) => {
    const w = finishWidth(k.line);
    if (w > FINISH_MAX) out.push('finish "' + kind + '" is ' + Math.round(w) + 'px wide; the finish line gets ' + FINISH_MAX + 'px (96% of its ' + FINISH_COLUMN + 'px column on a desktop), so shorten it');
    if (!k.court && saysFileWithCourt(k.line)) out.push('finish "' + kind + '" says to file with the court, but its papers aren\'t filed with a court');
    if (k.court && !/\b(court|clerk)\b/i.test(k.line)) out.push('finish "' + kind + '" files with a court but doesn\'t say so');
    (k.referrals || []).forEach((r) => { if (!data.referral[r]) out.push('finish "' + kind + '" names referral "' + r + '", which isn\'t there'); });
    [].concat(k.evidence, k.contradicts).forEach((r) => { try { re(r); } catch (e) { out.push('finish "' + kind + '": bad pattern /' + r + '/'); } });
  });
  Object.entries(data.referral).forEach(([kind, r]) => {
    if (!r.text || !r.html) out.push('referral "' + kind + '" needs "text" and "html"');
    if (/[^\x20-\x7E]/.test(r.text)) out.push('referral "' + kind + '" text has characters the checklist PDF\'s font can\'t draw');
    if (kind !== 'court' && /self-help/i.test(r.text + r.html)) out.push('referral "' + kind + '" sends people to a court self-help center');
  });
  return out;
}

// What a person reads, judged on its own words: does it tell them to file with a court, or that nothing (or this
// form) is filed with one? For the content audit, which reads the page and the PDF, not the data.
const FILE_WITH_COURT = /\bfile (them|it|these|this|the forms?|your forms?)\b[^.]*\bwith the court\b|\b(take|give|turn in|bring)\b[^.]*\bto the court clerk\b|\bfile them with the court\b/i;
const NOT_COURT = /\bnothing (is|gets) filed with (a|the|any) court\b|\b(do not|don.t) file (this form|it) (with|at|in) the court\b|\b(do not|don.t) file it or e-file it\b|\bnot part of your case file\b|\bnot the court\b/i;
const saysFileWithCourt = (t) => FILE_WITH_COURT.test(String(t)) && !/\bnot the court\b/i.test(String(t));
const saysNotCourt = (t) => NOT_COURT.test(String(t));

module.exports = { load, folderOf, destinationOf, finishFor, referralFor, problemsFor, variantsFor, variantsOf, kindProblems, vocabularyProblems, finishWidth, FINISH_MAX, FINISH_COLUMN, saysFileWithCourt, saysNotCourt, NEUTRAL };
