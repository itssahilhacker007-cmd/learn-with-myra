import type { StudentAnswer } from '../../shared/education/contracts.v1';
import { validAnswerForQuestion } from '../storage/questionRepo';
import { supportedMisconception } from './misconceptions';
import { normalizeAnswerText } from './normalize';
import type { AssessmentDefinition, AssessmentScope, EvaluationResult } from './types';

/** No model inference, fuzzy matching, translation, or learner-provided correctness. */
export function evaluateAnswer(definition: AssessmentDefinition, scope: AssessmentScope,
  answer: StudentAnswer): EvaluationResult {
  const delivery = definition.publicByLanguage[scope.selectedLanguage];
  if (!delivery || !validAnswerForQuestion(delivery, answer)) {
    return { kind: 'invalid', reason: 'malformed_answer' };
  }
  const protectedAnswer = definition.protectedAnswer;
  let correct = false;
  if (answer.kind === 'choice' && protectedAnswer.kind === 'choice') {
    correct = answer.optionId === protectedAnswer.correctOptionId;
  } else if (answer.kind === 'arrangement' && protectedAnswer.kind === 'arrangement') {
    correct = protectedAnswer.acceptedOrders.some((order) => order.length === answer.itemIds.length
      && order.every((id, position) => id === answer.itemIds[position]));
  } else if (answer.kind === 'text' && protectedAnswer.kind === 'text') {
    const normalized = normalizeAnswerText(answer.text);
    const variants = protectedAnswer.acceptedVariants[scope.selectedLanguage] ?? [];
    correct = variants.some((variant) => normalizeAnswerText(variant) === normalized);
    if (!correct && !supportedMisconception(definition, answer)) {
      return { kind: 'uncertain', reason: variants.length ? 'unsupported_text' : 'language_unavailable' };
    }
  } else return { kind: 'invalid', reason: 'malformed_answer' };
  if (correct) return { kind: 'correct', score: { earned: 1, possible: 1 } };
  return { kind: 'incorrect', score: { earned: 0, possible: 1 },
    ...(supportedMisconception(definition, answer)
      ? { misconceptionId: supportedMisconception(definition, answer)!.id } : {}) };
}
