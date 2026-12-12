/**
 * How many steps a filing checklist may hold (used by scripts/check-guides.js and tools/tests/intro-pages.test.js).
 *
 * 6-12 steps a person gets. A step that follows the person's answers (its "if" has "answer", "answerNot" or
 * "answerAny"; December 10, 2026) is one of several only some people get, so a checklist may hold up to 30 in all,
 * with no more than 12 that everyone gets. The saved scenarios (tools/scenarios/) read what each person really gets.
 * December 11, 2026: the intro-pages test still wanted 6-12 in all and failed the adoption's 30-step checklist,
 * which check-guides passed; both now read the rule from here.
 */
function stepCountProblem(steps) {
  const list = Array.isArray(steps) ? steps : [];
  const forAll = list.filter((x) => !(x && x.if)).length;
  const answers = list.some((x) => x && x.if && (x.if.answer || x.if.answerNot || x.if.answerAny));
  if (list.length < 6 || list.length > (answers ? 30 : 12) || forAll > 12) {
    return list.length + ' steps, ' + forAll + ' for everyone (wants 6-12' + (answers ? ', or up to 30 that follow the answers' : '') + ')';
  }
  return null;
}

module.exports = { stepCountProblem };
