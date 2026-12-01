import type { Language, StudentAnswer } from '../../shared/education/contracts.v1';
import { supportedMisconception } from './misconceptions';
import type { AssessmentDefinition, AssessmentLanguage, EvaluationResult } from './types';

function choose(text: Partial<Record<AssessmentLanguage, string>>, requested: Language):
  { text: string; language: AssessmentLanguage; fallback: boolean } {
  const first: AssessmentLanguage = requested === 'mr' ? 'mr' : 'en';
  const second: AssessmentLanguage = first === 'mr' ? 'en' : 'mr';
  const language = text[first] ? first : second;
  const value = text[language];
  if (!value) throw new Error('ASSESSMENT_FEEDBACK_UNAVAILABLE');
  return { text: value, language, fallback: requested !== language };
}

export function selectFeedback(definition: AssessmentDefinition, requestedLanguage: Language,
  result: EvaluationResult, answer: StudentAnswer, requestedHintLevel?: 1 | 2 | 3): {
  text: string; language: AssessmentLanguage; fallback: boolean;
  hint?: { level: 1 | 2 | 3; text: string };
} {
  const mapping = result.kind === 'incorrect' ? supportedMisconception(definition, answer) : undefined;
  const wording = mapping?.feedback ?? definition.feedback[result.kind];
  const selected = choose(wording, requestedLanguage);
  const approvedHint = requestedHintLevel === undefined ? undefined
    : definition.hints?.find((item) => item.level === requestedHintLevel);
  const hintText = approvedHint?.text[selected.language];
  return { ...selected, ...(approvedHint && hintText
    ? { hint: { level: approvedHint.level, text: hintText } } : {}) };
}
