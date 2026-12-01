import type { ChapterId, Language, ObjectiveId, QuestionDelivery, QuestionId, StudentAnswer,
  SubjectId, TopicId } from '../../shared/education/contracts.v1';

export type AssessmentLanguage = 'en' | 'mr';
export type LocalizedText = Partial<Record<AssessmentLanguage, string>>;
export type ProtectedAnswer =
  | { kind: 'choice'; correctOptionId: string }
  | { kind: 'text'; acceptedVariants: Partial<Record<AssessmentLanguage, string[]>> }
  | { kind: 'arrangement'; acceptedOrders: string[][] };

export interface MisconceptionMapping {
  id: string;
  objectiveId: ObjectiveId;
  ruleVersion: string;
  answer: StudentAnswer;
  feedback: LocalizedText;
}

/** Backend-only synthetic definition. Protected fields never enter QuestionDelivery. */
export interface AssessmentDefinition {
  schemaVersion: 1;
  questionId: QuestionId;
  subjectId: SubjectId;
  chapterId: ChapterId;
  topicId: TopicId;
  objectiveId: ObjectiveId;
  curriculum: { packageId: string; contentVersion: string; digest: string; publicationId: string };
  ruleVersion: string;
  reviewStatus: 'synthetic';
  publicationStatus: 'synthetic_only';
  availableLanguages: AssessmentLanguage[];
  publicByLanguage: Partial<Record<AssessmentLanguage, QuestionDelivery>>;
  protectedAnswer: ProtectedAnswer;
  misconceptions?: MisconceptionMapping[];
  feedback: { correct: LocalizedText; incorrect: LocalizedText;
    uncertain: LocalizedText; invalid: LocalizedText };
  hints?: Array<{ level: 1 | 2 | 3; text: LocalizedText }>;
}

export type EvaluationResult =
  | { kind: 'correct'; score: { earned: 1; possible: 1 } }
  | { kind: 'incorrect'; score: { earned: 0; possible: 1 }; misconceptionId?: string }
  | { kind: 'uncertain'; reason: 'unsupported_text' | 'language_unavailable' }
  | { kind: 'invalid'; reason: 'malformed_answer' };

export type AdaptiveAction = 'explain_concept' | 'explain_misconception' | 'provide_hint'
  | 'request_clarification' | 'offer_practice' | 'review_objective'
  | 'check_understanding' | 'continue_learning';

export interface AssessmentDecision {
  evaluation: EvaluationResult;
  action: AdaptiveAction;
  teachingIntent: 'explain' | 'hint' | 'check' | 'redirect';
  feedback: string;
  feedbackLanguage: AssessmentLanguage;
  languageFallback: boolean;
  hint?: { level: 1 | 2 | 3; text: string };
}

export interface AssessmentScope {
  requestedLanguage: Language;
  selectedLanguage: AssessmentLanguage;
  languageFallback: boolean;
}
