/** Proposed educational API v1 data contracts. No routes or runtime validation live here. */
export type CatalogKind =
  | 'subject' | 'chapter' | 'topic' | 'concept' | 'objective' | 'lesson'
  | 'activity' | 'game' | 'question' | 'video' | 'scene' | 'animation'
  | 'asset' | 'rendition' | 'reference';
export type CatalogId<K extends CatalogKind> = `${string}:${K}:${string}`;
export type SubjectId = CatalogId<'subject'>;
export type ChapterId = CatalogId<'chapter'>;
export type TopicId = CatalogId<'topic'>;
export type ConceptId = CatalogId<'concept'>;
export type ObjectiveId = CatalogId<'objective'>;
export type LessonId = CatalogId<'lesson'>;
export type ActivityId = CatalogId<'activity'>;
export type GameId = CatalogId<'game'>;
export type QuestionId = CatalogId<'question'>;
/** Backend-issued identity of one assessment question instance. */
export type QuestionIssueId = `issue:${string}`;
export type VideoId = CatalogId<'video'>;
export type SceneId = CatalogId<'scene'>;
export type AnimationId = CatalogId<'animation'>;
export type AssetId = CatalogId<'asset'>;
export type RenditionId = CatalogId<'rendition'>;
export type ReferenceId = CatalogId<'reference'>;
/** UUID suffixes are checked by the future backend, not by this template type. */
export type SessionId = `session:${string}`;
export type ActivityRunId = `run:${string}`;
export type TurnId = `turn:${string}`;
export type ClientRequestId = string;
export type Language = 'en' | 'mr' | 'mixed';
export type AssetLanguage = 'en' | 'mr';
export type EducationApiPriority = 'P0' | 'P1';

export type EducationErrorCode =
  | 'INVALID_REQUEST' | 'UNKNOWN_ID' | 'UNPUBLISHED_CONTENT' | 'SESSION_NOT_ACTIVE'
  | 'IDEMPOTENCY_CONFLICT' | 'ACTIVITY_ALREADY_COMPLETED' | 'ANSWER_KIND_MISMATCH'
  | 'BUSY' | 'MODEL_UNAVAILABLE' | 'SERVICE_UNAVAILABLE' | 'TIMEOUT'
  | 'CONTENT_UNAVAILABLE' | 'INTERNAL';
export interface EducationApiError {
  error: { code: EducationErrorCode; message: string };
}

export interface SubjectSummary { subjectId: SubjectId; label: string; chapters: ChapterSummary[] }
export interface ChapterSummary { chapterId: ChapterId; label: string }
export interface TopicSummary { topicId: TopicId; title: string; objectiveIds: ObjectiveId[] }
export interface Concept { conceptId: ConceptId; topicId: TopicId; label: string }
export interface LearningObjective { objectiveId: ObjectiveId; topicId: TopicId; description: string }

/** A located source is evidence, not proof that an AI explanation is correct. */
export type CurriculumReference = {
  referenceId: ReferenceId;
  chapterId: ChapterId;
  source: { title: string; edition: string; publisher?: string; sourceKind: 'textbook' | 'other' };
  location: { page: string; section?: string } | { page?: string; section: string };
} & (
  | { verificationStatus: 'verified'; reviewedAt: string; reviewedByRole: 'curriculum_reviewer' }
  | { verificationStatus: 'synthetic'; reviewedAt?: never; reviewedByRole?: never }
);
export type VerifiedCurriculumReference = Extract<CurriculumReference, { verificationStatus: 'verified' }>;
export interface GetCatalogRequest { language?: Language }
export interface GetCatalogResponse { subjects: SubjectSummary[] }
export interface GetChapterRequest { chapterId: ChapterId }
export interface GetChapterResponse {
  chapterId: ChapterId; subjectId: SubjectId; title: string; topics: TopicSummary[];
}
export interface GetTopicRequest { topicId: TopicId }
export interface GetTopicResponse {
  topicId: TopicId; chapterId: ChapterId; title: string;
  concepts: Concept[]; objectives: LearningObjective[]; lessonIds: LessonId[];
  references: CurriculumReference[];
}

export type SessionState = 'active' | 'completed' | 'expired' | 'cancelled';
export interface LearningSession {
  sessionId: SessionId; topicId: TopicId; requestedLanguage: Language;
  state: SessionState; startedAt: string;
}
export interface StartSessionRequest { topicId: TopicId; requestedLanguage: Language; lessonId?: LessonId }
export type StartSessionResponse = LearningSession;

export type TeachingIntent = 'explain' | 'hint' | 'check' | 'redirect';
export type TeachingState = 'ready' | 'uncertain' | 'content_unavailable';
export interface TeachingResponse {
  schemaVersion: 1;
  sessionId: SessionId; turnId: TurnId; topicId: TopicId;
  requestedLanguage: Language; responseLanguage: Language; languageFallback: boolean;
  intent: TeachingIntent; state: TeachingState; explanation: string;
  /** Review of the explanation itself; source lookup alone never changes this. */
  explanationReview: 'unreviewed_ai' | 'reviewed' | 'system_fallback';
  hint?: { level: 1 | 2 | 3; text: string };
  followUp?: { questionId?: QuestionId; prompt: string };
  recommendedAssetId?: AssetId | null;
  recommendedActivityId?: ActivityId | null;
  /** Real responses may include only references verified by the curriculum reviewer. */
  verifiedRefs: VerifiedCurriculumReference[];
}
export interface PostMessageRequest { message: string; clientRequestId: ClientRequestId }
export type PostMessageResponse = TeachingResponse;
export interface RequestTeachingRequest {
  conceptId: ConceptId; intent: 'explain' | 'hint'; hintLevel?: 1 | 2 | 3;
}
export type RequestTeachingResponse = TeachingResponse;

export type AssetType = 'image' | 'video' | 'animation2d' | 'animation3d';
export type PlaybackAction = 'play' | 'pause' | 'seek' | 'highlight';
export interface AssetRendition {
  renditionId: RenditionId;
  role: 'primary' | 'narration' | 'captions' | 'transcript' | 'static_fallback';
  language: AssetLanguage;
  /** Internal registry key; never a model-generated URL or file path. */
  registryKey: string;
  mediaType: string;
  durationMs?: number;
}
export interface AssetManifest {
  schemaVersion: 1;
  assetId: AssetId; videoId?: VideoId; type: AssetType;
  chapterId: ChapterId; topicIds: TopicId[]; conceptIds: ConceptId[];
  supportedLanguages: AssetLanguage[]; renditions: AssetRendition[];
  sceneIds: SceneId[]; animationIds: AnimationId[];
  playbackActions: PlaybackAction[]; highlightableElementIds: string[];
  staticFallbackAssetId?: AssetId;
  license: {
    source: string; owner: string; licenseId: string; usageEvidence: string;
    evidenceKind: 'fictional_fixture' | 'documented_rights';
  };
  status: 'draft' | 'approved';
}
export interface SelectAssetRequest {
  topicId: TopicId; requestedLanguage: Language; purpose: 'explain' | 'hint' | 'review';
  conceptId?: ConceptId;
}
export interface SelectAssetResponse {
  assetId: AssetId | null; selectedLanguage: AssetLanguage | null;
  languageFallback: boolean; reason: 'matched' | 'fallback' | 'none';
}

/** The same answer union is used in assessment and game activity submissions. */
export type StudentAnswer =
  | { kind: 'choice'; optionId: string }
  | { kind: 'text'; text: string }
  | { kind: 'arrangement'; itemIds: string[] };
export type AnswerKind = StudentAnswer['kind'];
interface QuestionBase {
  questionId: QuestionId; objectiveId: ObjectiveId; prompt: string;
}
export type QuestionDelivery = QuestionBase & (
  | { answerKind: 'choice'; options: Array<{ optionId: string; label: string }>; arrangementItems?: never }
  | { answerKind: 'text'; options?: never; arrangementItems?: never }
  | { answerKind: 'arrangement'; options?: never; arrangementItems: Array<{ itemId: string; label: string }> }
);
export interface GameDefinition {
  schemaVersion: 1; gameId: GameId; activityId: ActivityId;
  renderer: '2d' | '3d'; objectiveIds: ObjectiveId[];
  answerKinds: AnswerKind[]; serverRuleId: string;
}
export interface StartActivityRequest { sessionId: SessionId; activityId: ActivityId }
export interface StartActivityResponse {
  activityRunId: ActivityRunId; sessionId: SessionId; activityId: ActivityId;
  gameId: GameId; questions: QuestionDelivery[]; state: 'active';
}
export interface SubmittedAnswer { questionId: QuestionId; answer: StudentAnswer }
export interface CompleteActivityRequest {
  clientRequestId: ClientRequestId;
  responses: SubmittedAnswer[];
  completion: 'complete' | 'incomplete';
}
export interface CompleteActivityResponse {
  activityRunId: ActivityRunId; state: 'completed' | 'incomplete';
  feedback: string; remainingQuestionIds: QuestionId[];
  /** Only the backend may calculate and return score. Absent for incomplete runs. */
  score?: { earned: number; possible: number };
  progressRevision: number;
}
export interface GetQuestionRequest { sessionId: SessionId; objectiveId?: ObjectiveId }
export type GetQuestionResponse = QuestionDelivery & { questionIssueId: QuestionIssueId };
export interface SubmitAnswerRequest {
  questionId: QuestionId; questionIssueId: QuestionIssueId; answer: StudentAnswer; clientRequestId: ClientRequestId;
}
export interface SubmitAnswerResponse {
  questionId: QuestionId; correct: boolean; feedback: string;
  hintLevel?: 1 | 2 | 3; progressRevision: number;
}

export type ObjectiveProgressState = 'not_started' | 'in_progress' | 'practiced' | 'mastered';
export interface ObjectiveProgress { objectiveId: ObjectiveId; state: ObjectiveProgressState }
export interface GetProgressRequest { subjectId?: SubjectId }
export interface GetProgressResponse {
  /** Monotonic per-learner revision; duplicate submissions never increment it. */
  revision: number;
  objectives: ObjectiveProgress[];
  unlockedActivityIds: ActivityId[];
}
