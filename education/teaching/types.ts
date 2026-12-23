import type {
  ActivityId, AssetId, ChapterId, ConceptId, Language, LearningSession,
  ObjectiveId, QuestionId, ReferenceId, TeachingIntent, TeachingResponse, TopicId, TurnId,
  VerifiedCurriculumReference,
} from '../../shared/education/contracts.v1';

export type TeachingStrategy =
  | 'new_concept' | 'simple_explanation' | 'everyday_example' | 'step_breakdown'
  | 'progressive_hint' | 'check_understanding' | 'misconception_correction'
  | 'review' | 'follow_up' | 'activity_suggestion';
export type TeachingPurpose = 'introduce' | 'explain' | 'example' | 'steps' | 'hint' | 'check' | 'review' | 'follow_up' | 'activity';

export interface TeachingRequest {
  /** This entire object is assembled and authorized by the backend, never taken as a student DTO. */
  purpose: TeachingPurpose;
  /** Private instruction-only context. Never a wire field or learner history. */
  guided?: { move: 'direct' | 'reason' | 'bounds' | 'recap' | 'predict' | 'meaning';
    currentMaterial?: string; previousExplanation?: string };
  conceptId?: ConceptId;
  objectiveId?: ObjectiveId;
  studentMessage: string;
  scope: 'in_scope' | 'off_topic' | 'unsafe';
}

export interface CurriculumSnippet {
  topicId: TopicId;
  objectiveIds: ObjectiveId[];
  text: string;
  reviewStatus: 'verified' | 'synthetic';
  referenceId?: ReferenceId;
}

export interface TeachingCandidate<Id extends string> {
  id: Id;
  topicId: TopicId;
  conceptId?: ConceptId;
  /** A catalog service has checked publication and rights before supplying this candidate. */
  approved: boolean;
}

export interface TeachingQuestionCandidate {
  questionId: QuestionId;
  topicId: TopicId;
  objectiveId: ObjectiveId;
  prompt: string;
  /** Backend curriculum service has approved this exact question wording. */
  approved: boolean;
}

export interface TeachingContext {
  session: LearningSession;
  turnId: TurnId;
  chapterId: ChapterId;
  requestedLanguage: Language;
  concepts: Array<{ conceptId: ConceptId; topicId: TopicId; objectiveIds: ObjectiveId[] }>;
  objectives: Array<{ objectiveId: ObjectiveId; topicId: TopicId }>;
  contentAvailability: 'verified' | 'synthetic' | 'unavailable';
  evidence: CurriculumSnippet[];
  verifiedRefs: VerifiedCurriculumReference[];
  assetCandidates: TeachingCandidate<AssetId>[];
  activityCandidates: TeachingCandidate<ActivityId>[];
  questionCandidates?: TeachingQuestionCandidate[];
  learning: {
    lastAnswer: 'correct' | 'incorrect' | 'unknown';
    hintsUsed: number;
    misconceptionCode?: string;
    difficulty: 1 | 2 | 3;
  };
  /** Protected assessment requests never call an unrestricted model. */
  assessment: { protected: boolean };
}

/** Only non-authoritative wording and candidate positions may come from the model. */
export interface ModelDraft {
  explanation: string;
  responseLanguage: Language;
  hintText?: string;
  questionCandidateIndex?: number;
  assetCandidateIndex?: number;
  activityCandidateIndex?: number;
}

export interface TeachingModel {
  generate(systemInstruction: string, userPayload: string, signal?: AbortSignal, schema?: Record<string, unknown>): Promise<string>;
}

export interface StrategyDecision { strategy: TeachingStrategy; intent: TeachingIntent; hintLevel?: 1 | 2 | 3 }
export type TeachingOutput = TeachingResponse;
