import assert from 'node:assert/strict';
import test from 'node:test';
import { AssessmentCatalog } from '../../education/assessment/catalog';
import { selectAdaptiveAction } from '../../education/assessment/adaptivePolicy';
import { evaluateAnswer } from '../../education/assessment/evaluate';
import { selectFeedback } from '../../education/assessment/feedback';
import { normalizeAnswerText } from '../../education/assessment/normalize';
import { syntheticAssessmentCatalog, syntheticAssessmentDefinitions } from '../../fixtures/education/assessment.synthetic';
import { syntheticCurriculumIndex } from '../../fixtures/education/storage.synthetic';

test('synthetic catalog validates scope, rule, accepted answers and public answer isolation', () => {
  const index = syntheticCurriculumIndex();
  const definitions = syntheticAssessmentDefinitions(index);
  const catalog = syntheticAssessmentCatalog(index);
  const publicQuestion = catalog.publicQuestion('demo:question:lamp-a', 'en');
  assert.equal(publicQuestion.answerKind, 'choice');
  assert.equal('protectedAnswer' in publicQuestion, false);
  assert.equal('misconceptions' in publicQuestion, false);
  assert.doesNotMatch(JSON.stringify(publicQuestion), /correctOptionId|synthetic-facing-side-confusion/);
  const invalid = (change: (items: typeof definitions) => void) => {
    const copy = structuredClone(definitions); change(copy);
    assert.throws(() => AssessmentCatalog.synthetic(index, copy), /INVALID_DEFINITION/);
  };
  invalid((items) => { items[0].objectiveId = 'demo:objective:order-cards'; });
  invalid((items) => { items[0].ruleVersion = 'bad rule'; });
  invalid((items) => { items[0].reviewStatus = 'verified' as 'synthetic'; });
  invalid((items) => { items[0].publicationStatus = 'approved' as 'synthetic_only'; });
  invalid((items) => { Object.assign(items[0], { unexpectedScoringField: 'private' }); });
  invalid((items) => { items[0].protectedAnswer = { kind: 'text', acceptedVariants: {} }; });
  invalid((items) => { items[0].publicByLanguage.en!.answerKind = 'unsupported' as 'choice'; });
  invalid((items) => { const delivery = items[0].publicByLanguage.en!;
    if (delivery.answerKind === 'choice') delivery.options[1].optionId = delivery.options[0].optionId; });
  invalid((items) => { items[0].feedback.correct.en = 'The correct option is marked-side.'; });
  invalid((items) => { items[0].misconceptions![0].answer = { kind: 'choice', optionId: 'marked-side' }; });
});

test('every supplied localized feedback, misconception and hint is independently bounded', () => {
  const index = syntheticCurriculumIndex();
  const definitions = syntheticAssessmentDefinitions(index);
  const valid = (change: (items: typeof definitions) => void) => {
    const copy = structuredClone(definitions); change(copy);
    return AssessmentCatalog.synthetic(index, copy);
  };
  const invalid = (change: (items: typeof definitions) => void) => {
    assert.throws(() => valid(change), /INVALID_DEFINITION/);
  };
  assert.ok(valid(() => {}));
  const fallback = valid((items) => { delete items[0].feedback.correct.mr; });
  const definition = fallback.get('demo:question:lamp-a');
  const selected = selectFeedback(definition, 'mr', { kind: 'correct', score: { earned: 1, possible: 1 } },
    { kind: 'choice', optionId: 'marked-side' });
  assert.equal(selected.language, 'en'); assert.equal(selected.fallback, true);
  invalid((items) => { items[0].feedback.correct.mr = 'x'.repeat(501); });
  invalid((items) => { items[0].feedback.correct.mr = 42 as never; });
  invalid((items) => { items[0].feedback.correct.en = 'x'.repeat(501); });
  invalid((items) => { items[0].feedback.correct.en = [] as never; });
  invalid((items) => { items[0].feedback.uncertain = {} as never; });
  invalid((items) => { items[0].feedback.invalid = 'text' as never; });
  invalid((items) => { items[0].feedback.correct.mr = '  '; });
  invalid((items) => { Object.assign(items[0].feedback.correct, { hi: 'unsupported' }); });
  invalid((items) => { items[0].misconceptions![0].feedback.mr = 'x'.repeat(501); });
  invalid((items) => { items[0].hints![0].text.mr = 7 as never; });
  invalid((items) => { items[0].feedback.correct.en = 'The correct option is marked-side.'; });
  assert.ok(valid((items) => { items[0].feedback.correct.en = 'x'.repeat(500); }));
});

test('choice, text and arrangement evaluation is exact and conservative', () => {
  const catalog = syntheticAssessmentCatalog();
  const choice = catalog.get('demo:question:lamp-a'); const en = catalog.scope(choice, 'en');
  assert.deepEqual(evaluateAnswer(choice, en, { kind: 'choice', optionId: 'marked-side' }),
    { kind: 'correct', score: { earned: 1, possible: 1 } });
  const wrong = evaluateAnswer(choice, en, { kind: 'choice', optionId: 'far-side' });
  assert.equal(wrong.kind, 'incorrect');
  assert.deepEqual(wrong.kind === 'incorrect' && wrong.score, { earned: 0, possible: 1 });
  assert.equal(wrong.kind === 'incorrect' && wrong.misconceptionId, 'synthetic-facing-side-confusion');
  assert.equal(evaluateAnswer(choice, en, { kind: 'choice', optionId: 'unknown' }).kind, 'invalid');
  const text = catalog.get('demo:question:lamp-text');
  assert.equal(evaluateAnswer(text, catalog.scope(text, 'en'), { kind: 'text', text: '  THE   marked side.  ' }).kind,
    'correct');
  assert.equal(evaluateAnswer(text, catalog.scope(text, 'mr'), { kind: 'text', text: 'चिन्हांकित बाजू।' }).kind,
    'correct');
  assert.equal(evaluateAnswer(text, catalog.scope(text, 'en'), { kind: 'text', text: 'far side' }).kind,
    'incorrect');
  assert.equal(evaluateAnswer(text, catalog.scope(text, 'en'), { kind: 'text', text: 'a different idea' }).kind,
    'uncertain');
  assert.notEqual(normalizeAnswerText('not 5 km'), normalizeAnswerText('5 km'));
  assert.notEqual(normalizeAnswerText('5 km'), normalizeAnswerText('5 m'));
  assert.notEqual(normalizeAnswerText('-5'), normalizeAnswerText('5'));
  const numeric = structuredClone(text);
  numeric.protectedAnswer = { kind: 'text', acceptedVariants: { en: ['5 km'] } };
  assert.equal(evaluateAnswer(numeric, en, { kind: 'text', text: '5 km.' }).kind, 'correct');
  assert.equal(evaluateAnswer(numeric, en, { kind: 'text', text: 'not 5 km' }).kind, 'uncertain');
  assert.equal(evaluateAnswer(numeric, en, { kind: 'text', text: '5 m' }).kind, 'uncertain');
  const order = catalog.get('demo:question:lamp-order'); const orderScope = catalog.scope(order, 'en');
  assert.equal(evaluateAnswer(order, orderScope, { kind: 'arrangement', itemIds: ['look', 'name'] }).kind, 'correct');
  assert.equal(evaluateAnswer(order, orderScope, { kind: 'arrangement', itemIds: ['name', 'look'] }).kind, 'incorrect');
  for (const itemIds of [['look'], ['look', 'look'], ['look', 'unexpected']]) {
    assert.equal(evaluateAnswer(order, orderScope, { kind: 'arrangement', itemIds }).kind, 'invalid');
  }
});

test('feedback and adaptive actions use approved wording with honest fallback', () => {
  const catalog = syntheticAssessmentCatalog();
  const definition = catalog.get('demo:question:lamp-a');
  const wrongAnswer = { kind: 'choice' as const, optionId: 'far-side' };
  const wrong = evaluateAnswer(definition, catalog.scope(definition, 'en'), wrongAnswer);
  const mapped = selectFeedback(definition, 'en', wrong, wrongAnswer, 2);
  assert.equal(mapped.text, definition.hints![1].text.en);
  assert.equal(mapped.hint?.text, mapped.text);
  assert.equal(mapped.hint?.level, 2);
  for (const level of [1, 2, 3] as const) {
    assert.equal(selectFeedback(definition, 'en', wrong, wrongAnswer, level).hint?.level, level);
  }
  assert.doesNotMatch(JSON.stringify(mapped), /marked-side/);
  const action = selectAdaptiveAction({ result: wrong, currentState: 'not_started', scoredAttempts: 0,
    distinctCorrectQuestions: 0, hasApprovedHint: true, hasApprovedActivity: false });
  assert.equal(action.action, 'explain_misconception');
  assert.equal(selectAdaptiveAction({ result: { kind: 'correct', score: { earned: 1, possible: 1 } },
    currentState: 'practiced', scoredAttempts: 2, distinctCorrectQuestions: 2,
    hasApprovedHint: true, hasApprovedActivity: true }).action, 'offer_practice');
  const generic = structuredClone(definition); generic.misconceptions = [];
  assert.match(selectFeedback(generic, 'en', { kind: 'incorrect', score: { earned: 0, possible: 1 } },
    wrongAnswer).text, /Try the model/);
  assert.equal(selectAdaptiveAction({ result: { kind: 'uncertain', reason: 'unsupported_text' },
    currentState: 'not_started', scoredAttempts: 0, distinctCorrectQuestions: 0,
    hasApprovedHint: true, hasApprovedActivity: false }).action, 'request_clarification');
  assert.equal(selectAdaptiveAction({ result: { kind: 'incorrect', score: { earned: 0, possible: 1 } },
    currentState: 'not_started', scoredAttempts: 0, distinctCorrectQuestions: 0,
    hasApprovedHint: false, hasApprovedActivity: false }).action, 'review_objective');
  const fallback = structuredClone(definition); fallback.feedback.correct.mr = undefined;
  const delivered = selectFeedback(fallback, 'mr', { kind: 'correct', score: { earned: 1, possible: 1 } },
    { kind: 'choice', optionId: 'marked-side' });
  assert.equal(delivered.language, 'en'); assert.equal(delivered.fallback, true);
});

test('approved hints use exact requested or fallback wording with honest language metadata', () => {
  const index = syntheticCurriculumIndex();
  const original = syntheticAssessmentDefinitions(index);
  const make = (change: (items: typeof original) => void) => {
    const definitions = structuredClone(original); change(definitions);
    return AssessmentCatalog.synthetic(index, definitions).get('demo:question:lamp-order');
  };
  const wrong = { kind: 'arrangement' as const, itemIds: ['name', 'look'] };
  const result = { kind: 'incorrect' as const, score: { earned: 0 as const, possible: 1 as const } };
  const select = (definition: ReturnType<typeof make>, language: 'en' | 'mr' | 'mixed', level: 1 | 2 | 3) =>
    selectFeedback(definition, language, result, wrong, level);
  const full = make(() => {});
  const marathi = select(full, 'mr', 2);
  assert.equal(marathi.text, full.hints![1].text.mr);
  assert.deepEqual(marathi.hint, { level: 2, text: full.hints![1].text.mr });
  assert.equal(marathi.language, 'mr'); assert.equal(marathi.fallback, false);
  const englishOnly = make((items) => { delete items[4].hints![1].text.mr; });
  const mrFallback = select(englishOnly, 'mr', 2);
  assert.equal(mrFallback.text, englishOnly.hints![1].text.en);
  assert.equal(mrFallback.hint?.level, 2);
  assert.equal(mrFallback.language, 'en'); assert.equal(mrFallback.fallback, true);
  const marathiOnly = make((items) => { delete items[4].hints![2].text.en; });
  const enFallback = select(marathiOnly, 'en', 3);
  assert.equal(enFallback.text, marathiOnly.hints![2].text.mr);
  assert.equal(enFallback.language, 'mr'); assert.equal(enFallback.fallback, true);
  const mixed = select(full, 'mixed', 1);
  assert.equal(mixed.text, full.hints![0].text.en);
  assert.equal(mixed.language, 'en'); assert.equal(mixed.fallback, true);
  const mixedFallback = select(marathiOnly, 'mixed', 3);
  assert.equal(mixedFallback.text, marathiOnly.hints![2].text.mr);
  assert.equal(mixedFallback.language, 'mr'); assert.equal(mixedFallback.fallback, true);
  assert.doesNotMatch(JSON.stringify(mrFallback), /marked-side|correctOptionId/);
});
