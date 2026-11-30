import type { StrategyDecision, TeachingContext, TeachingRequest, TeachingStrategy } from './types';

const PURPOSE_STRATEGY: Record<TeachingRequest['purpose'], TeachingStrategy> = {
  introduce: 'new_concept', explain: 'simple_explanation', example: 'everyday_example',
  steps: 'step_breakdown', hint: 'progressive_hint', check: 'check_understanding',
  review: 'review', follow_up: 'follow_up', activity: 'activity_suggestion',
};

export function selectStrategy(context: TeachingContext, request: TeachingRequest): StrategyDecision {
  const strategy = request.purpose === 'hint' ? 'progressive_hint'
    : context.learning.lastAnswer === 'incorrect' && context.learning.misconceptionCode
      ? 'misconception_correction'
      : context.learning.lastAnswer === 'correct' && request.purpose === 'explain'
        ? 'follow_up'
        : PURPOSE_STRATEGY[request.purpose];
  const hintLevel = strategy === 'progressive_hint'
    ? Math.min(3, Math.max(1, Math.floor(context.learning.hintsUsed) + 1)) as 1 | 2 | 3
    : undefined;
  const intent = strategy === 'progressive_hint' ? 'hint'
    : strategy === 'check_understanding' || strategy === 'follow_up' ? 'check'
      : 'explain';
  return { strategy, intent, hintLevel };
}
