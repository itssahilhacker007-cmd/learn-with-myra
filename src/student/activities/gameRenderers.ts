import type { ActivityId, GameId, TopicId, QuestionDelivery, StudentAnswer } from '../../../shared/education/contracts.v1';

export interface Presentation {
  activityId: ActivityId;
  gameId: GameId;
  topicId: TopicId;
  questions: readonly QuestionDelivery[];
}

const lamp = {
  activityId: 'demo:activity:lamp-practice',
  gameId: 'demo:game:lamp-practice',
  topicId: 'demo:topic:lamp-globe-model',
  objectiveId: 'demo:objective:describe-light',
} as const;

type Selection =
  | { kind: 'learning-cards'; label: 'Lamp Practice'; questions: readonly QuestionDelivery[] }
  | { kind: 'unsupported'; reason: 'game' | 'activity' | 'topic' | 'variant' | 'invalid' };

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
}

function exact(value: object, fields: string[]) {
  return Object.keys(value).length === fields.length && fields.every(key => Object.hasOwn(value, key));
}

function text(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length <= max && !!value.trim();
}

function validItems(items: unknown, key: 'optionId' | 'itemId') {
  if (!Array.isArray(items) || items.length < 2 || items.length > 12) return false;
  const ids = new Set<string>();
  for (const item of items) {
    if (!record(item) || !exact(item, [key, 'label']) || !text(item.label, 200)) return false;
    const id = item[key];
    if (typeof id !== 'string' || !/^[A-Za-z0-9._-]{1,160}$/.test(id) || ids.has(id)) return false;
    ids.add(id);
  }
  return true;
}

const fields = ['questionId', 'objectiveId', 'prompt', 'answerKind'];
function validQuestion(q: Record<string, unknown>): boolean {
  // Delivery permits a longer public ID than the separate completion request grammar.
  if (!text(q.questionId, 160) || !/^demo:question:[^\s]+$/.test(q.questionId)
    || q.objectiveId !== lamp.objectiveId || !text(q.prompt, 700)) return false;
  switch (q.answerKind) {
    case 'choice': return exact(q, [...fields, 'options']) && validItems(q.options, 'optionId');
    case 'text': return exact(q, fields);
    case 'arrangement': return exact(q, [...fields, 'arrangementItems']) && validItems(q.arrangementItems, 'itemId');
    default: return false;
  }
}

export function selectRenderer(input: unknown): Selection {
  const invalid = { kind: 'unsupported', reason: 'invalid' } as const;
  if (!record(input) || !exact(input, ['activityId', 'gameId', 'topicId', 'questions'])) return invalid;
  if (input.gameId !== lamp.gameId) return { kind: 'unsupported', reason: 'game' };
  if (input.activityId !== lamp.activityId) return { kind: 'unsupported', reason: 'activity' };
  if (input.topicId !== lamp.topicId) return { kind: 'unsupported', reason: 'topic' };
  const questions = input.questions;
  if (!Array.isArray(questions) || questions.length < 1 || questions.length > 20) return invalid;
  const seen = new Set<string>();
  for (const q of questions) {
    if (!record(q) || typeof q.questionId !== 'string' || seen.has(q.questionId)) return invalid;
    if (q.answerKind !== 'choice' && q.answerKind !== 'text' && q.answerKind !== 'arrangement') {
      return { kind: 'unsupported', reason: 'variant' };
    }
    if (!validQuestion(q)) return invalid;
    seen.add(q.questionId);
  }
  return { kind: 'learning-cards', label: 'Lamp Practice', questions };
}

// Raw text remains editable even when it is not a usable answer.
// An arrangement draft exists only after a move or deliberate confirmation.
export type Draft = string | Exclude<StudentAnswer, { kind: 'text' }>;
export const textLimit = 1000;

export function answerFor(question: QuestionDelivery, draft: Draft | undefined): StudentAnswer | undefined {
  if (question.answerKind === 'text') {
    return text(draft, textLimit) ? { kind: 'text', text: draft } : undefined;
  }
  if (!draft || typeof draft === 'string') return;
  if (question.answerKind === 'choice' && draft.kind === 'choice'
    && question.options.some(option => option.optionId === draft.optionId)) {
    return { kind: 'choice', optionId: draft.optionId };
  }
  if (question.answerKind === 'arrangement' && draft.kind === 'arrangement'
    && Array.isArray(draft.itemIds) && draft.itemIds.length === question.arrangementItems.length
    && question.arrangementItems.every(item => draft.itemIds.includes(item.itemId))) {
    return { kind: 'arrangement', itemIds: [...draft.itemIds] };
  }
}
