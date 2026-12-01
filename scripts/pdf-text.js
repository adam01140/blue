#!/usr/bin/env node
/**
 * The words printed on a PDF, for checking that a quote is the court form's own words
 * (data/choosers.json "why" quotes; scripts/check-chooser-quotes.js).
 *
 *   node scripts/pdf-text.js <file.pdf>            print each page's text
 *   node scripts/pdf-text.js <file.pdf> "<quote>"  say whether the quote is on it
 *
 * pdfText(file) gives the text of every page, joined. contains(text, quote) compares the two ignoring
 * spacing, line breaks, hyphens split across lines and the kind of quote marks, since a PDF stores
 * text in pieces and the court's forms mix straight and curly quotes.
 */
'use strict';
const fs = require('fs');
const path = require('path');

let pdfjs = null;
async function lib() {
  if (!pdfjs) pdfjs = await import(path.join(__dirname, '..', 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.mjs'));
  return pdfjs;
}

async function pdfPages(file) {
  const { getDocument } = await lib();
  const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(file)), useSystemFonts: true, verbosity: 0 }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    let s = '';
    for (const it of tc.items) s += it.str + (it.hasEOL ? '\n' : '');
    pages.push(s);
  }
  await doc.destroy();
  return pages;
}

async function pdfText(file) { return (await pdfPages(file)).join('\n'); }

function squash(s) {
  return String(s)
    .replace(/[‘’‛′]/g, "'")
    .replace(/[“”‟″]/g, '"')
    .replace(/[‐‑‒–—­-]/g, '')
    .replace(/[\s ]+/g, '')
    .toLowerCase();
}

function contains(text, quote) { return squash(text).includes(squash(quote)); }

module.exports = { pdfPages, pdfText, contains, squash };

if (require.main === module) {
  (async () => {
    const [file, quote] = process.argv.slice(2);
    if (!file) { console.error('usage: node scripts/pdf-text.js <file.pdf> ["quote"]'); process.exit(2); }
    if (quote) {
      const ok = contains(await pdfText(file), quote);
      console.log(ok ? 'on the form' : 'NOT on the form');
      process.exit(ok ? 0 : 1);
    }
    (await pdfPages(file)).forEach((p, i) => console.log(`=== page ${i + 1}\n${p}`));
  })().catch((e) => { console.error(e.message); process.exit(1); });
}
