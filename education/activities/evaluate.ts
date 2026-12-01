import type { CompleteActivityRequest, QuestionId } from '../../shared/education/contracts.v1';
import { evaluateAnswer } from '../assessment/evaluate';
import { validAnswerForQuestion } from '../storage/questionRepo';
import type { EducationalActivityCatalog } from './catalog';
import { EducationalActivityError } from './catalog';

export interface ActivityDecision {
  completion: 'complete' | 'incomplete';
  feedback: string;
  remainingQuestionIds: QuestionId[];
  score?: { earned: number; possible: number };
}

/** Pure deterministic scoring. No progress, mastery, inference, or caller-provided score. */
export function evaluateActivity(catalog: EducationalActivityCatalog,
  activityId: Parameters<EducationalActivityCatalog['get']>[0],
  language: 'en' | 'mr' | 'mixed', request: CompleteActivityRequest): ActivityDecision {
  const definition = catalog.get(activityId);
  const allowed = new Set(definition.questionIds);
  if (!Array.isArray(request.responses) || request.responses.length > definition.questionIds.length
    || new Set(request.responses.map((item) => item.questionId)).size !== request.responses.length
    || request.responses.some((item) => !allowed.has(item.questionId))) {
    throw new EducationalActivityError('INVALID_ACTIVITY');
  }
  const answered = new Set(request.responses.map((item) => item.questionId));
  const remaining = definition.questionIds.filter((id) => !answered.has(id));
  let earned = 0;
  for (const response of request.responses) {
    const publicQuestion = catalog.assessment.publicQuestion(response.questionId, language);
    if (!validAnswerForQuestion(publicQuestion, response.answer)) throw new EducationalActivityError('INVALID_ACTIVITY');
    if (request.completion === 'incomplete') continue;
    const protectedQuestion = catalog.question(response.questionId);
    const result = evaluateAnswer(protectedQuestion, catalog.assessment.scope(protectedQuestion, language), response.answer);
    if (result.kind === 'uncertain') throw new EducationalActivityError('UNCERTAIN_ACTIVITY');
    if (result.kind === 'invalid') throw new EducationalActivityError('INVALID_ACTIVITY');
    if (result.kind === 'correct') earned++;
  }
  if (request.completion === 'incomplete') return { completion: 'incomplete',
    feedback: 'Fictional activity ended before completion.', remainingQuestionIds: remaining };
  if (remaining.length) throw new EducationalActivityError('INVALID_ACTIVITY');
  return { completion: 'complete', feedback: 'Fictional activity response recorded.',
    remainingQuestionIds: [], score: { earned, possible: definition.questionIds.length } };
}
