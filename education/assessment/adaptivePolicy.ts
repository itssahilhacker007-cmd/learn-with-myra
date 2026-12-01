import type { TeachingIntent } from '../../shared/education/contracts.v1';
import type { AdaptiveAction, EvaluationResult } from './types';

export interface AdaptiveInput {
  result: EvaluationResult;
  currentState: 'not_started' | 'in_progress' | 'practiced' | 'mastered';
  scoredAttempts: number;
  distinctCorrectQuestions: number;
  hasApprovedHint: boolean;
  hasApprovedActivity: boolean;
}

/** Advisory only. Authoritative progress comes from masteryPolicy, never this action. */
export function selectAdaptiveAction(input: AdaptiveInput): { action: AdaptiveAction; intent: TeachingIntent } {
  if (input.result.kind === 'invalid' || input.result.kind === 'uncertain') {
    return { action: 'request_clarification', intent: 'redirect' };
  }
  if (input.result.kind === 'incorrect') {
    if (input.result.misconceptionId) return { action: 'explain_misconception', intent: 'explain' };
    if (input.hasApprovedHint) return { action: 'provide_hint', intent: 'hint' };
    return { action: 'review_objective', intent: 'explain' };
  }
  if (input.currentState === 'mastered') return { action: 'continue_learning', intent: 'redirect' };
  if (input.scoredAttempts < 2) return { action: 'check_understanding', intent: 'check' };
  if (input.distinctCorrectQuestions < 3 && input.hasApprovedActivity) {
    return { action: 'offer_practice', intent: 'check' };
  }
  return { action: 'review_objective', intent: 'explain' };
}
