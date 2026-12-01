#!/usr/bin/env node
/**
 * Cards that ask first (business/FINDING-FORMS-PLAN.md, December 1, 2026): the rule the catalog build
 * enforces on data/choosers.json (scripts/check-choosers.js).
 *   - the real choosers and catalog keep it;
 *   - each way of breaking it is caught: a form with no reason in the court's words, a reason quoting
 *     a form that isn't the card's, a choice with none of its form's own words, a question with no "I'm not sure", a dead end, a
 *     question nothing reaches, a loop, a form the card hides that no answer leads to, an answer
 *     leading to a form the card doesn't show, a card whose chooser is missing.
 *
 *   node tests/choosers.test.js
 * The pages themselves: tools/tests/ask-first.test.js (real Chrome).
 */
const fs = require('fs');
const path = require('path');
const { checkChoosers } = require('../scripts/check-choosers');

let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed++; console.log((ok ? 'ok    ' : 'FAIL  ') + name + (ok ? '' : ': ' + detail)); };
const DATA = path.join(__dirname, '..', 'public', 'data');
const catalog = JSON.parse(fs.readFileSync(path.join(DATA, 'catalog.json'), 'utf8'));
const choosers = JSON.parse(fs.readFileSync(path.join(DATA, 'choosers.json'), 'utf8'));

const real = checkChoosers(choosers, catalog);
check('the site\'s choosers keep the rule', real.length === 0, real.join(' | '));

// A small catalog and chooser to break one way at a time.
const base = () => ({
  catalog: { categories: [{ id: 'c', forms: [
    { id: 'card', chooser: 'x', status: 'live', url: '/Pages/x.html' },
    { id: 'a', code: 'AA-1', status: 'live', url: '/Forms/a/section.html', shownIn: 'card' },
    { id: 'b', code: 'BB-2', status: 'live', url: '/Forms/b/section.html', shownIn: 'card' },
    { id: 'other', code: 'OT-3', status: 'live', url: '/Forms/o/section.html' }
  ] }] },
  choosers: { x: { card: 'card', page: 'x.html', first: 'q1', steps: {
    q1: { question: 'Q1?', notSure: 'help', answers: [{ label: 'One', next: 'q2' }, { label: 'Two', form: 'a', why: { form: 'AA-1', quote: 'words' } }] },
    q2: { question: 'Q2?', notSure: 'help', answers: [{ label: 'Three', form: 'b', why: { form: 'BB-2', quote: 'words' } }, { label: 'Four', none: { text: 'not yet' } }] }
  } } }
});
const broken = (name, change, expect) => {
  const t = base();
  change(t);
  const problems = checkChoosers(t.choosers, t.catalog);
  check(name, problems.some((p) => expect.test(p)), problems.length ? problems.join(' | ') : 'no problem found');
};
{
  const t = base();
  const p = checkChoosers(t.choosers, t.catalog);
  check('a chooser that keeps the rule passes', p.length === 0, p.join(' | '));
}
broken('a form with no reason in the court\'s words', (t) => { delete t.choosers.x.steps.q1.answers[1].why; }, /needs "why"/);
broken('a reason quoting a form that isn\'t the card\'s', (t) => { t.choosers.x.steps.q1.answers[1].why.form = 'OT-3'; }, /quotes OT-3, which isn't one of this card's forms/);
{
  // The line that decides may be printed on another of the card's forms (PLD-050's limits decide when
  // it's PLD-C-010), or on an information sheet.
  const t = base();
  t.choosers.x.steps.q1.answers[1].why.form = 'BB-2';
  t.choosers.x.steps.q2.answers[0].why.form = 'BB-2-INFO';
  const p = checkChoosers(t.choosers, t.catalog);
  check('a reason quoting another of the card\'s forms, or an information sheet, passes', p.length === 0, p.join(' | '));
}
const W = { form: 'AA-1', quote: 'w' };
{
  // The pilot has no attorney review (owner, December 1, 2026): a choice is its form's own words.
  const t = base();
  t.choosers.x.steps.q2.answers[1] = { label: 'Four', choose: [{ form: 'a', why: W }, { form: 'b', why: { form: 'BB-2', quote: 'w' } }] };
  t.choosers.x.steps.q1.answers[1] = { label: 'Two', none: { text: 't' } };
  const p = checkChoosers(t.choosers, t.catalog);
  check('a choice in each form\'s own words passes, with no line of ours', p.length === 0, p.join(' | '));
}
broken('a choice with no words of its own form', (t) => { t.choosers.x.steps.q2.answers[1] = { label: 'Four', choose: [{ form: 'a', approved: 'ok', why: W }, { form: 'b', approved: 'ok' }] }; }, /each choice needs "why"/);
broken('a question with no "I\'m not sure"', (t) => { delete t.choosers.x.steps.q2.notSure; }, /notSure/);
broken('an answer leading nowhere', (t) => { t.choosers.x.steps.q1.answers[0].next = 'q9'; }, /missing step "q9"/);
broken('an answer with two destinations', (t) => { t.choosers.x.steps.q1.answers[0].form = 'a'; }, /exactly one of/);
broken('a question nothing reaches', (t) => { t.choosers.x.steps.q3 = { question: 'Q3?', notSure: 'h', answers: [{ label: 'a', none: { text: 't' } }, { label: 'b', none: { text: 't' } }] }; }, /"q3" can't be reached/);
broken('questions that loop', (t) => { t.choosers.x.steps.q2.answers[1] = { label: 'Back to one', next: 'q1' }; }, /loop/);
broken('a hidden form no answer leads to', (t) => { t.choosers.x.steps.q2.answers[0] = { label: 'Three', none: { text: 'not yet' } }; }, /"b" is shown through this card, but no answer leads to it/);
broken('an answer leading to a form the card doesn\'t show', (t) => { t.choosers.x.steps.q2.answers[0] = { label: 'Three', form: 'other', why: { form: 'OT-3', quote: 'w' } }; }, /must say "shownIn"/);
broken('a card whose chooser is missing', (t) => { delete t.choosers.x; }, /names chooser "x"/);
broken('a card starting somewhere else', (t) => { t.catalog.categories[0].forms[0].url = '/Pages/y.html'; }, /must start at \/Pages\/x\.html/);
broken('a question with one answer', (t) => { t.choosers.x.steps.q2.answers.pop(); }, /two answers or more/);

// The words: every quote is printed on the court form it names (scripts/check-chooser-quotes.js).
(async () => {
  const { checkQuotes } = require('../scripts/check-chooser-quotes');
  const n = { ok: 0 };
  const quotes = await checkQuotes({ log: () => { n.ok++; } });
  check(`every quote is printed on its court form (${n.ok} quotes)`, quotes.length === 0 && n.ok > 0, quotes.join(' | '));
  const fake = JSON.parse(JSON.stringify(choosers));
  fake['fee-waivers'].steps.fees.answers[0].why.quote = 'you may use this form to ask the court to waive your parking tickets';
  const caught = await checkQuotes({ choosers: fake });
  check('a quote that isn\'t on its form is caught', caught.some((p) => /fees answer 1 \(FW-001\): the quote isn't on/.test(p)), caught);
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
