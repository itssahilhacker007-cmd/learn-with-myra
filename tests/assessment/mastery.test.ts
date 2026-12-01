import assert from 'node:assert/strict';
import test from 'node:test';
import { deriveSyntheticMastery, engagementState, SYNTHETIC_MASTERY_V1,
  type ScoredEvidence } from '../../education/assessment/masteryPolicy';

const learnerId = 'learner:fictional-a';
const objectiveId = 'demo:objective:describe-light';
const curriculumDigest = 'a'.repeat(64);
function evidence(n: number, correct: boolean, question = `demo:question:q${n}`): ScoredEvidence {
  return { learnerId, objectiveId, curriculumDigest,
    assessmentRuleVersion: SYNTHETIC_MASTERY_V1.assessmentRuleVersion,
    issueId: `issue:fictional-${n}`, questionId: question as ScoredEvidence['questionId'], correct };
}
function decide(history: ScoredEvidence[], next: ScoredEvidence,
  currentState: 'not_started' | 'in_progress' | 'practiced' | 'mastered' = 'not_started') {
  return deriveSyntheticMastery({ learnerId, objectiveId, curriculumDigest, currentState, history, next });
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

test('repeat attempts affect accuracy but cannot inflate distinct evidence or count duplicate issues', () => {
  const repeated = decide([evidence(1, true), evidence(2, true), evidence(3, true), evidence(4, true, 'demo:question:q1')],
    evidence(5, true, 'demo:question:q2'), 'practiced');
  assert.equal(repeated.scoredAttempts, 5);
  assert.equal(repeated.distinctScoredQuestions, 3);
  assert.equal(repeated.nextState, 'practiced');
  assert.throws(() => decide([evidence(1, true)], evidence(1, true)), /INVALID_MASTERY_EVIDENCE/);
});

test('foreign learner, curriculum and incompatible rule evidence fail closed', () => {
  const base = evidence(1, true); const next = evidence(2, true);
  assert.throws(() => decide([{ ...base, learnerId: 'learner:fictional-b' }], next), /INVALID_MASTERY_EVIDENCE/);
  assert.throws(() => decide([{ ...base, curriculumDigest: 'b'.repeat(64) }], next), /INVALID_MASTERY_EVIDENCE/);
  assert.throws(() => decide([{ ...base, assessmentRuleVersion: 'synthetic-assessment-2' }], next),
    /INVALID_MASTERY_EVIDENCE/);
  assert.throws(() => deriveSyntheticMastery({ learnerId, objectiveId, curriculumDigest,
    currentState: 'practiced', history: [], next,
    config: { ...SYNTHETIC_MASTERY_V1, minimumAccuracy: Number.NaN } }), /INVALID_MASTERY_EVIDENCE/);
});
