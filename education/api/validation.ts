import type { Request } from 'express';
import type { StudentAnswer, SubmitAnswerRequest, StartSessionRequest, StartActivityRequest,
  CompleteActivityRequest, SelectAssetRequest, PostMessageRequest, RequestTeachingRequest, Language } from '../../shared/education/contracts.v1';

export class RequestValidationError extends Error {}
const id = (kind: string) => new RegExp(`^[A-Za-z0-9_-]+:${kind}:[A-Za-z0-9_-]{1,120}$`);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function identifier(value: unknown, kind: string): string {
  if (typeof value !== 'string' || !id(kind).test(value) || value.length > 160) throw new RequestValidationError();
  return value;
}
export function sessionId(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('session:') || !uuid.test(value.slice(8))) throw new RequestValidationError();
  return value;
}
export function questionIssueId(value: unknown): `issue:${string}` {
  if (typeof value !== 'string' || !value.startsWith('issue:') || !uuid.test(value.slice(6))) throw new RequestValidationError();
  return value as `issue:${string}`;
}
export function activityRunId(value: unknown): `run:${string}` {
  if (typeof value !== 'string' || !value.startsWith('run:') || !uuid.test(value.slice(4))) throw new RequestValidationError();
  return value as `run:${string}`;
}
export function query(req: Request, allowed: string[]): URLSearchParams {
  const params = new URL(req.originalUrl, 'http://127.0.0.1').searchParams;
  for (const [key] of params) if (!allowed.includes(key) || params.getAll(key).length !== 1) throw new RequestValidationError();
  return params;
}
export function language(value: unknown): Language {
  if (value !== 'en' && value !== 'mr' && value !== 'mixed') throw new RequestValidationError();
  return value;
}
function object(value: unknown, required: string[], optional: string[] = []): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) throw new RequestValidationError();
  const row = value as Record<string, unknown>;
  if (required.some((key) => !Object.hasOwn(row, key))
    || Object.keys(row).some((key) => !required.includes(key) && !optional.includes(key))) throw new RequestValidationError();
  return row;
}
export function startSession(value: unknown): StartSessionRequest {
  const row = object(value, ['topicId', 'requestedLanguage'], ['lessonId']);
  return { topicId: identifier(row.topicId, 'topic') as StartSessionRequest['topicId'],
    requestedLanguage: language(row.requestedLanguage),
    ...(row.lessonId === undefined ? {} : { lessonId: identifier(row.lessonId, 'lesson') as StartSessionRequest['lessonId'] }) };
}
export function message(value: unknown): PostMessageRequest {
  const row = object(value, ['message', 'clientRequestId']);
  if (typeof row.message !== 'string' || !row.message.trim() || row.message.length > 2000
    || typeof row.clientRequestId !== 'string' || !uuid.test(row.clientRequestId)) throw new RequestValidationError();
  return { message: row.message, clientRequestId: row.clientRequestId };
}
export function teaching(value: unknown): RequestTeachingRequest {
  const row = object(value, ['conceptId', 'intent'], ['hintLevel']);
  if (row.intent !== 'explain' && row.intent !== 'hint') throw new RequestValidationError();
  if (row.hintLevel !== undefined && (row.intent !== 'hint' || ![1, 2, 3].includes(row.hintLevel as number))) throw new RequestValidationError();
  return { conceptId: identifier(row.conceptId, 'concept') as RequestTeachingRequest['conceptId'],
    intent: row.intent, ...(row.hintLevel === undefined ? {} : { hintLevel: row.hintLevel as 1 | 2 | 3 }) };
}
function studentAnswer(value: unknown): StudentAnswer {
  const item = object(value, ['kind'], ['optionId', 'text', 'itemIds']);
  let response: StudentAnswer;
  if (item.kind === 'choice') {
    object(item, ['kind', 'optionId']);
    if (typeof item.optionId !== 'string' || !item.optionId || item.optionId.length > 160) throw new RequestValidationError();
    response = { kind: 'choice', optionId: item.optionId };
  } else if (item.kind === 'text') {
    object(item, ['kind', 'text']);
    if (typeof item.text !== 'string' || !item.text.trim() || item.text.length > 1000) throw new RequestValidationError();
    response = { kind: 'text', text: item.text };
  } else if (item.kind === 'arrangement') {
    object(item, ['kind', 'itemIds']);
    if (!Array.isArray(item.itemIds) || item.itemIds.length < 1 || item.itemIds.length > 20
      || item.itemIds.some((entry) => typeof entry !== 'string' || !entry || entry.length > 160)
      || new Set(item.itemIds).size !== item.itemIds.length) throw new RequestValidationError();
    response = { kind: 'arrangement', itemIds: item.itemIds };
  } else throw new RequestValidationError();
  return response;
}
export function answer(value: unknown): SubmitAnswerRequest {
  const row = object(value, ['questionId', 'questionIssueId', 'answer', 'clientRequestId']);
  if (typeof row.clientRequestId !== 'string' || !uuid.test(row.clientRequestId)) throw new RequestValidationError();
  return { questionId: identifier(row.questionId, 'question') as SubmitAnswerRequest['questionId'],
    questionIssueId: questionIssueId(row.questionIssueId), answer: studentAnswer(row.answer), clientRequestId: row.clientRequestId };
}
export function selectAssetRequest(value: unknown): SelectAssetRequest {
  const row = object(value, ['topicId', 'requestedLanguage', 'purpose'], ['conceptId']);
  if (row.purpose !== 'explain' && row.purpose !== 'hint' && row.purpose !== 'review') throw new RequestValidationError();
  return { topicId: identifier(row.topicId, 'topic') as SelectAssetRequest['topicId'],
    requestedLanguage: language(row.requestedLanguage), purpose: row.purpose,
    ...(row.conceptId === undefined ? {} : { conceptId: identifier(row.conceptId, 'concept') as SelectAssetRequest['conceptId'] }) };
}
export function startActivityRequest(value: unknown): StartActivityRequest {
  const row = object(value, ['sessionId', 'activityId']);
  return { sessionId: sessionId(row.sessionId) as StartActivityRequest['sessionId'],
    activityId: identifier(row.activityId, 'activity') as StartActivityRequest['activityId'] };
}
export function completeActivityRequest(value: unknown): CompleteActivityRequest {
  const row = object(value, ['clientRequestId', 'responses', 'completion']);
  if (typeof row.clientRequestId !== 'string' || !uuid.test(row.clientRequestId)
    || (row.completion !== 'complete' && row.completion !== 'incomplete')
    || !Array.isArray(row.responses) || row.responses.length > 20) throw new RequestValidationError();
  const responses = row.responses.map((value) => {
    const item = object(value, ['questionId', 'answer']);
    return { questionId: identifier(item.questionId, 'question') as CompleteActivityRequest['responses'][number]['questionId'],
      answer: studentAnswer(item.answer) };
  });
  if (new Set(responses.map((item) => item.questionId)).size !== responses.length) throw new RequestValidationError();
  return { clientRequestId: row.clientRequestId, completion: row.completion, responses };
}
