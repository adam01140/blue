#!/usr/bin/env node
/**
 * The rules for data/packet-extras.json: the blank forms and information sheets a packet's papers are served or
 * handed over with (owner's request, December 1, 2026: "Fix this and do an audit to make sure we didn't miss
 * anything else"). Each entry: a live interview's folder; a code, title and kind (one of the file's "_kinds", each with
 * its file-name words and Includes words, which My Forms' Preview places too); a note; its file in public/blank-forms/,
 * a real PDF whose words carry its form number; the official words that say so (source.url on an official site,
 * source.quote); and a step of the interview's checklist that names it. An "if" names forms its packet has.
 *   node scripts/check-extras.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const PUBLIC = path.join(__dirname, '..', 'public');
const { pdfText } = require('./pdf-text.js');
const extras = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data', 'packet-extras.json'), 'utf8'));
const packets = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data', 'packets.json'), 'utf8'));
// The kinds are the file's own list, "_kinds" (December 31, 2026): 'to-file', a blank the person fills in and files
// (SC-109; small claims audit, December 30), and 'subpoena', the SC-107 the clerk issues and someone hands to a witness
// (round 2). Each says the words its file name ends with ("file") and how a card's Includes line says it ("card").
const KIND_LIST = extras._kinds || {};
const KINDS = Object.keys(KIND_LIST).filter((k) => !k.startsWith('_'));
const OFFICIAL = /^https:\/\/([a-z0-9-]+\.)*(courts\.ca\.gov|ca\.gov|[a-z-]*courts?\.org|uscis\.gov|irs\.gov)(\/|$)/i;
const checklists = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data', 'checklists.json'), 'utf8'));
(async () => {
  let failed = 0, n = 0;
  const bad = (w) => { failed++; console.log('FAIL  ' + w); };
  if (!KINDS.length) bad('packet-extras.json has no "_kinds" list');
  // My Forms' Preview places a saved blank by its name's ending (js/fs-preview.js BLANK_END); every kind's words must match.
  const preview = fs.readFileSync(path.join(PUBLIC, 'js', 'fs-preview.js'), 'utf8');
  const endSrc = (preview.match(/var BLANK_END = \/(.+)\/i;/) || [])[1];
  const END = endSrc ? new RegExp(endSrc, 'i') : null;
  if (!END) bad('js/fs-preview.js has no BLANK_END pattern');
  KINDS.forEach((k) => {
    const kind = KIND_LIST[k] || {};
    if (!String(kind.file || '').trim()) bad('_kinds ' + k + ': no "file" words');
    if (!/\{codes\}/.test(kind.card || '')) bad('_kinds ' + k + ': no "card" words with {codes}');
    if (END && !END.test('SC-000 A form - ' + kind.file)) bad('_kinds ' + k + ': js/fs-preview.js BLANK_END doesn\'t match "- ' + kind.file + '", so My Forms lists it as a main form');
  });
  for (const [folder, list] of Object.entries(extras)) {
    if (folder.startsWith('_')) continue;
    if (!fs.existsSync(path.join(PUBLIC, 'Forms', folder, 'live-site.json'))) bad(folder + ': not a published interview');
    const codes = new Set(((packets[folder] || {}).forms || []).flatMap((f) => [f.code].concat(String(f.code).split('/'))));
    for (const x of list) {
      n++;
      const at = folder + ' ' + x.code;
      if (!x.code || !x.title || !x.note) bad(at + ': code, title and note are needed');
      if (!KINDS.includes(x.kind)) bad(at + ': kind ' + x.kind);
      // A step of the interview's checklist says what to do with it (small claims audit, December 31, 2026: SC-100 and
      // SC-120 handed over a blank SC-107 that no step named). An information sheet counts by the form it goes with.
      const steps = ((checklists[folder] || {}).steps || []).map((s) => String(s.text || '')).join('\n');
      const named = (c) => new RegExp('\\b' + c.replace(/[()]/g, '\\$&') + '\\b(?!-)').test(steps);
      if (!named(x.code) && !(/-INFO$/.test(x.code) && named(x.code.replace(/-INFO$/, '')))) bad(at + ': no step of its checklist (data/checklists.json, from its guide) names ' + x.code + ', so nothing says what to do with it');
      if (!x.source || !OFFICIAL.test(x.source.url || '') || !(x.source.quote || '').trim()) bad(at + ': needs the official words (source.url, source.quote)');
      const file = path.join(PUBLIC, String(x.file || '').replace(/^\//, ''));
      if (!/^\/blank-forms\/[a-z0-9-]+\.pdf$/.test(x.file || '') || !fs.existsSync(file)) { bad(at + ': no file ' + x.file); continue; }
      if (fs.readFileSync(file).slice(0, 5).toString() !== '%PDF-') { bad(at + ': ' + x.file + ' isn\'t a PDF'); continue; }
      const text = (await pdfText(file)).replace(/\s+/g, ' ');
      if (!text.includes(x.code)) bad(at + ': its words don\'t carry ' + x.code);
      if (x.if) (x.if.anyForms || []).forEach((c) => { if (!codes.has(c)) bad(at + ': "if" names ' + c + ', not in its packet'); });
      if (x.if) {
        Object.keys(x.if).filter((k) => !['anyForms', 'ticked', 'answer', 'answerNot', 'answerAny'].includes(k)).forEach((k) => bad(at + ': "if" has ' + k + ' (only anyForms, ticked, answer, answerNot and answerAny)'));
        // "ticked": an answer box (hidden-logic node) the interview's own page ticks; its GUI JSON names it. Or a box the
        // page works out from other answers (a computedFields rule: the page writes it with an id, so my-documents.js
        // answerOf reads it like any other). December 22, 2026: move-a-restraining-order-hearing's roc_not_restrained
        // became a worked-out box (tickWhen the filer is the protected party or asks for them), the blank DV-120 still
        // came with it, and this check, reading hidden-logic nodes only, said the interview never ticks it.
        const gui = path.join(PUBLIC, 'Forms', folder, 'gui.json');
        const guiText = fs.existsSync(gui) ? fs.readFileSync(gui, 'utf8') : '';
        let computed = new Set();
        try { computed = new Set((JSON.parse(guiText || '{}').computedFields || []).map((r) => r && r.nameId).filter(Boolean)); } catch (e) { /* unreadable GUI JSON: only the node test below */ }
        (x.if.ticked || []).forEach((t) => { if (!guiText.includes('"nodeId": "' + t + '"') && !guiText.includes('"nodeId":"' + t + '"') && !computed.has(t)) bad(at + ': "if" ticked ' + t + ', which the interview never ticks'); });
      }
    }
  }
  // Each card says them under "Includes" (scripts/build-catalog.js writes it from this list): a card whose
  // packet carries a blank form to serve names it, so nobody finds a form in the download the card never named.
  const catalog = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data', 'catalog.json'), 'utf8'));
  const all = catalog.categories.flatMap((c) => c.forms);
  const folderOf = (f) => ((f.url || '').match(/^\/Forms\/([^/]+)\//) || [])[1] || '';
  let cards = 0;
  for (const cat of catalog.categories) {
    const page = path.join(PUBLIC, 'Pages', cat.page || '');
    if (!cat.page || !fs.existsSync(page)) { if (cat.forms.some((f) => f.status === 'live')) bad(cat.id + ': no page ' + cat.page); continue; }
    const html = fs.readFileSync(page, 'utf8');
    for (const card of cat.forms.filter((f) => f.status === 'live' && f.url && !f.shownIn)) {
      const folders = (card.chooser ? all.filter((f) => f.shownIn === card.id) : [card]).map(folderOf);
      const want = [...new Set(folders.flatMap((f) => (extras[f] || []).map((x) => x.code)))];
      if (!want.length) continue;
      cards++;
      const unesc = (t) => t.replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
      const li = html.split('<li class="fs-form-card').find((x) => unesc((x.match(/<h3>([\s\S]*?)<\/h3>/) || [])[1] || '') === card.title);
      const inc = li && (li.match(/fs-form-card__includes">([\s\S]*?)<\/p>/) || [])[1];
      if (!inc) { bad(card.id + ': no Includes line on ' + cat.id + '.html'); continue; }
      const text = inc.replace(/<[^>]+>/g, '');
      want.filter((c) => !new RegExp('plus .*\\b' + c.replace(/[()]/g, '\\$&') + '\\b').test(text)).forEach((c) => bad(card.id + ': its Includes line doesn\'t name ' + c + ' (run scripts/build-catalog.js)'));
    }
  }
  console.log(n + ' blank form(s) to serve; ' + cards + ' card(s) name theirs');
  console.log(failed ? failed + ' problem(s)' : 'all passed');
  process.exit(failed ? 1 : 0);
})();
