import type { StudentAnswer } from '../../shared/education/contracts.v1';
import { normalizeAnswerText } from './normalize';
import type { AssessmentDefinition, MisconceptionMapping } from './types';

function matches(pattern: StudentAnswer, answer: StudentAnswer): boolean {
  if (pattern.kind !== answer.kind) return false;
  if (pattern.kind === 'choice' && answer.kind === 'choice') return pattern.optionId === answer.optionId;
  if (pattern.kind === 'text' && answer.kind === 'text') {
    return normalizeAnswerText(pattern.text) === normalizeAnswerText(answer.text);
  }
  return pattern.kind === 'arrangement' && answer.kind === 'arrangement'
    && pattern.itemIds.length === answer.itemIds.length
    && pattern.itemIds.every((id, position) => id === answer.itemIds[position]);
}

/** Only explicit, objective/rule-bound wrong-answer mappings can identify a misconception. */
export function supportedMisconception(definition: AssessmentDefinition,
  answer: StudentAnswer): MisconceptionMapping | undefined {
  return definition.misconceptions?.find((item) => item.objectiveId === definition.objectiveId
    && item.ruleVersion === definition.ruleVersion && matches(item.answer, answer));
}
