import assert from 'node:assert/strict';
import test from 'node:test';
import { deriveSyntheticMastery, engagementState, SYNTHETIC_MASTERY_V2,
  type ScoredEvidence } from '../../education/assessment/masteryPolicy';

const learnerId = 'learner:fictional-a';
const objectiveId = 'demo:objective:describe-light';
const curriculumDigest = 'a'.repeat(64);
function evidence(n: number, correct: boolean, question = `demo:question:q${n}`): ScoredEvidence {
  return { learnerId, objectiveId, curriculumDigest,
    assessmentRuleVersion: SYNTHETIC_MASTERY_V2.assessmentRuleVersion,
    issueId: `issue:fictional-${n}`, questionId: question as ScoredEvidence['questionId'], correct,
    sequence: n };
}
function decide(history: ScoredEvidence[], next: ScoredEvidence,
  currentState: 'not_started' | 'in_progress' | 'practiced' | 'mastered' = 'not_started') {
  return deriveSyntheticMastery({ learnerId, objectiveId, curriculumDigest, currentState, history,
    next: { ...next, sequence: undefined } });
}

test('synthetic progress is monotonic and mastery requires five distinct scored questions', () => {
  assert.equal(engagementState('not_started'), 'in_progress');
  assert.equal(engagementState('mastered'), 'mastered');
  assert.equal(decide([], evidence(1, true)).nextState, 'practiced');
  assert.equal(decide([], evidence(1, false)).nextState, 'in_progress');
  assert.equal(decide([evidence(1, true), evidence(2, true)], evidence(3, true), 'practiced').nextState,
    'practiced');
  const enough = decide([evidence(1, true), evidence(2, true), evidence(3, true), evidence(4, true)],
    evidence(5, false), 'practiced');
  assert.equal(enough.accuracy, 0.8); assert.equal(enough.nextState, 'mastered');
  assert.equal(decide([evidence(1, true), evidence(2, true), evidence(3, true), evidence(4, false)],
    evidence(5, false), 'practiced').nextState, 'practiced');
  assert.equal(decide([evidence(1, true), evidence(2, true), evidence(3, true), evidence(4, true)],
    evidence(5, false), 'mastered').nextState, 'mastered');
});

test('repeated easy answers cannot raise effective accuracy or establish mastery', () => {
  const firstFive = [true, true, true, false, false].map((correct, i) => evidence(i + 1, correct));
  const initial = decide(firstFive.slice(0, 4), firstFive[4], 'practiced');
  assert.equal(initial.accuracy, 0.6);
  const repeats = Array.from({ length: 50 }, (_, i) => evidence(i + 6, true, 'demo:question:q1'));
  const later = decide([...firstFive, ...repeats.slice(0, -1)], repeats.at(-1)!, 'practiced');
  assert.equal(later.scoredAttempts, 55);
  assert.equal(later.distinctScoredQuestions, 5);
  assert.equal(later.distinctCorrectQuestions, 3);
  assert.equal(later.accuracy, 0.6);
  assert.equal(later.nextState, 'practiced');
  assert.throws(() => decide([evidence(1, true)], evidence(1, true)), /INVALID_MASTERY_EVIDENCE/);
});

test('latest persisted sequence wins, including matching timestamps and a later correction', () => {
  const firstFive = [true, true, true, false, false].map((correct, i) => evidence(i + 1, correct));
  const wrongRepeats = Array.from({ length: 20 }, (_, i) => evidence(i + 6, false, 'demo:question:q4'));
  assert.equal(decide([...firstFive, ...wrongRepeats.slice(0, -1)], wrongRepeats.at(-1)!,
    'practiced').accuracy, 0.6);
  const corrected = evidence(26, true, 'demo:question:q4');
  const history = [...firstFive, ...wrongRepeats];
  assert.equal(decide(history.reverse(), corrected, 'practiced').accuracy, 0.8);
  assert.equal(decide(history, corrected, 'practiced').nextState, 'mastered');
  const laterWrong = evidence(27, false, 'demo:question:q4');
  assert.equal(decide([...history, corrected], laterWrong, 'practiced').accuracy, 0.6);
  assert.equal(decide([...history, corrected], laterWrong, 'practiced').nextState, 'practiced');
  assert.equal(decide([...history, corrected], laterWrong, 'mastered').nextState, 'mastered');
  assert.throws(() => decide([{ ...firstFive[0], sequence: undefined }], evidence(28, true)),
    /INVALID_MASTERY_EVIDENCE/);
});

test('foreign learner, objective, curriculum and incompatible rule evidence fail closed', () => {
  const base = evidence(1, true); const next = evidence(2, true);
  assert.throws(() => decide([{ ...base, learnerId: 'learner:fictional-b' }], next), /INVALID_MASTERY_EVIDENCE/);
  assert.throws(() => decide([{ ...base, objectiveId: 'demo:objective:other' }], next), /INVALID_MASTERY_EVIDENCE/);
  assert.throws(() => decide([{ ...base, curriculumDigest: 'b'.repeat(64) }], next), /INVALID_MASTERY_EVIDENCE/);
  assert.throws(() => decide([{ ...base, assessmentRuleVersion: 'synthetic-assessment-1' }], next),
    /INVALID_MASTERY_EVIDENCE/);
  assert.throws(() => deriveSyntheticMastery({ learnerId, objectiveId, curriculumDigest,
    currentState: 'practiced', history: [], next: { ...next, sequence: undefined },
    config: { ...SYNTHETIC_MASTERY_V2, minimumAccuracy: Number.NaN } }), /INVALID_MASTERY_EVIDENCE/);
  assert.throws(() => deriveSyntheticMastery({ learnerId, objectiveId, curriculumDigest,
    currentState: 'practiced', history: [], next: { ...next, sequence: undefined },
    config: { ...SYNTHETIC_MASTERY_V2, minimumAccuracy: 0.9 } }), /INVALID_MASTERY_EVIDENCE/);
  assert.throws(() => deriveSyntheticMastery({ learnerId, objectiveId, curriculumDigest,
    currentState: 'practiced', history: [], next: { ...next, sequence: undefined },
    config: { ...SYNTHETIC_MASTERY_V2, policyVersion: 'synthetic-mastery-1',
      assessmentRuleVersion: 'synthetic-assessment-1' } }), /INVALID_MASTERY_EVIDENCE/);
});
