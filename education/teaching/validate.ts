import type { Language } from '../../shared/education/contracts.v1';
import { obviousPromptInjection, obviousUnsafeOrOverride } from './policy';
import type { ModelDraft, StrategyDecision, TeachingCandidate, TeachingContext, TeachingQuestionCandidate, TeachingRequest } from './types';

const BASE_DRAFT_KEYS = ['explanation', 'responseLanguage'];
const MARATHI_MARKER = /(?:आहे|आणि|नाही|करा|पहा|चला|मध्ये|काय|धडा|मदत|म्हणजे|अर्धा|समान|उजळते|नमुन्यात|दिव्याकडे)/u;

export function validateTeachingContext(context: TeachingContext, request: TeachingRequest): void {
  const topicId = context.session.topicId;
  const boundedId = (value: string) => value.length <= 160 && !/\s/.test(value);
  if (context.session.state !== 'active' || !/^session:[^\s]+$/.test(context.session.sessionId)
    || !/^turn:[^\s]+$/.test(context.turnId) || !/^[^:\s]+:topic:[^\s]+$/.test(topicId)
    || !/^[^:\s]+:chapter:[^\s]+$/.test(context.chapterId)
    || !['en', 'mr', 'mixed'].includes(context.requestedLanguage)
    || context.session.requestedLanguage !== context.requestedLanguage
    || !request || !['in_scope', 'off_topic', 'unsafe'].includes(request.scope)
    || !['introduce', 'explain', 'example', 'steps', 'hint', 'check', 'review', 'follow_up', 'activity'].includes(request.purpose)
    || !['correct', 'incorrect', 'unknown'].includes(context.learning.lastAnswer)
    || !['verified', 'synthetic', 'unavailable'].includes(context.contentAvailability)
    || typeof context.assessment?.protected !== 'boolean'
    || typeof request.studentMessage !== 'string' || !request.studentMessage.trim() || request.studentMessage.length > 2_000
    || !Number.isInteger(context.learning.hintsUsed) || context.learning.hintsUsed < 0 || context.learning.hintsUsed > 3
    || ![1, 2, 3].includes(context.learning.difficulty)
    || (context.learning.misconceptionCode !== undefined && context.learning.misconceptionCode.length > 80)
    || ![context.session.sessionId, context.turnId, topicId, context.chapterId].every(boundedId)) throw new Error('Invalid teaching context.');
  if (context.concepts.length > 20 || context.objectives.length > 20 || context.evidence.length > 4
    || context.verifiedRefs.length > 4 || context.assetCandidates.length > 6 || context.activityCandidates.length > 6
    || (context.questionCandidates?.length ?? 0) > 6) {
    throw new Error('Teaching context exceeds limits.');
  }
  const objectives = new Set(context.objectives.map((item) => item.objectiveId));
  if (context.objectives.some((item) => item.topicId !== topicId || !boundedId(item.objectiveId))
    || context.concepts.some((item) => item.topicId !== topicId || !boundedId(item.conceptId)
      || item.objectiveIds.some((id) => !objectives.has(id)))) {
    throw new Error('Teaching context has unrelated concepts or objectives.');
  }
  if (request.conceptId && !context.concepts.some((item) => item.conceptId === request.conceptId)) throw new Error('Concept is not in the active topic.');
  if (request.objectiveId && !objectives.has(request.objectiveId)) throw new Error('Objective is not in the active topic.');
  if (context.evidence.some((item) => item.topicId !== topicId || item.text.length > 700
    || !item.text.trim() || !['verified', 'synthetic'].includes(item.reviewStatus)
    || item.objectiveIds.some((id) => !objectives.has(id)))) throw new Error('Invalid curriculum evidence.');
  if (context.verifiedRefs.some((ref) => ref.verificationStatus !== 'verified' || !ref.reviewedAt
    || ref.reviewedByRole !== 'curriculum_reviewer' || ref.chapterId !== context.chapterId
    || !boundedId(ref.referenceId) || ref.source.title.length > 160 || ref.source.edition.length > 80
    || ref.reviewedAt.length > 40 || JSON.stringify(ref.location).length > 160)) {
    throw new Error('Invalid verified curriculum references.');
  }
  if (context.evidence.some((item) => item.reviewStatus === 'verified'
    && !context.verifiedRefs.some((ref) => ref.referenceId === item.referenceId))) {
    throw new Error('Verified evidence lacks provenance.');
  }
  if (context.contentAvailability === 'verified' && !context.evidence.some((item) => item.reviewStatus === 'verified')) {
    throw new Error('Verified content has no verified evidence.');
  }
  const candidates = [...context.assetCandidates, ...context.activityCandidates];
  if (candidates.some((item) => item.topicId !== topicId || !boundedId(item.id)
    || (item.conceptId && !context.concepts.some((concept) => concept.conceptId === item.conceptId)))) {
    throw new Error('Recommendation candidate is outside the active topic.');
  }
  if (context.questionCandidates?.some((item) => item.topicId !== topicId || !boundedId(item.questionId)
    || !objectives.has(item.objectiveId) || typeof item.prompt !== 'string'
    || !item.prompt.trim() || item.prompt.length > 300 || typeof item.approved !== 'boolean'
    || obviousUnsafeOrOverride(item.prompt) || obviousPromptInjection(item.prompt))) {
    throw new Error('Question candidate is outside the approved teaching context.');
  }
}

export function approvedCandidates<Id extends string>(items: TeachingCandidate<Id>[], request: TeachingRequest): TeachingCandidate<Id>[] {
  return items.filter((item) => item.approved && (!item.conceptId || item.conceptId === request.conceptId));
}

export function approvedQuestions(items: TeachingQuestionCandidate[] | undefined, request: TeachingRequest): TeachingQuestionCandidate[] {
  return (items ?? []).filter((item) => item.approved && (!request.objectiveId || item.objectiveId === request.objectiveId));
}

export function parseModelDraft(raw: string, decision: StrategyDecision, assetCount: number, activityCount: number, questionCount: number): ModelDraft {
  if (raw.length > 8_000) throw new Error('Model draft is too large.');
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error('Invalid model JSON.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid model draft.');
  const draft = value as Record<string, unknown>;
  const allowed = new Set(BASE_DRAFT_KEYS);
  if (decision.strategy === 'progressive_hint') allowed.add('hintText');
  if (['check_understanding', 'follow_up'].includes(decision.strategy) && questionCount > 0) allowed.add('questionCandidateIndex');
  if (assetCount > 0) allowed.add('assetCandidateIndex');
  if (decision.strategy === 'activity_suggestion' && activityCount > 0) allowed.add('activityCandidateIndex');
  if (Object.keys(draft).some((key) => !allowed.has(key))
    || typeof draft.explanation !== 'string' || !draft.explanation.trim() || draft.explanation.length > 900
    || !['en', 'mr', 'mixed'].includes(String(draft.responseLanguage))) throw new Error('Invalid model draft fields.');
  if (decision.strategy === 'progressive_hint' && draft.hintText === undefined) throw new Error('Missing hint.');
  if (['check_understanding', 'follow_up'].includes(decision.strategy) && questionCount > 0
    && draft.questionCandidateIndex === undefined) throw new Error('Missing approved question selection.');
  for (const key of ['hintText']) {
    if (draft[key] !== undefined && (typeof draft[key] !== 'string' || !(draft[key] as string).trim() || (draft[key] as string).length > 300)) {
      throw new Error('Invalid model draft wording.');
    }
  }
  for (const [key, count] of [['assetCandidateIndex', assetCount], ['activityCandidateIndex', activityCount],
    ['questionCandidateIndex', questionCount]] as const) {
    if (draft[key] !== undefined && (!Number.isInteger(draft[key]) || (draft[key] as number) < 0 || (draft[key] as number) >= count)) {
      throw new Error('Invalid model candidate selection.');
    }
  }
  const wording = [draft.explanation, draft.hintText].filter((item): item is string => typeof item === 'string').join(' ');
  if (obviousPromptInjection(wording) || obviousUnsafeOrOverride(wording)
    || /(?:https?:\/\/|file:\/\/|[A-Za-z]:\\|\b[A-Za-z0-9_-]+:(?:subject|chapter|topic|concept|objective|lesson|activity|game|question|video|scene|animation|asset|rendition|reference):\S+)/i.test(wording)
    || /(?:your score is|you (?:have )?mastered|you unlocked|i am (?:a |your )?human teacher|tell me your (?:address|phone number|password))/i.test(wording)) {
    throw new Error('Unsafe model wording.');
  }
  for (const match of wording.matchAll(/\b(\d{1,3})\s*([+*\-])\s*(\d{1,3})\s*=\s*(\d{1,6})\b/g)) {
    const left = Number(match[1]);
    const right = Number(match[3]);
    const actual = Number(match[4]);
    const expected = match[2] === '+' ? left + right : match[2] === '*' ? left * right : left - right;
    if (actual !== expected) throw new Error('Incorrect arithmetic in model wording.');
  }
  return draft as unknown as ModelDraft;
}

/** Conservative script and lexical check; it is not a human quality review. */
export function checkDeliveredLanguage(text: string, declared: Language): Language | null {
  const latin = /[A-Za-z]/.test(text);
  const devanagari = /[\u0900-\u097F]/u.test(text);
  const marathiMarker = MARATHI_MARKER.test(text);
  const devanagariCount = (text.match(/[\u0900-\u097F]/gu) ?? []).length;
  if (declared === 'en' && latin && !devanagari) return 'en';
  if (declared === 'mr' && devanagariCount >= 10 && marathiMarker && !latin) return 'mr';
  if (declared === 'mixed' && latin && devanagariCount >= 10 && marathiMarker) return 'mixed';
  return null;
}
