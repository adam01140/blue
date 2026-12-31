#!/usr/bin/env node
/**
 * The rules for data/packet-extras.json: the blank forms and information sheets a packet's papers are served or
 * handed over with (owner's request, December 1, 2026: "Fix this and do an audit to make sure we didn't miss
 * anything else"). Each entry: a live interview's folder; a code, title and kind (serve-blank, serve-info,
 * for-server); a note; its file in public/blank-forms/, a real PDF whose words carry its form number; and the
 * official words that say so (source.url on an official site, source.quote). An "if" names forms its packet has.
 *   node scripts/check-extras.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const PUBLIC = path.join(__dirname, '..', 'public');
const { pdfText } = require('./pdf-text.js');
const extras = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data', 'packet-extras.json'), 'utf8'));
const packets = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data', 'packets.json'), 'utf8'));
// 'to-file': a blank the person fills in and files themselves (SC-109, SC-107; small claims audit, December 30, 2026).
const KINDS = ['serve-blank', 'serve-info', 'for-server', 'to-file'];
const OFFICIAL = /^https:\/\/([a-z0-9-]+\.)*(courts\.ca\.gov|ca\.gov|[a-z-]*courts?\.org|uscis\.gov|irs\.gov)(\/|$)/i;
(async () => {
  let failed = 0, n = 0;
  const bad = (w) => { failed++; console.log('FAIL  ' + w); };
  for (const [folder, list] of Object.entries(extras)) {
    if (folder.startsWith('_')) continue;
    if (!fs.existsSync(path.join(PUBLIC, 'Forms', folder, 'live-site.json'))) bad(folder + ': not a published interview');
    const codes = new Set(((packets[folder] || {}).forms || []).flatMap((f) => [f.code].concat(String(f.code).split('/'))));
    for (const x of list) {
      n++;
      const at = folder + ' ' + x.code;
      if (!x.code || !x.title || !x.note) bad(at + ': code, title and note are needed');
      if (!KINDS.includes(x.kind)) bad(at + ': kind ' + x.kind);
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
