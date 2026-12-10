import type {
  ActivityId, AssetId, ChapterId, ConceptId, CurriculumReference, Language,
  LearningSession, ObjectiveId, QuestionId, ReferenceId, SubjectId, TopicId, TurnId,
} from '../../shared/education/contracts.v1';
import type { TeachingCandidate, TeachingContext, TeachingRequest, TeachingStrategy } from '../teaching/types';

export const CURRICULUM_LIMITS = {
  packageBytes: 512 * 1024, records: 200, sources: 48, subjects: 8, chapters: 32,
  topics: 128, concepts: 256, objectives: 256, textChars: 700,
  evidenceCount: 4, evidenceChars: 2_400, references: 4, questionCandidates: 6,
  hints: 6, queryChars: 2_000, lexicalTokens: 32,
} as const;

export type KnowledgeKind = 'fact' | 'evidence' | 'explanation' | 'misconception' | 'hint' | 'question';
export type RecordLanguage = 'en' | 'mr';
export type ReviewStatus = 'synthetic' | 'verified';
export type PackageStatus = 'development' | 'candidate' | 'published';
export type RecordKey = `${string}:knowledge:${string}`;

export interface CurriculumSource {
  sourceId: string;
  chapterId: ChapterId;
  title: string;
  edition: string;
  publisher?: string;
  sourceKind: 'textbook' | 'other';
  languages: RecordLanguage[];
  location: { page?: string; section?: string };
  rightsEvidenceId: string;
  fictional: boolean;
}

export interface KnowledgeRecord {
  recordKey: RecordKey;
  recordVersion: string;
  kind: KnowledgeKind;
  language: RecordLanguage;
  topicId: TopicId;
  conceptIds: ConceptId[];
  objectiveIds: ObjectiveId[];
  text: string;
  sourceId: string;
  publicationStatus: PackageStatus;
  verificationStatus: ReviewStatus;
  referenceId?: ReferenceId;
  review?: { reviewerId: string; reviewedByRole: 'curriculum_reviewer'; reviewedAt: string; language: RecordLanguage };
  misconceptionCode?: string;
  hintLevel?: 1 | 2 | 3;
  questionId?: QuestionId;
  /** Narrow deterministic regression rule; absence never means factual approval. */
  factRule?: { type: 'unit_fraction'; unitName: string; denominator: number };
}

export interface CurriculumPackage {
  instruction?: import('../instruction/types').InstructionV1;
  schemaVersion: 1;
  namespace: string;
  packageId: string;
  contentVersion: string;
  publicationStatus: PackageStatus;
  sourceCatalog: CurriculumSource[];
  subjects: Array<{ subjectId: SubjectId; label: string }>;
  chapters: Array<{ chapterId: ChapterId; subjectId: SubjectId; title: string; bookPart: string; printedPages?: { start: number; end: number } }>;
  topics: Array<{ topicId: TopicId; chapterId: ChapterId; title: string }>;
  concepts: Array<{ conceptId: ConceptId; topicId: TopicId; label: string; objectiveIds: ObjectiveId[] }>;
  objectives: Array<{ objectiveId: ObjectiveId; topicId: TopicId; description: string }>;
  records: KnowledgeRecord[];
}

/** Supplied only by backend-controlled publication machinery, never by an import package or student. */
export interface TrustedApproval {
  packageId: string;
  packageDigest: string;
  contentVersion: string;
  recordVersions: Record<string, string>;
  reviewer: { id: string; role: 'curriculum_reviewer'; reviewedAt: string };
  rightsEvidenceIds: string[];
  publicationId: string;
}
export interface PublicationRegistry {
  lookup(packageId: string, digest: string): TrustedApproval | undefined;
}
export interface StagedPackage { readonly package: Readonly<CurriculumPackage>; readonly digest: string }
export interface CurriculumSnapshot {
  readonly package: Readonly<CurriculumPackage>;
  readonly digest: string;
  readonly trust: ReviewStatus;
  readonly contentVersion: string;
  readonly publicationId: string;
}

export interface RetrievalQuery {
  subjectId: SubjectId;
  chapterId: ChapterId;
  topicId: TopicId;
  conceptId?: ConceptId;
  objectiveId?: ObjectiveId;
  studentQuestion: string;
  requestedLanguage: Language;
  misconceptionCode?: string;
  strategy: TeachingStrategy;
}
export interface RetrievalAudit {
  packageId: string;
  contentVersion: string;
  digest: string;
  selectedRecordKeys: RecordKey[];
  reason: 'matched' | 'missing_topic' | 'missing_language' | 'insufficient_evidence';
}
export interface RetrievalResult {
  availability: ReviewStatus | 'unavailable';
  evidence: KnowledgeRecord[];
  facts: KnowledgeRecord[];
  hints: KnowledgeRecord[];
  questions: KnowledgeRecord[];
  references: CurriculumReference[];
  audit: RetrievalAudit;
}

export interface BackendTeachingContext {
  session: LearningSession;
  turnId: TurnId;
  subjectId: SubjectId;
  chapterId: ChapterId;
  learning: TeachingContext['learning'];
  assessment: TeachingContext['assessment'];
  assetCandidates: TeachingCandidate<AssetId>[];
  activityCandidates: TeachingCandidate<ActivityId>[];
}
export interface CurriculumTeachingInput {
  backend: BackendTeachingContext;
  request: TeachingRequest;
  signal?: AbortSignal;
}
