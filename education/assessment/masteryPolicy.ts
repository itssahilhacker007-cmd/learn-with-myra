import type { ObjectiveProgressState, QuestionId } from '../../shared/education/contracts.v1';

export interface ScoredEvidence {
  learnerId: string; objectiveId: string; curriculumDigest: string;
  assessmentRuleVersion: string; issueId: string; questionId: QuestionId; correct: boolean;
}
export interface SyntheticMasteryConfig {
  policyVersion: string;
  assessmentRuleVersion: string;
  minimumDistinctCorrect: number;
  minimumScoredAttempts: number;
  minimumDistinctScored: number;
  minimumAccuracy: number;
}
export const SYNTHETIC_MASTERY_V1: Readonly<SyntheticMasteryConfig> = Object.freeze({
  policyVersion: 'synthetic-mastery-1', assessmentRuleVersion: 'synthetic-assessment-1',
  minimumDistinctCorrect: 3, minimumScoredAttempts: 5,
  minimumDistinctScored: 5, minimumAccuracy: 0.8,
});

export class MasteryPolicyError extends Error {
  constructor() { super('INVALID_MASTERY_EVIDENCE'); }
}
export interface MasteryDecision {
  nextState: ObjectiveProgressState;
  scoredAttempts: number;
  distinctScoredQuestions: number;
  distinctCorrectQuestions: number;
  accuracy: number;
  policyVersion: string;
}

/** Repeat attempts count in accuracy, but cannot satisfy distinct-question thresholds. */
export function deriveSyntheticMastery(input: {
  learnerId: string; objectiveId: string; curriculumDigest: string;
  currentState: ObjectiveProgressState; history: readonly ScoredEvidence[];
  next: ScoredEvidence; config?: SyntheticMasteryConfig;
}): MasteryDecision {
  const config = input.config ?? SYNTHETIC_MASTERY_V1;
  const policy = /^synthetic-mastery-([1-9][0-9]*)$/.exec(config.policyVersion);
  if (!policy || config.assessmentRuleVersion !== `synthetic-assessment-${policy[1]}`
    || !Number.isSafeInteger(config.minimumDistinctCorrect) || config.minimumDistinctCorrect < 3
    || !Number.isSafeInteger(config.minimumScoredAttempts) || config.minimumScoredAttempts < 5
    || !Number.isSafeInteger(config.minimumDistinctScored) || config.minimumDistinctScored < 5
    || !Number.isFinite(config.minimumAccuracy)
    || config.minimumAccuracy < 0.8 || config.minimumAccuracy > 1
    || !['not_started', 'in_progress', 'practiced', 'mastered'].includes(input.currentState)) {
    throw new MasteryPolicyError();
  }
  const all = [...input.history, input.next];
  const issueIds = new Set<string>();
  for (const item of all) {
    if (item.learnerId !== input.learnerId || item.objectiveId !== input.objectiveId
      || item.curriculumDigest !== input.curriculumDigest
      || item.assessmentRuleVersion !== config.assessmentRuleVersion
      || typeof item.issueId !== 'string' || !item.issueId.startsWith('issue:')
      || typeof item.questionId !== 'string' || !item.questionId.includes(':question:')
      || typeof item.correct !== 'boolean' || issueIds.has(item.issueId)) throw new MasteryPolicyError();
    issueIds.add(item.issueId);
  }
  const correct = all.filter((item) => item.correct);
  const distinctScoredQuestions = new Set(all.map((item) => item.questionId)).size;
  const distinctCorrectQuestions = new Set(correct.map((item) => item.questionId)).size;
  const accuracy = correct.length / all.length;
  let nextState: ObjectiveProgressState = input.currentState;
  if (nextState !== 'mastered') {
    if (all.length >= config.minimumScoredAttempts
      && distinctScoredQuestions >= config.minimumDistinctScored
      && distinctCorrectQuestions >= config.minimumDistinctCorrect
      && accuracy >= config.minimumAccuracy) nextState = 'mastered';
    else if (input.next.correct) nextState = 'practiced';
    else if (nextState === 'not_started') nextState = 'in_progress';
  }
  return { nextState, scoredAttempts: all.length, distinctScoredQuestions,
    distinctCorrectQuestions, accuracy, policyVersion: config.policyVersion };
}

export function engagementState(currentState: ObjectiveProgressState): ObjectiveProgressState {
  return currentState === 'not_started' ? 'in_progress' : currentState;
}
