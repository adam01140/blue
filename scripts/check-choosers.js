/**
 * The rule every card that asks first keeps (business/FINDING-FORMS-PLAN.md, "The rule for every
 * question that picks forms"). scripts/build-catalog.js stops on any problem this finds, so no page can
 * lead somewhere without a reason. Each answer in data/choosers.json is exactly one of:
 *   next    the next question;
 *   form    one form, with "why": the court's own words that make it that form, printed on one of
 *           the card's forms or its information sheet ("DV-120-INFO");
 *   choose  where the law leaves the choice: the forms side by side, each in its own words ("why"),
 *           plus a line of ours ("approved") only if an attorney approves one;
 *   none    not on FormStar yet, or no form for it ("text", and "title" when "FormStar doesn't have this
 *           form yet" isn't so); the page adds the free self-help link.
 * scripts/check-chooser-quotes.js checks that every quote is printed on its form.
 * Every question has "notSure". Every form a card shows ("shownIn") is reachable, and only those.
 *
 *   const { checkChoosers } = require('./check-choosers');
 *   checkChoosers(choosers, catalog)  // -> [] or a list of problems, one sentence each
 *
 * Test: website/tests/choosers.test.js.
 */
function checkChoosers(choosers, catalog) {
  const problems = [];
  const allForms = (catalog.categories || []).flatMap((c) => c.forms || []);
  Object.entries(choosers || {}).filter(([k]) => !k.startsWith('_')).forEach(([id, ch]) => {
    const fail = (msg) => problems.push(`data/choosers.json "${id}": ${msg}`);
    const card = allForms.find((f) => f.id === ch.card);
    if (!card) return fail(`card "${ch.card}" isn't in the catalog`);
    if (card.chooser !== id) fail(`catalog card "${card.id}" has chooser "${card.chooser}", not "${id}"`);
    if (!/^[a-z0-9-]+\.html$/.test(ch.page || '')) return fail('needs a "page" like name.html');
    if (card.url !== `/Pages/${ch.page}`) fail(`card "${card.id}" must start at /Pages/${ch.page}`);
    if (!ch.steps || !ch.steps[ch.first]) return fail(`first step "${ch.first}" is missing`);
    const members = allForms.filter((f) => f.shownIn === card.id).map((f) => f.id);
    // A quote comes from one of the card's forms, or its information sheet: the line that decides may be
    // printed on another of the card's forms (PLD-050's limits decide when it's PLD-C-010).
    const quotable = allForms.filter((f) => f.shownIn === card.id).flatMap((f) => String(f.code).split(/,\s*/)).flatMap((c) => [c, c + '-INFO']);
    const reached = new Set();
    const used = new Set();
    const walk = (stepId, trail) => {
      if (trail.includes(stepId)) return fail(`questions loop: ${trail.concat(stepId).join(' > ')}`);
      const st = ch.steps[stepId];
      if (!st) return fail(`"${trail[trail.length - 1]}" leads to a missing step "${stepId}"`);
      if (reached.has(stepId)) return undefined;
      reached.add(stepId);
      if (!st.question || !st.notSure) fail(`step "${stepId}" needs "question" and "notSure"`);
      if (!Array.isArray(st.answers) || st.answers.length < 2) return fail(`step "${stepId}" needs two answers or more`);
      st.answers.forEach((a, i) => {
        const where = `step "${stepId}" answer ${i + 1}`;
        const kinds = ['next', 'form', 'choose', 'none'].filter((k) => a[k] != null);
        if (!a.label || kinds.length !== 1) return fail(`${where} needs a label and exactly one of next, form, choose, none`);
        const formOk = (fid) => {
          const f = allForms.find((x) => x.id === fid);
          if (!f || f.status !== 'live' || !f.url) { fail(`${where}: "${fid}" isn't a live catalog form`); return null; }
          if (f.shownIn !== card.id) fail(`${where}: "${fid}" must say "shownIn": "${card.id}"`);
          used.add(fid);
          return f;
        };
        if (a.next) walk(a.next, trail.concat(stepId));
        if (a.form) {
          const f = formOk(a.form);
          if (!a.why || !a.why.quote || !a.why.form) fail(`${where}: a form needs "why": { form, quote }, in the form's own words`);
          else if (f && !quotable.includes(a.why.form)) fail(`${where}: "why" quotes ${a.why.form}, which isn't one of this card's forms (${quotable.filter((c) => !/-INFO$/.test(c)).join(', ')}) or their information sheets`);
        }
        if (a.choose) {
          if (!Array.isArray(a.choose) || a.choose.length < 2) fail(`${where}: "choose" needs two forms or more`);
          else a.choose.forEach((c) => {
            formOk(c.form);
            if (!c.why || !c.why.quote || !c.why.form) fail(`${where}: each choice needs "why": { form, quote }, in its form's own words`);
            // "approved": a line of our own beside the form's words, only once an attorney approves it.
            // The pilot has no attorney review (owner, December 1, 2026): each choice is its form's own words.
          });
        }
        if (a.none != null && !(a.none && a.none.text)) fail(`${where}: "none" needs "text"`);
        // A dead end's form is on another card (small claims audit, December 30, 2026: "My own claim" can't be appealed, but
        // SC-108 can fix a wrong amount or the wrong law): live, but not one of this card's forms.
        if (a.none && a.none.form) {
          const f = allForms.find((x) => x.id === a.none.form);
          if (!f || f.status !== 'live' || !f.url) fail(`${where}: "none" names "${a.none.form}", which isn't a live catalog form`);
          else if (f.shownIn === card.id) fail(`${where}: "none" names "${a.none.form}", one of this card's own forms: lead to it with "form"`);
        }
        return undefined;
      });
      return undefined;
    };
    walk(ch.first, []);
    Object.keys(ch.steps).forEach((k) => { if (!reached.has(k)) fail(`step "${k}" can't be reached`); });
    members.forEach((m) => { if (!used.has(m)) fail(`"${m}" is shown through this card, but no answer leads to it`); });
    return undefined;
  });
  allForms.filter((f) => f.chooser && !(choosers || {})[f.chooser]).forEach((f) => {
    problems.push(`catalog card "${f.id}" names chooser "${f.chooser}", which data/choosers.json doesn't have`);
  });
  allForms.filter((f) => f.shownIn && !allForms.some((c) => c.id === f.shownIn && c.chooser)).forEach((f) => {
    problems.push(`catalog form "${f.id}" is shown in "${f.shownIn}", which isn't a card that asks first`);
  });
  return problems;
}
module.exports = { checkChoosers };
