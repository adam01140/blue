#!/usr/bin/env node
/**
 * The court's own words, checked against the court's own forms: every "why" quote in
 * data/choosers.json, and every phrase an "I'm not sure" text puts in “curly quotes”, must be printed
 * on the official PDF it names (business/FINDING-FORMS-PLAN.md, the rule for every question that picks
 * forms). scripts/check-choosers.js checks the shape of the data; this checks the words.
 *
 * Where a quote's form is found:
 *   - "DV-700": the blank form with that number that the card's interviews fill (data/packets.json);
 *   - "DV-120-INFO": its information sheet, tools/reference-forms/dv120info.pdf.
 * A phrase in “curly quotes” in a question's help, an answer's detail or note, a dead end's text or
 * "I'm not sure" must be on one of the card's forms or their sheets, or on a form the text names.
 *
 *   node scripts/check-chooser-quotes.js     # lists each quote; exits 1 if one isn't on its form
 *   const { checkQuotes } = require('./check-chooser-quotes'); await checkQuotes()  // -> problems
 * Test: website/tests/choosers.test.js runs it.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { pdfText, contains } = require('./pdf-text');

const PUBLIC = path.join(__dirname, '..', 'public');
const SHEETS = path.join(__dirname, '..', '..', 'tools', 'reference-forms');
const read = (f) => JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data', f), 'utf8'));
const folderOf = (form) => (String(form.url || '').match(/\/Forms\/([^/]+)\//) || [])[1];
const sheetFile = (code) => path.join(SHEETS, code.replace(/-INFO$/i, '').replace(/[^A-Za-z0-9]/g, '').toLowerCase() + 'info.pdf');

async function checkQuotes(opts) {
  const choosers = (opts && opts.choosers) || read('choosers.json');
  const catalog = (opts && opts.catalog) || read('catalog.json');
  const packets = (opts && opts.packets) || read('packets.json');
  const log = (opts && opts.log) || (() => {});
  const forms = catalog.categories.flatMap((c) => c.forms);
  const texts = new Map();
  const textOf = async (file) => {
    if (!texts.has(file)) texts.set(file, fs.existsSync(file) ? await pdfText(file) : null);
    return texts.get(file);
  };
  // The PDFs a form number can mean: the blank forms with that number that the card's interviews fill
  // (else any interview's), or the information sheet ("DV-120-INFO").
  const codesOf = (x) => String(x.code).split('/').map((c) => c.trim().replace(/[,;.]+$/, ''));
  const filesFor = (members, code) => {
    if (/-INFO$/i.test(code)) return [sheetFile(code)];
    const from = (keys) => keys.flatMap((k) => ((packets[k] && packets[k].forms) || []).filter((x) => codesOf(x).includes(code)).map((x) => path.join(PUBLIC, x.file)));
    const mine = from(members.map(folderOf));
    return mine.length ? [...new Set(mine)] : [...new Set(from(Object.keys(packets)))];
  };
  const problems = [];
  const found = async (files, quote) => {
    for (const f of files) { const t = await textOf(f); if (t && contains(t, quote)) return path.relative(path.join(__dirname, '..', '..'), f); }
    return null;
  };
  // A phrase in “curly quotes” in the words around the answers: printed on one of the card's forms or
  // their sheets, or on the form the text names (SC-100, quoted where an answer has no form).
  const phrasesIn = (t) => (String(t || '').match(/“[^”]+”/g) || []).map((ph) => ph.slice(1, -1).replace(/[,.;:]+$/, ''));
  const named = (t) => [...new Set(String(t || '').match(/\b[A-Z]{1,5}(?:-[A-Z0-9]+)+(?:\([A-Z0-9]+\))?/g) || [])];
  for (const [id, ch] of Object.entries(choosers).filter(([k]) => !k.startsWith('_'))) {
    const card = forms.find((f) => f.id === ch.card);
    const members = forms.filter((f) => card && f.shownIn === card.id);
    const memberCodes = [...new Set(members.flatMap((m) => String(m.code).split(/,\s*/)))];
    const cardFiles = [...new Set(memberCodes.flatMap((c) => filesFor(members, c).concat(sheetFile(c))))];
    for (const [sid, st] of Object.entries(ch.steps || {})) {
      for (const [i, a] of (st.answers || []).entries()) {
        const whys = a.form ? [{ form: a.form, why: a.why }] : (a.choose || []).map((c) => ({ form: c.form, why: c.why }));
        for (const w of whys) {
          if (!w.why || !w.why.quote) continue;   // check-choosers.js says what's missing
          const files = filesFor(members, w.why.form);
          const where = `"${id}" ${sid} answer ${i + 1} (${w.why.form})`;
          if (!files.length) { problems.push(`${where}: no PDF of ${w.why.form} to check the quote against`); continue; }
          const on = await found(files, w.why.quote);
          if (on) log(`ok    ${where}: on ${on}`);
          else problems.push(`${where}: the quote isn't on ${files.map((f) => path.basename(f)).join(' or ')}: “${w.why.quote.slice(0, 80)}…”`);
        }
        for (const [what, text] of [['detail', a.detail], ['note', a.note], ['none', a.none && a.none.text]]) {
          for (const q of phrasesIn(text)) {
            const files = cardFiles.concat(...named(text).map((c) => filesFor(members, c)));
            const on = await found([...new Set(files)], q);
            if (on) log(`ok    "${id}" ${sid} answer ${i + 1} ${what}: “${q.slice(0, 50)}” on ${on}`);
            else problems.push(`"${id}" ${sid} answer ${i + 1} ${what}: “${q}” isn't on the card's forms or a form the text names`);
          }
        }
      }
      for (const [what, text] of [['question help', st.help], ['"I\'m not sure"', st.notSure]]) {
        for (const q of phrasesIn(text)) {
          const files = cardFiles.concat(...named(text).map((c) => filesFor(members, c)));
          const on = await found([...new Set(files)], q);
          if (on) log(`ok    "${id}" ${sid} ${what}: “${q.slice(0, 50)}” on ${on}`);
          else problems.push(`"${id}" ${sid} ${what}: “${q}” isn't on the card's forms or a form the text names`);
        }
      }
    }
  }
  return problems;
}
module.exports = { checkQuotes };

if (require.main === module) {
  checkQuotes({ log: (l) => console.log(l) }).then((p) => {
    p.forEach((x) => console.log('FAIL  ' + x));
    console.log(p.length ? `${p.length} quote(s) not on their forms` : 'every quote is on its form');
    process.exit(p.length ? 1 : 0);
  }).catch((e) => { console.error(e); process.exit(1); });
}
