import type { InstructionView, PostInstructionRequest } from '../../../shared/education/instruction.v1';
import { isSpeechWave, MAX_SPEECH_BYTES } from '../voice/wave';
import { lamp, selectRenderer, supportsLamp } from '../activities/gameRenderers';
import type { Established } from '../classroom/teachingState';
import type { StartActivityRequest, StartActivityResponse, CompleteActivityRequest, CompleteActivityResponse,
  QuestionDelivery, GetProgressRequest, GetProgressResponse, GetQuestionRequest, GetQuestionResponse, StudentAnswer, SubmitAnswerRequest,
  SubmitAnswerResponse } from '../../../shared/education/contracts.v1';
import type { CatalogId, CatalogKind, CurriculumReference, GetCatalogRequest, GetCatalogResponse,
  GetChapterRequest, GetChapterResponse, GetTopicRequest, GetTopicResponse, StartSessionRequest, StartSessionResponse,
  RequestTeachingRequest, RequestTeachingResponse, PostMessageRequest, PostMessageResponse } from '../../../shared/education/contracts.v1';

export const readMessages = {
  access: 'Access was denied. Reopen the student application.',
  unavailable: 'The educational catalog is unavailable in this launch.',
  missing: 'This curriculum item is no longer available. Go back to choose another.',
  invalid: 'This curriculum item could not be read.',
  network: 'The student backend could not be reached.',
  timeout: 'The request took too long.',
  cancelled: 'The request was cancelled.',
  server: 'The student backend could not complete this request.',
};

export class ReadError extends Error {
  constructor(readonly kind: keyof typeof readMessages) { super(readMessages[kind]); }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function id<K extends CatalogKind>(value: unknown, kind: K): value is CatalogId<K> {
  if (typeof value !== 'string' || value.length > 160) return false;
  const parts = value.split(':');
  return parts.length === 3 && parts[2].length <= 120 && parts[1] === kind
    && [parts[0], parts[2]].every(part => part.length > 0 && !/[^A-Za-z0-9_-]/.test(part));
}

function text(value: unknown, max = Infinity): value is string {
  return typeof value === 'string' && value.length <= max && value.trim().length > 0
    && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/u.test(value);
}

function reviewTime(value: unknown): boolean {
  return text(value, 40) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value)
    && Number.isFinite(Date.parse(value));
}

// Public curriculum IDs can exceed the suffix limit of outgoing route parameters.
function progressId(value: unknown, kind: 'objective' | 'activity'): value is string {
  return typeof value === 'string' && value.length <= 160
    && /^[a-z][a-z0-9-]{0,31}:(objective|activity):[a-z0-9][a-z0-9-]*$/.test(value)
    && value.split(':')[1] === kind;
}

function progressResponse(value: unknown): value is GetProgressResponse {
  if (!record(value) || !keysWithin(value, ['revision', 'objectives', 'unlockedActivityIds'])
    || !Number.isSafeInteger(value.revision) || Number(value.revision) < 0
    || !Array.isArray(value.objectives) || value.objectives.length > 256
    || !Array.isArray(value.unlockedActivityIds)) return false;
  const seen = new Set<string>();
  for (const row of value.objectives) {
    if (!record(row) || !keysWithin(row, ['objectiveId', 'state'])
      || !progressId(row.objectiveId, 'objective') || seen.has(row.objectiveId)
      || typeof row.state !== 'string' || !['not_started', 'in_progress', 'practiced', 'mastered'].includes(row.state)) return false;
    seen.add(row.objectiveId);
  }
  return value.unlockedActivityIds.every(item => progressId(item, 'activity'))
    && new Set(value.unlockedActivityIds).size === value.unlockedActivityIds.length;
}

export class ProgressError extends Error {
  constructor(readonly kind: 'local' | 'request' | 'launch' | 'learner' | 'missing' | 'unavailable'
    | 'temporary' | 'invalid' | 'network' | 'timeout' | 'cancelled') { super(kind); }
}

function progressFailure(status: number, body: unknown): ProgressError {
  const error = record(body) && record(body.error) ? body.error : undefined;
  if (status === 401 || status === 403) return new ProgressError(
    status === 403 && error?.code === 'SERVICE_UNAVAILABLE' ? 'learner' : 'launch');
  if (status === 400) return new ProgressError('request');
  if (status === 404 && error?.code === 'UNKNOWN_ID') return new ProgressError('missing');
  if (status === 503 && error?.code === 'SERVICE_UNAVAILABLE' && error.message === 'Progress is unavailable.')
    return new ProgressError('temporary');
  return new ProgressError(status === 504 ? 'timeout' : 'unavailable');
}

function catalog(v: unknown): v is GetCatalogResponse {
  return record(v) && Array.isArray(v.subjects) && v.subjects.every(s => record(s)
    && id(s.subjectId, 'subject') && text(s.label) && Array.isArray(s.chapters)
    && s.chapters.every(c => record(c) && id(c.chapterId, 'chapter') && text(c.label)));
}

function chapter(v: unknown): v is GetChapterResponse {
  return record(v) && id(v.chapterId, 'chapter') && id(v.subjectId, 'subject') && text(v.title)
    && Array.isArray(v.topics) && v.topics.every(t => record(t) && id(t.topicId, 'topic')
      && text(t.title) && Array.isArray(t.objectiveIds) && t.objectiveIds.every(o => id(o, 'objective') || progressId(o, 'objective')));
}

function reference(v: unknown): v is CurriculumReference {
  return record(v) && id(v.referenceId, 'reference') && id(v.chapterId, 'chapter')
    && record(v.source) && text(v.source.title, 160) && text(v.source.edition, 80)
    && (v.source.sourceKind === 'textbook' || v.source.sourceKind === 'other')
    && (v.source.publisher === undefined || text(v.source.publisher, 160))
    && record(v.location) && (v.location.page !== undefined || v.location.section !== undefined)
    && (v.location.page === undefined || text(v.location.page, 40))
    && (v.location.section === undefined || text(v.location.section, 100))
    && ((v.verificationStatus === 'synthetic' && v.reviewedAt === undefined && v.reviewedByRole === undefined) || (v.verificationStatus === 'verified'
      && reviewTime(v.reviewedAt) && v.reviewedByRole === 'curriculum_reviewer'));
}

function topic(v: unknown): v is GetTopicResponse {
  return record(v) && id(v.topicId, 'topic') && id(v.chapterId, 'chapter') && text(v.title)
    && Array.isArray(v.concepts) && v.concepts.every(c => record(c) && c.topicId === v.topicId
      && id(c.conceptId, 'concept') && text(c.label))
    && new Set(v.concepts.map(c => c.conceptId)).size === v.concepts.length
    && Array.isArray(v.objectives) && v.objectives.every(o => record(o) && o.topicId === v.topicId
      && (id(o.objectiveId, 'objective') || progressId(o.objectiveId, 'objective')) && text(o.description))
    && Array.isArray(v.lessonIds) && v.lessonIds.every(l => id(l, 'lesson'))
    && Array.isArray(v.references) && v.references.every(r => reference(r) && r.chapterId === v.chapterId);
}

export class SessionCreationError extends Error {
  constructor(readonly kind: 'local' | 'rejected' | 'unconfirmed') {
    super({
      local: 'The classroom request could not be sent.',
      rejected: 'The backend declined the classroom request.',
      unconfirmed: 'Session creation could not be confirmed. A session may already exist.',
    }[kind]);
  }
}

function createdSession(value: unknown, request: StartSessionRequest): value is StartSessionResponse {
  return record(value) && value.topicId === request.topicId && value.requestedLanguage === request.requestedLanguage
    && value.state === 'active' && typeof value.sessionId === 'string' && value.sessionId.length === 44
    && /^session:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value.sessionId)
    && reviewTime(value.startedAt) && new Date(value.startedAt as string).toISOString() === value.startedAt;
}

function rejectedBeforeCreation(status: number, value: unknown) {
  if (!record(value) || !record(value.error) || !text(value.error.message)) return false;
  const code = value.error.code;
  // UNKNOWN_ID and learner errors can also originate from the read after INSERT.
  return ([400, 413, 415].includes(status) && code === 'INVALID_REQUEST')
    || ([401, 403].includes(status) && code === 'ACCESS_DENIED')
    || (status === 404 && code === 'NOT_FOUND')
    || (status === 503 && code === 'CONTENT_UNAVAILABLE');
}

export type TeachingInput = Pick<RequestTeachingRequest, 'conceptId'> & (
  | { intent: 'explain'; hintLevel?: never }
  | { intent: 'hint'; hintLevel?: RequestTeachingRequest['hintLevel'] }
);

export class TeachingError extends Error {
  constructor(readonly kind: 'local' | 'rejected' | 'inactive' | 'withheld' | 'unconfirmed', readonly contentUnavailable = false) {
    super(kind);
  }
}

function issuedId(value: unknown, prefix: 'session' | 'turn') {
  if (typeof value !== 'string' || !value.startsWith(prefix + ':')) return false;
  const uuid = value.slice(prefix.length + 1);
  return uuid.length === 36 && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(uuid);
}

function keysWithin(row: Record<string, unknown>, keys: string[]) {
  return Object.keys(row).every(key => keys.includes(key));
}

function language(value: unknown) {
  return value === 'en' || value === 'mr' || value === 'mixed';
}

// Follow-ups carry curriculum-package IDs, not outgoing route parameters.
function publicQuestionId(value: unknown, topicId: string): boolean {
  if (typeof value !== 'string' || value.length > 160) return false;
  const match = /^([a-z][a-z0-9-]{0,31}):question:[a-z0-9][a-z0-9-]*$/.exec(value);
  return match !== null && topicId.startsWith(match[1] + ':');
}

function teachingResponse(v: unknown, session: StartSessionResponse): v is RequestTeachingResponse {
  if (!record(v) || !keysWithin(v, ['schemaVersion', 'sessionId', 'turnId', 'topicId', 'requestedLanguage',
    'responseLanguage', 'languageFallback', 'intent', 'state', 'explanation', 'explanationReview', 'hint',
    'followUp', 'verifiedRefs', 'recommendedAssetId', 'recommendedActivityId'])) return false;
  const { hint, followUp } = v;
  return v.schemaVersion === 1 && v.sessionId === session.sessionId && issuedId(v.turnId, 'turn')
    && v.topicId === session.topicId && v.requestedLanguage === session.requestedLanguage
    && language(v.responseLanguage) && v.languageFallback === (v.responseLanguage !== v.requestedLanguage)
    && ['explain', 'hint', 'check', 'redirect'].includes(v.intent as string)
    && ['ready', 'uncertain', 'content_unavailable'].includes(v.state as string)
    && ['unreviewed_ai', 'reviewed', 'system_fallback'].includes(v.explanationReview as string)
    && text(v.explanation, 8000)
    && (hint === undefined || (record(hint) && keysWithin(hint, ['level', 'text'])
      && [1, 2, 3].includes(hint.level as number) && text(hint.text, 2000)))
    && (followUp === undefined || (record(followUp) && keysWithin(followUp, ['questionId', 'prompt'])
      && text(followUp.prompt, 700) && (followUp.questionId === undefined || publicQuestionId(followUp.questionId, session.topicId))))
    && (v.recommendedAssetId == null || id(v.recommendedAssetId, 'asset'))
    && (v.recommendedActivityId == null || id(v.recommendedActivityId, 'activity'))
    // Only the synthetic teaching API is mounted in this launch. Its verified reference list is always empty.
    && Array.isArray(v.verifiedRefs) && v.verifiedRefs.length === 0;
}

function teachingFailure(status: number, body: unknown): TeachingError {
  if (record(body) && record(body.error) && text(body.error.message, 500)) {
    const code = body.error.code;
    if (status === 409 && code === 'SESSION_NOT_ACTIVE') return new TeachingError('inactive');
    if (status === 409 && code === 'BUSY') return new TeachingError('withheld');
    if (([400, 413, 415].includes(status) && code === 'INVALID_REQUEST')
      || ([401, 403].includes(status) && code === 'ACCESS_DENIED')
      || (status === 404 && (code === 'UNKNOWN_ID' || code === 'NOT_FOUND'))) return new TeachingError('rejected');
  }
  return new TeachingError('unconfirmed');
}

export function validMessageText(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 2000 && value.trim().length > 0;
}

interface MessageRecoveryClock {
  readonly started: number;
  readonly wallStart: number;
}

export function remainingMessageRecovery(clock: MessageRecoveryClock) {
  // Keep a margin before the server's 60-second key expiry, anchored to the original send.
  return 55_000 - Math.max(performance.now() - clock.started, Date.now() - clock.wallStart);
}

export class MessageError extends Error {
  constructor(readonly kind: TeachingError['kind'] | 'lost' | 'conflict' | 'expired') { super(kind); }
}

function messageFailure(status: number, body: unknown) {
  if (status === 409 && record(body) && record(body.error) && text(body.error.message, 500)
    && body.error.code === 'IDEMPOTENCY_CONFLICT') return new MessageError('conflict');
  return new MessageError(teachingFailure(status, body).kind);
}

export class ActivityError extends Error {
  constructor(readonly kind: 'local' | 'size' | 'access' | 'media' | 'invalid' | 'missing' | 'inactive'
    | 'completed' | 'conflict' | 'busy' | 'clarify' | 'definition' | 'service' | 'malformed' | 'lost'
    | 'timeout' | 'cancelled' | 'expired' | 'interrupted') { super(kind); }
}

export interface CompletionClock extends MessageRecoveryClock {
  readonly body: string;
  readonly runId: StartActivityResponse['activityRunId'];
}

export function recoveryRemaining(clock: CompletionClock) {
  return 40_000 - Math.max(performance.now() - clock.started, Date.now() - clock.wallStart);
}

function activityFailure(status: number, value: unknown, complete: boolean) {
  if (record(value) && keysWithin(value, ['error']) && record(value.error)
    && keysWithin(value.error, ['code', 'message']) && text(value.error.message, 500)) {
    const { code, message } = value.error;
    if (status === 422 && complete && code === 'CONTENT_UNAVAILABLE'
      && message === 'Activity answer could not be graded. Please clarify and retry.') return new ActivityError('clarify');
    if (status === 409) {
      if (code === 'SESSION_NOT_ACTIVE') return new ActivityError('inactive');
      if (code === 'ACTIVITY_ALREADY_COMPLETED') return new ActivityError('completed');
      if (code === 'IDEMPOTENCY_CONFLICT') return new ActivityError('conflict');
      if (code === 'BUSY') return new ActivityError('busy');
    }
    if (code === 'INVALID_REQUEST') {
      if (status === 400) return new ActivityError('invalid');
      if (status === 413) return new ActivityError('size');
      if (status === 415) return new ActivityError('media');
    }
    if ((status === 401 || status === 403) && code === 'ACCESS_DENIED') return new ActivityError('access');
    if (status === 404 && code === 'UNKNOWN_ID') return new ActivityError('missing');
    if (status === 503 && code === 'CONTENT_UNAVAILABLE') return new ActivityError('definition');
    if ((status === 503 || status === 403) && code === 'SERVICE_UNAVAILABLE') return new ActivityError('service');
  }
  return new ActivityError('malformed');
}

function publicRun(value: unknown, sessionId: string): value is StartActivityResponse {
  return record(value) && keysWithin(value, ['sessionId', 'activityRunId', 'activityId', 'gameId', 'questions', 'state'])
    && value.sessionId === sessionId && value.state === 'active'
    && typeof value.activityRunId === 'string' && value.activityRunId.startsWith('run:')
    && value.activityRunId === value.activityRunId.toLowerCase() && uuid(value.activityRunId.slice(4))
    && selectRenderer({ topicId: lamp.topicId, activityId: value.activityId, gameId: value.gameId,
      questions: value.questions }).kind === 'learning-cards';
}

export function compatibleRun(run: StartActivityResponse) {
  return run.questions.every(q => id(q.questionId, 'question'));
}

function validCompletion(run: StartActivityResponse, input: CompleteActivityRequest) {
  if (!record(input) || !keysWithin(input, ['clientRequestId', 'responses', 'completion']) || !uuid(input.clientRequestId)
    || !['complete', 'incomplete'].includes(input.completion) || !Array.isArray(input.responses)
    || input.responses.length > run.questions.length
    || (input.completion === 'complete' && input.responses.length !== run.questions.length)) return false;
  let previous = -1;
  for (const response of input.responses) {
    if (!record(response) || !keysWithin(response, ['questionId', 'answer'])) return false;
    const index = run.questions.findIndex(q => q.questionId === response.questionId);
    if (index <= previous || !validAnswer(run.questions[index], response.answer)) return false;
    previous = index;
  }
  return true;
}

function settlement(value: unknown, run: StartActivityResponse, request: CompleteActivityRequest): value is CompleteActivityResponse {
  const complete = request.completion === 'complete';
  if (!record(value) || !keysWithin(value, ['activityRunId', 'feedback', 'state', 'remainingQuestionIds', 'score', 'progressRevision'])
    || value.activityRunId !== run.activityRunId || value.state !== (complete ? 'completed' : 'incomplete')
    || !text(value.feedback, 500) || !Number.isSafeInteger(value.progressRevision) || Number(value.progressRevision) < 0) return false;
  const remaining = run.questions.filter(q => !request.responses.some(r => r.questionId === q.questionId));
  const ids = value.remainingQuestionIds;
  if (!Array.isArray(ids) || ids.length !== remaining.length || !remaining.every((q, i) => q.questionId === ids[i])) return false;
  const score = value.score;
  return !('score' in value) || (complete && record(score) && keysWithin(score, ['earned', 'possible'])
    && Number.isSafeInteger(score.earned) && Number(score.earned) >= 0
    && score.possible === run.questions.length && Number(score.earned) <= run.questions.length);
}

export class AssessmentError extends Error {
  constructor(readonly kind: 'local' | 'rejected' | 'inactive' | 'busy' | 'conflict' | 'stale'
    | 'clarify' | 'lost' | 'expired' | 'unconfirmed' | 'service') { super(kind); }
}

function assessmentFailure(status: number, value: unknown, answer: boolean) {
  if (!record(value) || !keysWithin(value, ['error']) || !record(value.error)
    || !keysWithin(value.error, ['code', 'message']) || !text(value.error.message, 500)) return new AssessmentError('unconfirmed');
  const { code, message } = value.error;
  if (answer && status === 422 && code === 'CONTENT_UNAVAILABLE'
    && message === 'Answer could not be graded. Please clarify and retry.') return new AssessmentError('clarify');
  if (status === 409 && code === 'SESSION_NOT_ACTIVE') return new AssessmentError('inactive');
  if (status === 409 && code === 'BUSY') return new AssessmentError('busy');
  if (status === 409 && code === 'IDEMPOTENCY_CONFLICT') return new AssessmentError('conflict');
  if (status === 404 && code === 'UNKNOWN_ID') return new AssessmentError('stale');
  if (status === 503 && code === 'SERVICE_UNAVAILABLE') return new AssessmentError('service');
  if (teachingFailure(status, value).kind === 'rejected') return new AssessmentError('rejected');
  return new AssessmentError('unconfirmed');
}

function uuid(value: unknown): value is string {
  return typeof value === 'string' && value.length === 36
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function questionProjection(value: unknown, topic: GetTopicResponse): value is GetQuestionResponse {
  if (!record(value) || !publicQuestionId(value.questionId, topic.topicId)
    || typeof value.questionIssueId !== 'string' || !value.questionIssueId.startsWith('issue:')
    || !uuid(value.questionIssueId.slice(6)) || !text(value.prompt, 700)
    || !id(value.objectiveId, 'objective') || !topic.objectives.some(o =>
      o.topicId === topic.topicId && o.objectiveId === value.objectiveId)) return false;
  const fields = ['questionId', 'questionIssueId', 'objectiveId', 'prompt', 'answerKind'];
  if (value.answerKind === 'text') return keysWithin(value, fields);
  if (value.answerKind !== 'choice' && value.answerKind !== 'arrangement') return false;
  const collection = value.answerKind === 'choice' ? 'options' : 'arrangementItems';
  const key = value.answerKind === 'choice' ? 'optionId' : 'itemId';
  const items = value[collection];
  return keysWithin(value, [...fields, collection]) && Array.isArray(items) && items.length >= 2 && items.length <= 12
    && items.every(item => record(item) && keysWithin(item, [key, 'label']) && text(item.label, 200)
      && typeof item[key] === 'string' && /^[A-Za-z0-9._-]{1,160}$/.test(item[key]))
    && new Set(items.map(item => item[key])).size === items.length;
}

export function canSubmitQuestion(question: GetQuestionResponse) {
  return id(question.questionId, 'question');
}

export function validAnswer(q: QuestionDelivery, a: StudentAnswer) {
  if (!record(a)) return false;
  if (q.answerKind === 'text' && a.kind === 'text') return keysWithin(a, ['kind', 'text'])
    && typeof a.text === 'string' && a.text.length <= 1000 && !!a.text.trim();
  if (q.answerKind === 'choice' && a.kind === 'choice') return keysWithin(a, ['kind', 'optionId'])
    && q.options.some(o => o.optionId === a.optionId);
  return q.answerKind === 'arrangement' && a.kind === 'arrangement' && keysWithin(a, ['kind', 'itemIds'])
    && Array.isArray(a.itemIds) && a.itemIds.length === q.arrangementItems.length
    && q.arrangementItems.every(item => a.itemIds.includes(item.itemId));
}

function grade(value: unknown, q: GetQuestionResponse): value is SubmitAnswerResponse {
  return record(value) && keysWithin(value, ['questionId', 'correct', 'feedback', 'progressRevision', 'hintLevel'])
    && value.questionId === q.questionId && typeof value.correct === 'boolean' && text(value.feedback, 500)
    && Number.isSafeInteger(value.progressRevision) && Number(value.progressRevision) >= 0
    && (!('hintLevel' in value) || [1, 2, 3].includes(value.hintLevel as number));
}

export function answerRemaining(clock: MessageRecoveryClock) {
  return 45_000 - Math.max(performance.now() - clock.started, Date.now() - clock.wallStart);
}

export type SpeechRequest = Readonly<Pick<RequestTeachingResponse, 'turnId'>>;

export class SpeechError extends Error {
  constructor(readonly kind: 'invalid' | 'access' | 'inactive' | 'content' | 'busy' | 'service' |
    'transport' | 'timeout' | 'cancelled' | 'media' | 'unexpected') { super(kind); }
}

function speechFailure(status: number, bytes: Uint8Array): SpeechError {
  const unknown = new SpeechError('unexpected');
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch { return unknown; }
  if (!record(value) || !keysWithin(value, ['error']) || !record(value.error) ||
      !keysWithin(value.error, ['code', 'message']) || !text(value.error.message, 500)) return unknown;
  const code = value.error.code;
  if ([400, 413, 415].includes(status) && code === 'INVALID_REQUEST') return new SpeechError('invalid');
  if (((status === 401 || status === 403) && code === 'ACCESS_DENIED') ||
      (status === 403 && code === 'SERVICE_UNAVAILABLE')) return new SpeechError('access');
  if (status === 404 && code === 'UNKNOWN_ID') return new SpeechError('invalid');
  if (status === 409 && code === 'SESSION_NOT_ACTIVE') return new SpeechError('inactive');
  if (status === 409 && code === 'BUSY') return new SpeechError('busy');
  if (status === 503 && code === 'CONTENT_UNAVAILABLE') return new SpeechError('content');
  if (status === 503 && code === 'SERVICE_UNAVAILABLE') return new SpeechError('service');
  if (status === 504 && code === 'TIMEOUT') return new SpeechError('timeout');
  return unknown;
}

async function readSpeechBody(response: Response, signal: AbortSignal, check: () => void) {
  const audio = response.status === 200;
  const invalid = new SpeechError(audio ? 'media' : 'unexpected');
  const limit = audio ? MAX_SPEECH_BYTES : 4096;
  const type = response.headers.get('content-type')?.toLowerCase() ?? '';
  const length = response.headers.get('content-length');
  const encoding = response.headers.get('content-encoding');
  const language = response.headers.get('content-language');
  if (!response.body || response.redirected || response.headers.has('content-range') ||
      (encoding !== null && encoding.toLowerCase() !== 'identity') ||
      (length !== null && (!/^\d+$/.test(length) || Number(length) > limit))) throw invalid;
  if (audio) {
    const policy = response.headers.get('cache-control');
    // The speech route uses unquoted directives. Commas inside quotes are not separators.
    if (!policy || policy.includes('"')) throw invalid;
    const cache = policy.toLowerCase().split(',').map(item => item.trim());
    if (type !== 'audio/wav' || language?.toLowerCase() !== 'en-us' ||
        !cache.includes('no-store') || cache.includes('public')) throw invalid;
  } else if (response.ok || !/^application\/json(?:;\s*charset=utf-8)?$/.test(type)) throw invalid;

  return readBoundedBody(response.body, length, limit, invalid, signal, check);
}

async function readBoundedBody(body: ReadableStream<Uint8Array>, length: string | null, limit: number,
  invalid: Error, signal: AbortSignal, check: () => void) {
  // One capped buffer even when a peer sends arbitrarily many small chunks.
  const buffer = new Uint8Array(length === null ? limit : Number(length));
  let used = 0;
  const reader = body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    for (;;) {
      check();
      const chunk = await reader.read();
      check();
      if (chunk.done) break;
      if (!(chunk.value instanceof Uint8Array) || chunk.value.byteLength > buffer.length - used) throw invalid;
      buffer.set(chunk.value, used);
      used += chunk.value.byteLength;
    }
    if (length !== null && used !== buffer.length) throw invalid;
    return buffer.subarray(0, used);
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

const controls = ['start','reply','doubt','help','explain','continue','check','return','finish'];
export class InstructionError extends Error {
  constructor(readonly kind: 'clarify' | 'model' | 'access' | 'inactive' | 'refresh' | 'lost' | 'invalid', message = '') {
    super(message);
  }
}

function instructionView(v: unknown, room: Established): v is InstructionView {
  const {session, context:{detail}} = room;
  if (!record(v) || !keysWithin(v,['schemaVersion','sessionId','revision','stepId','targetObjectiveId',
    'progressRevision','controls','resources','display']) || v.schemaVersion !== 1 || v.sessionId !== session.sessionId ||
    !Number.isSafeInteger(v.revision) || Number(v.revision)<0 || Number(v.revision)>128 ||
    !Number.isSafeInteger(v.progressRevision) || Number(v.progressRevision)<0 ||
    !Array.isArray(v.resources) || v.resources.length || !Array.isArray(v.controls) ||
    v.controls.some(c => !controls.includes(c)) || new Set(v.controls).size !== v.controls.length ||
    !record(v.display)) return false;
  const d = v.display;
  if (v.revision === 0) {
    if (v.stepId !== null || v.targetObjectiveId !== null || v.controls.some(c => c !== 'start') ||
      !(d.kind === 'uninitialized' || d.kind === 'notice')) return false;
  } else if (typeof v.stepId !== 'string' || !v.stepId.startsWith('step:') || !uuid(v.stepId.slice(5)) ||
    !detail.objectives.some(o => o.objectiveId === v.targetObjectiveId && o.topicId === session.topicId) ||
    v.controls.includes('start')) return false;
  switch (d.kind) {
    case 'uninitialized': return v.revision === 0 && keysWithin(d,['kind']);
    case 'complete': return !v.controls.length && keysWithin(d,['kind']);
    case 'notice': return keysWithin(d,['kind','reason']) && ['assessment_recorded','protected_hold',
      'result_expired','content_unavailable','resource_unavailable','issue_expired'].includes(String(d.reason))
      && typeof d.reason === 'string';
    case 'assessment': return !v.controls.length && keysWithin(d,['kind','question']) && questionProjection(d.question,detail);
    case 'teaching': return keysWithin(d,['kind','response']) && teachingResponse(d.response,session)
      && !d.response.recommendedAssetId && !d.response.recommendedActivityId;
    case 'material': return keysWithin(d,['kind','purpose','text','requestedLanguage','actualLanguage','fallback','trust'])
      && typeof d.purpose === 'string' && ['guide','diagnostic','clue','detail','guided_steps','example',
        'alternative_explanation','reinforcement'].includes(d.purpose) && text(d.text, 8000)
      && d.requestedLanguage === session.requestedLanguage && (d.actualLanguage === 'en' || d.actualLanguage === 'mr')
      && d.fallback === (d.actualLanguage !== d.requestedLanguage) && d.trust === 'synthetic';
    default: return false;
  }
}

export function createEducationClient(capability: string, lifetime: AbortSignal) {
  // Chapter and topic routes address immutable IDs without a parent segment.
  // Validate the whole response before recording any membership for this launch.
  const parents = new Map<string, string>();
  type Membership = [string, string][];
  function commitMembership(entries: Membership, signal: AbortSignal, expiresAt: number) {
    const seen = new Set<string>();
    for (const [child, parent] of entries) {
      if (seen.has(child) || (parents.has(child) && parents.get(child) !== parent)) throw new ReadError('invalid');
      seen.add(child);
    }
    // This check and the complete batch write are one synchronous completion point.
    signal.throwIfAborted();
    if (performance.now() >= expiresAt) throw new ReadError('timeout');
    for (const [child, parent] of entries) parents.set(child, parent);
  }

  async function fetchValidated<T>(path: string, validate: (v: unknown) => v is T, signal: AbortSignal): Promise<T> {
    const response = await fetch('/api/education/v1/' + path, {
      method: 'GET', mode: 'same-origin', redirect: 'error', cache: 'no-store',
      headers: { 'x-myra-student-launch': capability }, signal,
    });
    if (response.status === 401 || response.status === 403) throw new ReadError('access');
    if (response.status === 400) throw new ReadError('invalid');
    if (response.status === 504) throw new ReadError('timeout');
    if (response.status === 503) throw new ReadError('unavailable');
    if (response.status === 404) {
      const error: unknown = await response.json().catch(() => null);
      const missing = record(error) && record(error.error) && error.error.code === 'UNKNOWN_ID';
      throw new ReadError(missing ? 'missing' : 'unavailable');
    }
    if (!response.ok) throw new ReadError('server');
    const body: unknown = await response.json().catch(() => { throw new ReadError('invalid'); });
    signal.throwIfAborted();
    if (!validate(body)) throw new ReadError('invalid');
    return body;
  }

  async function read<T>(path: string, validate: (v: unknown) => v is T, caller: AbortSignal,
    membership: (data: T) => Membership): Promise<T> {
    const deadline = new AbortController();
    const timeoutMs = 5000;
    const expiresAt = performance.now() + timeoutMs;
    const timer = setTimeout(() => deadline.abort(), timeoutMs);
    const signal = AbortSignal.any([deadline.signal, caller, lifetime]);
    try {
      signal.throwIfAborted();
      const data = await fetchValidated(path, validate, signal);
      signal.throwIfAborted();
      commitMembership(membership(data), signal, expiresAt);
      return data;
    } catch (error) {
      if (caller.aborted || lifetime.aborted) throw new ReadError('cancelled');
      if (deadline.signal.aborted) throw new ReadError('timeout');
      throw error instanceof ReadError ? error : new ReadError('network');
    } finally {
      clearTimeout(timer);
    }
  }

  async function postTeaching(operation: 'teaching' | 'messages', session: StartSessionResponse,
    body: string, caller: AbortSignal, recovery?: MessageRecoveryClock): Promise<RequestTeachingResponse> {
    const deadline = new AbortController();
    const signal = AbortSignal.any([caller, lifetime, deadline.signal]);
    let receivedStatus: number | undefined;
    const expires = performance.now() + 35_000;
    const timer = setTimeout(() => deadline.abort(), 35_000);
    try {
      if (recovery) {
        if (signal.aborted) throw new MessageError('unconfirmed');
        if (remainingMessageRecovery(recovery) <= 0) throw new MessageError('expired');
      }
      const response = await fetch('/api/education/v1/sessions/' + session.sessionId + '/' + operation, {
        method: 'POST', mode: 'same-origin', cache: 'no-store', redirect: 'error', signal,
        headers: { 'Content-Type': 'application/json', 'x-myra-student-launch': capability }, body,
      });
      receivedStatus = response.status;
      const value: unknown = await response.json();
      const accepted = response.status === 200 && teachingResponse(value, session) ? value : undefined;
      if (signal.aborted || performance.now() >= expires) throw new TeachingError('unconfirmed');
      if (accepted) return accepted;
      if (operation === 'messages') throw messageFailure(response.status, value);
      if (response.status === 503 && record(value) && record(value.error)
        && value.error.code === 'CONTENT_UNAVAILABLE' && text(value.error.message, 500)) {
        throw new TeachingError('unconfirmed', true);
      }
      throw teachingFailure(response.status, value);
    } catch (error) {
      if (operation === 'messages') {
        if (error instanceof MessageError) throw error;
        // Only a lost transport is eligible for explicit identical recovery.
        const lost = error instanceof TypeError && !signal.aborted && performance.now() < expires
          && (receivedStatus === undefined || receivedStatus === 200);
        throw new MessageError(lost ? 'lost' : 'unconfirmed');
      }
      throw error instanceof TeachingError ? error : new TeachingError('unconfirmed');
    } finally {
      clearTimeout(timer);
    }
  }

  async function activityPost<T>(path: string, body: string, caller: AbortSignal, expires: number,
    owns: () => boolean, accept: (value: unknown) => value is T, completion?: CompleteActivityRequest,
    replay?: CompletionClock): Promise<T> {
    if (new TextEncoder().encode(body).length > 8192) throw new ActivityError('size');
    const deadline = new AbortController();
    const signal = AbortSignal.any([caller, lifetime, deadline.signal]);
    const url = '/api/education/v1/activities/' + path;
    const init: RequestInit = { method: 'POST', mode: 'same-origin', redirect: 'error', cache: 'no-store',
      signal, body, headers: { 'x-myra-student-launch': capability, 'Content-Type': 'application/json' } };
    const remaining = expires - performance.now();
    if (remaining <= 0) throw new ActivityError('local');
    const timer = setTimeout(() => deadline.abort(), remaining);
    let status: number | undefined;
    let bodyReceived = false;
    try {
      if (!owns()) throw new ActivityError('cancelled');
      if (replay && recoveryRemaining(replay) <= 0) throw new ActivityError('expired');
      if (caller.aborted || lifetime.aborted) throw new ActivityError('cancelled');
      if (signal.aborted || performance.now() >= expires) throw new ActivityError('local');
      const response = await fetch(url, init);
      status = response.status;
      const value: unknown = await response.json();
      bodyReceived = true;
      const result = status === 200 && accept(value) ? value
        : activityFailure(status, value, completion?.completion === 'complete');
      if (!owns() || caller.aborted || lifetime.aborted) throw new ActivityError('cancelled');
      if (deadline.signal.aborted || performance.now() >= expires) throw new ActivityError('timeout');
      if (result instanceof ActivityError) throw result;
      return result;
    } catch (error) {
      if (error instanceof ActivityError) throw error;
      if (!owns() || caller.aborted || lifetime.aborted) throw new ActivityError('cancelled');
      if (deadline.signal.aborted || performance.now() >= expires) throw new ActivityError('timeout');
      if (!bodyReceived && error instanceof TypeError) throw new ActivityError(status === undefined || status === 200 ? 'lost' : 'interrupted');
      throw new ActivityError('malformed');
    } finally {
      clearTimeout(timer);
    }
  }

  async function assessment<T>(expires: number, session: StartSessionResponse, topic: GetTopicResponse, caller: AbortSignal,
    suffix: string, accept: (value: unknown) => value is T, body?: string, recovery?: MessageRecoveryClock): Promise<T> {
    if (!issuedId(session.sessionId, 'session') || !id(session.topicId, 'topic') || topic.topicId !== session.topicId
      || (!recovery && session.state !== 'active') || caller.aborted || lifetime.aborted) throw new AssessmentError('local');
    const deadline = new AbortController();
    const signal = AbortSignal.any([caller, lifetime, deadline.signal]);
    let status: number | undefined;
    const url = '/api/education/v1/sessions/' + session.sessionId + suffix;
    const init: RequestInit = { mode: 'same-origin', cache: 'no-store', redirect: 'error', signal,
      method: body ? 'POST' : 'GET', ...(body && { body }),
      headers: { 'x-myra-student-launch': capability, ...(body && { 'Content-Type': 'application/json' }) } };
    const remaining = expires - performance.now();
    if (remaining <= 0) throw new AssessmentError('local');
    const timer = setTimeout(() => deadline.abort(), remaining);
    try {
      if (recovery && answerRemaining(recovery) <= 0) throw new AssessmentError('expired');
      if (signal.aborted || performance.now() >= expires) throw new AssessmentError('local');
      const response = await fetch(url, init);
      status = response.status;
      const value: unknown = await response.json();
      const accepted = status === 200 && accept(value) ? value : undefined;
      if (accepted === undefined) {
        const failure = assessmentFailure(status, value, !!body);
        if (signal.aborted || performance.now() >= expires) throw new AssessmentError('unconfirmed');
        throw failure;
      }
      if (signal.aborted || performance.now() >= expires) throw new AssessmentError('unconfirmed');
      return accepted;
    } catch (error) {
      if (error instanceof AssessmentError) throw error;
      const lost = body && error instanceof TypeError && !signal.aborted && performance.now() < expires
        && (status === undefined || status === 200);
      throw new AssessmentError(lost ? 'lost' : 'unconfirmed');
    } finally {
      clearTimeout(timer);
    }
  }

  // The student allowlist requires literal colon separators and URL-safe ID segments.
  return {
    async instruction(room: Established, caller: AbortSignal, request?: PostInstructionRequest): Promise<InstructionView> {
      const {session, context:{detail}} = room;
      if (!issuedId(session.sessionId,'session') || session.topicId !== detail.topicId || session.state !== 'active')
        throw new InstructionError('invalid');
      const signal = AbortSignal.any([caller,lifetime,AbortSignal.timeout(request ? 35_000 : 10_000)]);
      let body: string | undefined;
      if (request) {
        const {clientRequestId, expectedRevision, expectedStepId, command:c} = request;
        if (!uuid(clientRequestId) || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 ||
          (expectedRevision === 0 ? expectedStepId !== null || c.kind !== 'start' :
            !expectedStepId?.startsWith('step:') || !uuid(expectedStepId.slice(5)) || c.kind === 'start') ||
          !controls.includes(c.kind) || (c.kind === 'start' && !detail.objectives.some(o => o.objectiveId === c.objectiveId)) ||
          ((c.kind === 'reply' || c.kind === 'doubt') && !validMessageText(c.text))) throw new InstructionError('invalid');
        const command = c.kind === 'start' ? {kind:c.kind,objectiveId:c.objectiveId} :
          c.kind === 'reply' || c.kind === 'doubt' ? {kind:c.kind,text:c.text} : {kind:c.kind};
        body = JSON.stringify({clientRequestId,expectedRevision,expectedStepId,command});
        if (new TextEncoder().encode(body).length > 8192) throw new InstructionError('invalid');
      }
      signal.throwIfAborted();
      let status: number | undefined;
      try {
        const response = await fetch('/api/education/v1/sessions/'+session.sessionId+'/instruction',{
          method:body ? 'POST':'GET', mode:'same-origin', cache:'no-store', redirect:'error', signal,
          headers:{'x-myra-student-launch':capability,...(body && {'Content-Type':'application/json'})}, ...(body && {body}),
        });
        status = response.status;
        if (status === 401 || status === 403) {
          void response.body?.cancel().catch(()=>{});
          throw new InstructionError('access');
        }
        const invalid = new InstructionError('invalid');
        const length = response.headers.get('content-length');
        if (!response.body || response.redirected || (length !== null && (!/^\d+$/.test(length) || Number(length)>32768))
          || !/^application\/json(?:;\s*charset=utf-8)?$/i.test(response.headers.get('content-type') ?? '')) {
          void response.body?.cancel().catch(()=>{});
          throw invalid;
        }
        const bytes = await readBoundedBody(response.body,length,32768,invalid,signal,()=>signal.throwIfAborted())
          .catch(error => { void response.body?.cancel().catch(()=>{}); throw error; });
        signal.throwIfAborted();
        const data: unknown = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
        if (status === 200 && instructionView(data,room)) return data;
        const error = record(data) && record(data.error) ? data.error : {};
        if (status === 422 && error.code === 'CONTENT_UNAVAILABLE' && text(error.message,500))
          throw new InstructionError('clarify',error.message as string);
        if (status === 504 || (status === 503 && error.code === 'MODEL_UNAVAILABLE')) throw new InstructionError('model');
        if (status === 409 && error.code === 'SESSION_NOT_ACTIVE') throw new InstructionError('inactive');
        throw new InstructionError('refresh');
      } catch (error) {
        if (error instanceof InstructionError) throw error;
        throw new InstructionError(request && error instanceof TypeError && !signal.aborted &&
          (status === undefined || status === 200) ? 'lost' : 'refresh');
      }
    },
    async speech(sessionId: StartSessionResponse['sessionId'], input: SpeechRequest, caller: AbortSignal,
      current: () => boolean): Promise<Uint8Array> {
      const started = performance.now();
      const wallStart = Date.now();
      const deadline = new AbortController();
      const signal = AbortSignal.any([caller, lifetime, deadline.signal]);
      // The caller aborts on invalidation. Recheck ownership even when a late fetch ignores abort.
      function check() {
        let owned = false;
        try { owned = current(); } catch { throw new SpeechError('cancelled'); }
        if (!owned || caller.aborted || lifetime.aborted) throw new SpeechError('cancelled');
        const remaining = 25_000 - Math.max(performance.now() - started, Date.now() - wallStart);
        if (deadline.signal.aborted || remaining <= 0) throw new SpeechError('timeout');
        return remaining;
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      let response: Response | undefined;
      try {
        check();
        if (!issuedId(sessionId, 'session') || !record(input) || !keysWithin(input, ['turnId']) ||
            !Object.hasOwn(input, 'turnId')) throw new SpeechError('invalid');
        const { turnId } = input;
        if (!issuedId(turnId, 'turn')) throw new SpeechError('invalid');
        const url = '/api/education/v1/sessions/' + sessionId + '/voice/speech';
        const init: RequestInit = { method: 'POST', mode: 'same-origin', redirect: 'error', cache: 'no-store',
          headers: { 'x-myra-student-launch': capability, 'Content-Type': 'application/json' },
          signal, body: JSON.stringify({ turnId }) };
        const remaining = check();
        timer = setTimeout(() => deadline.abort(), remaining);
        check();
        response = await fetch(url, init);
        check();
        const bytes = await readSpeechBody(response, signal, check);
        check();
        if (response.status !== 200) throw speechFailure(response.status, bytes);
        if (!isSpeechWave(bytes)) throw new SpeechError('media');
        check();
        return bytes;
      } catch (error) {
        if (response?.body && !response.body.locked) void response.body.cancel().catch(() => {});
        check();
        if (error instanceof SpeechError) throw error;
        throw new SpeechError('transport');
      } finally {
        clearTimeout(timer);
      }
    },
    async startActivity(room: Established, input: StartActivityRequest, caller: AbortSignal, owns: () => boolean) {
      const expires = performance.now() + 8000;
      if (!supportsLamp(room) || room.session.state !== 'active' || !record(input)
        || !keysWithin(input, ['sessionId', 'activityId']) || input.activityId !== lamp.activityId
        || input.sessionId !== room.session.sessionId || !issuedId(input.sessionId, 'session')) throw new ActivityError('local');
      const { sessionId, activityId } = input;
      return activityPost('start', JSON.stringify({ sessionId, activityId }), caller, expires, owns,
        (value): value is StartActivityResponse => publicRun(value, sessionId));
    },
    async completeActivity(room: Established, run: StartActivityResponse, input: CompleteActivityRequest,
      caller: AbortSignal, owns: () => boolean, original: CompletionClock, retry: boolean) {
      const started = performance.now();
      const expires = (retry ? started : Math.min(started, original.started)) + 12_000;
      if (!supportsLamp(room) || (!retry && room.session.state !== 'active') || !issuedId(room.session.sessionId, 'session')
        || !publicRun(run, room.session.sessionId) || original.runId !== run.activityRunId
        || !compatibleRun(run) || !validCompletion(run, input) || original.body !== JSON.stringify(input)) throw new ActivityError('local');
      return activityPost(run.activityRunId + '/complete', original.body, caller, expires, owns,
        (value): value is CompleteActivityResponse => settlement(value, run, input), input, retry ? original : undefined);
    },
    async question(session: StartSessionResponse, topic: GetTopicResponse, input: GetQuestionRequest, caller: AbortSignal) {
      const expires = performance.now() + 10_000;
      if (!record(input) || !keysWithin(input, ['sessionId', 'objectiveId']) || input.sessionId !== session.sessionId)
        throw new AssessmentError('local');
      const objective = input.objectiveId;
      if (objective !== undefined && (!id(objective, 'objective') || !topic.objectives.some(o =>
        o.topicId === session.topicId && o.objectiveId === objective))) throw new AssessmentError('local');
      const suffix = objective ? '/questions?objectiveId=' + encodeURIComponent(objective) : '/questions';
      return assessment(expires, session, topic, caller, suffix, (value): value is GetQuestionResponse =>
        questionProjection(value, topic) && (!objective || value.objectiveId === objective));
    },
    async answer(session: StartSessionResponse, topic: GetTopicResponse, question: GetQuestionResponse,
      input: SubmitAnswerRequest, caller: AbortSignal, recovery?: MessageRecoveryClock & { body: string }) {
      const expires = performance.now() + 10_000;
      if (!questionProjection(question, topic) || !canSubmitQuestion(question) || !record(input)
        || !keysWithin(input, ['questionId', 'questionIssueId', 'answer', 'clientRequestId'])
        || input.questionId !== question.questionId || input.questionIssueId !== question.questionIssueId
        || !uuid(input.clientRequestId) || !validAnswer(question, input.answer)) throw new AssessmentError('local');
      const body = JSON.stringify(input);
      if (new TextEncoder().encode(body).length > 8192 || (recovery && recovery.body !== body)) throw new AssessmentError('local');
      return assessment(expires, session, topic, caller, '/answers', (value): value is SubmitAnswerResponse =>
        grade(value, question), recovery?.body ?? body, recovery);
    },
    async teach(session: StartSessionResponse, input: TeachingInput, caller: AbortSignal): Promise<RequestTeachingResponse> {
      if (caller.aborted || lifetime.aborted || !record(session) || session.state !== 'active'
        || !issuedId(session.sessionId, 'session') || !id(session.topicId, 'topic') || !language(session.requestedLanguage)
        || !record(input) || !keysWithin(input, input.intent === 'hint' ? ['conceptId', 'intent', 'hintLevel'] : ['conceptId', 'intent'])
        || (input.intent !== 'explain' && input.intent !== 'hint')
        || (input.hintLevel !== undefined && ![1, 2, 3].includes(input.hintLevel))
        || !id(input.conceptId, 'concept')) throw new TeachingError('local');
      const body = JSON.stringify({ conceptId: input.conceptId, intent: input.intent, hintLevel: input.hintLevel });
      if (new TextEncoder().encode(body).length > 8192) throw new TeachingError('local');
      return postTeaching('teaching', session, body, caller);
    },
    async message(session: StartSessionResponse, input: PostMessageRequest, caller: AbortSignal, recovery?: MessageRecoveryClock): Promise<PostMessageResponse> {
      if (caller.aborted || lifetime.aborted || !record(session) || session.state !== 'active'
        || !issuedId(session.sessionId, 'session') || !id(session.topicId, 'topic') || !language(session.requestedLanguage)
        || !record(input) || !keysWithin(input, ['message', 'clientRequestId'])
        || typeof input.clientRequestId !== 'string' || input.clientRequestId.length !== 36
        || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.clientRequestId)
        || !validMessageText(input.message)) throw new MessageError('local');
      const body = JSON.stringify({ message: input.message, clientRequestId: input.clientRequestId });
      if (new TextEncoder().encode(body).length > 8192) throw new MessageError('local');
      return postTeaching('messages', session, body, caller, recovery);
    },
    async createSession(input: StartSessionRequest, caller: AbortSignal): Promise<StartSessionResponse> {
      if (caller.aborted || lifetime.aborted || !record(input) || !id(input.topicId, 'topic')
        || !['en', 'mr', 'mixed'].includes(input.requestedLanguage)
        || Object.keys(input).some(key => key !== 'topicId' && key !== 'requestedLanguage')) {
        throw new SessionCreationError('local');
      }
      // Only these two bounded fields are sent. The synthetic route authorizes no lesson IDs.
      const request = { topicId: input.topicId, requestedLanguage: input.requestedLanguage };
      const deadline = new AbortController();
      const signal = AbortSignal.any([caller, lifetime, deadline.signal]);
      const timeoutMs = 5000; // One local SQLite insert and read, without inference.
      const expires = performance.now() + timeoutMs;
      const timer = setTimeout(() => deadline.abort(), timeoutMs);
      try {
        const response = await fetch('/api/education/v1/sessions', {
          method: 'POST', mode: 'same-origin', cache: 'no-store', redirect: 'error', signal,
          headers: { 'Content-Type': 'application/json', 'x-myra-student-launch': capability },
          body: JSON.stringify(request),
        });
        const body: unknown = await response.json();
        const accepted = response.status === 201 && createdSession(body, request) ? body : undefined;
        const rejected = rejectedBeforeCreation(response.status, body);
        if (signal.aborted || performance.now() >= expires) throw new SessionCreationError('unconfirmed');
        if (accepted) return accepted;
        throw new SessionCreationError(rejected ? 'rejected' : 'unconfirmed');
      } catch (error) {
        throw error instanceof SessionCreationError ? error : new SessionCreationError('unconfirmed');
      } finally {
        clearTimeout(timer);
      }
    },
    async progress(input: GetProgressRequest, caller: AbortSignal, current = () => true): Promise<GetProgressResponse> {
      const expires = performance.now() + 5000;
      const timer = new AbortController();
      const signal = AbortSignal.any([caller, lifetime, timer.signal]);
      let handle: ReturnType<typeof setTimeout> | undefined;
      function guard() {
        if (!current() || caller.aborted || lifetime.aborted) throw new ProgressError('cancelled');
        if (signal.aborted || performance.now() >= expires) throw new ProgressError('timeout');
      }
      try {
        guard();
        if (!record(input) || Object.getPrototypeOf(input) !== Object.prototype
          || !keysWithin(input, ['subjectId'])) throw new ProgressError('local');
        const subject: unknown = input.subjectId;
        let url = '/api/education/v1/progress';
        if (subject !== undefined) {
          if (!id(subject, 'subject')) throw new ProgressError('local');
          url += '?subjectId=' + encodeURIComponent(subject);
        }
        const init: RequestInit = { method: 'GET', mode: 'same-origin', redirect: 'error', cache: 'no-store',
          headers: { 'x-myra-student-launch': capability }, signal };
        const remaining = expires - performance.now();
        if (remaining <= 0) throw new ProgressError('timeout');
        handle = setTimeout(() => timer.abort(), remaining);
        guard();
        const response = await fetch(url, init);
        guard();
        const body: unknown = await response.json().catch(error => {
          if (response.status !== 200) return null;
          throw new ProgressError(error instanceof TypeError ? 'network' : 'invalid');
        });
        guard();
        if (response.status !== 200) throw progressFailure(response.status, body);
        if (!progressResponse(body)) throw new ProgressError('invalid');
        guard();
        return body;
      } catch (error) {
        guard();
        throw error instanceof ProgressError ? error : new ProgressError('network');
      } finally {
        if (handle !== undefined) clearTimeout(handle);
      }
    },
    async catalog({ language }: GetCatalogRequest, signal: AbortSignal) {
      if (language !== undefined && !['en', 'mr', 'mixed'].includes(language)) throw new ReadError('invalid');
      const path = 'catalog' + (language ? '?' + new URLSearchParams({ language }) : '');
      return read(path, catalog, signal, data => {
        const subjects = new Set(data.subjects.map(s => s.subjectId));
        if (subjects.size !== data.subjects.length) throw new ReadError('invalid');
        const entries: Membership = [];
        for (const subject of data.subjects) {
          for (const chapter of subject.chapters) entries.push([chapter.chapterId, subject.subjectId]);
        }
        return entries;
      });
    },
    async chapter({ chapterId }: GetChapterRequest, signal: AbortSignal) {
      if (!id(chapterId, 'chapter')) throw new ReadError('invalid');
      return read('chapters/' + chapterId, chapter, signal, data => {
        if (data.chapterId !== chapterId) throw new ReadError('invalid');
        const entries: Membership = [[chapterId, data.subjectId]];
        for (const topic of data.topics) entries.push([topic.topicId, chapterId]);
        return entries;
      });
    },
    async topic({ topicId }: GetTopicRequest, signal: AbortSignal) {
      if (!id(topicId, 'topic')) throw new ReadError('invalid');
      return read('topics/' + topicId, topic, signal, data => {
        if (data.topicId !== topicId) throw new ReadError('invalid');
        return [[topicId, data.chapterId]];
      });
    },
  };
}
export type EducationClient = ReturnType<typeof createEducationClient>;
