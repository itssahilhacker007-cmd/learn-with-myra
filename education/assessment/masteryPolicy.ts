import type { ObjectiveProgressState, QuestionId } from '../../shared/education/contracts.v1';

export interface ScoredEvidence {
  learnerId: string; objectiveId: string; curriculumDigest: string;
  assessmentRuleVersion: string; issueId: string; questionId: QuestionId; correct: boolean;
  /** Persisted sequence for history; the new answer is appended within the same write transaction. */
  sequence?: number;
}
export interface SyntheticMasteryConfig {
  policyVersion: string;
  assessmentRuleVersion: string;
  minimumDistinctCorrect: number;
  minimumScoredAttempts: number;
  minimumDistinctScored: number;
  minimumAccuracy: number;
}
export const SYNTHETIC_MASTERY_V2: Readonly<SyntheticMasteryConfig> = Object.freeze({
  policyVersion: 'synthetic-mastery-2', assessmentRuleVersion: 'synthetic-assessment-2',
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

/** The latest scored result per question supplies mastery evidence; raw attempts remain a separate statistic. */
export function deriveSyntheticMastery(input: {
  learnerId: string; objectiveId: string; curriculumDigest: string;
  currentState: ObjectiveProgressState; history: readonly ScoredEvidence[];
  next: ScoredEvidence; config?: SyntheticMasteryConfig;
}): MasteryDecision {
  const config = input.config ?? SYNTHETIC_MASTERY_V2;
  if (config.policyVersion !== SYNTHETIC_MASTERY_V2.policyVersion
    || config.assessmentRuleVersion !== SYNTHETIC_MASTERY_V2.assessmentRuleVersion
    || config.minimumDistinctCorrect !== SYNTHETIC_MASTERY_V2.minimumDistinctCorrect
    || config.minimumScoredAttempts !== SYNTHETIC_MASTERY_V2.minimumScoredAttempts
    || config.minimumDistinctScored !== SYNTHETIC_MASTERY_V2.minimumDistinctScored
    || config.minimumAccuracy !== SYNTHETIC_MASTERY_V2.minimumAccuracy
    || !['not_started', 'in_progress', 'practiced', 'mastered'].includes(input.currentState)) {
    throw new MasteryPolicyError();
  }
  const history = [...input.history].sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0));
  const all = [...history, input.next];
  const issueIds = new Set<string>();
  const sequences = new Set<number>();
  for (const item of all) {
    if (item.learnerId !== input.learnerId || item.objectiveId !== input.objectiveId
      || item.curriculumDigest !== input.curriculumDigest
      || item.assessmentRuleVersion !== config.assessmentRuleVersion
      || typeof item.issueId !== 'string' || !item.issueId.startsWith('issue:')
      || typeof item.questionId !== 'string' || !item.questionId.includes(':question:')
      || typeof item.correct !== 'boolean' || issueIds.has(item.issueId)) throw new MasteryPolicyError();
    issueIds.add(item.issueId);
  }
  if (input.next.sequence !== undefined) throw new MasteryPolicyError();
  for (const item of history) {
    if (!Number.isSafeInteger(item.sequence) || item.sequence! < 1
      || sequences.has(item.sequence!)) throw new MasteryPolicyError();
    sequences.add(item.sequence!);
  }
  const effective = new Map<QuestionId, boolean>();
  for (const item of all) effective.set(item.questionId, item.correct);
  const distinctScoredQuestions = effective.size;
  const distinctCorrectQuestions = [...effective.values()].filter(Boolean).length;
  const accuracy = distinctCorrectQuestions / distinctScoredQuestions;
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
