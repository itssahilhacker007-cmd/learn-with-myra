import { randomUUID } from 'node:crypto';
import type { QuestionDelivery, QuestionId, StudentAnswer, SubjectId } from '../../shared/education/contracts.v1';
import { CurriculumIndex } from '../curriculum/index';
import { requireAuthorizedLearner, type AuthorizedLearnerContext } from './identity';
import { getOwnedSession, type StoredSession } from './sessionRepo';
import type { StudentDatabase } from './sqlite';
import { writeTransaction } from './transaction';

export class QuestionError extends Error {
  constructor(readonly code: 'INVALID_QUESTION' | 'SESSION_NOT_ACTIVE' | 'ISSUE_OUTSTANDING' | 'ISSUE_NOT_FOUND') {
    super(code);
  }
}

export interface BackendQuestion {
  readonly delivery: QuestionDelivery;
  readonly subjectId: SubjectId;
  readonly assessmentRuleVersion: string;
}

function onlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}
function validChoices(value: unknown, idKey: 'optionId' | 'itemId'): boolean {
  if (!Array.isArray(value) || value.length < 2 || value.length > 12) return false;
  const ids = new Set<string>();
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') return false;
    const item = raw as Record<string, unknown>;
    if (!onlyKeys(item, [idKey, 'label']) || typeof item[idKey] !== 'string'
      || !/^[A-Za-z0-9._-]{1,160}$/.test(item[idKey]) || typeof item.label !== 'string'
      || !item.label.trim() || item.label.length > 200 || ids.has(item[idKey])) return false;
    ids.add(item[idKey]);
  }
  return true;
}

/** Checks the projection itself so private scoring material cannot ride along as extra fields. */
export function validQuestionDelivery(value: unknown): value is QuestionDelivery {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  if (typeof item.questionId !== 'string' || !/^[^:\s]+:question:[^\s]+$/.test(item.questionId)
    || item.questionId.length > 160 || typeof item.objectiveId !== 'string'
    || !/^[^:\s]+:objective:[^\s]+$/.test(item.objectiveId) || item.objectiveId.length > 160
    || typeof item.prompt !== 'string' || !item.prompt.trim() || item.prompt.length > 700) return false;
  if (item.answerKind === 'choice') return onlyKeys(item,
    ['questionId', 'objectiveId', 'prompt', 'answerKind', 'options']) && validChoices(item.options, 'optionId');
  if (item.answerKind === 'arrangement') return onlyKeys(item,
    ['questionId', 'objectiveId', 'prompt', 'answerKind', 'arrangementItems'])
    && validChoices(item.arrangementItems, 'itemId');
  return item.answerKind === 'text' && onlyKeys(item, ['questionId', 'objectiveId', 'prompt', 'answerKind']);
}

export function validAnswerForQuestion(question: QuestionDelivery, answer: StudentAnswer): boolean {
  if (!answer || typeof answer !== 'object' || answer.kind !== question.answerKind) return false;
  const raw = answer as unknown as Record<string, unknown>;
  if (answer.kind === 'choice') return onlyKeys(raw, ['kind', 'optionId'])
    && question.answerKind === 'choice' && question.options.some((item) => item.optionId === answer.optionId);
  if (answer.kind === 'text') return onlyKeys(raw, ['kind', 'text'])
    && typeof answer.text === 'string' && answer.text.trim().length > 0 && answer.text.length <= 2_000;
  if (answer.kind === 'arrangement' && question.answerKind === 'arrangement') {
    return onlyKeys(raw, ['kind', 'itemIds']) && Array.isArray(answer.itemIds)
      && answer.itemIds.length === question.arrangementItems.length
      && new Set(answer.itemIds).size === answer.itemIds.length
      && answer.itemIds.every((id) => question.arrangementItems.some((item) => item.itemId === id));
  }
  return false;
}

/** Configured by the backend assessment source; no answer key enters the delivery object. */
export class QuestionCatalog {
  readonly #entries: Map<QuestionId, BackendQuestion>;
  constructor(readonly index: CurriculumIndex, entries: readonly BackendQuestion[]) {
    this.#entries = new Map();
    for (const entry of entries) {
      const delivery = entry.delivery;
      if (!validQuestionDelivery(delivery)
        || !/^[A-Za-z0-9._-]{1,64}$/.test(entry.assessmentRuleVersion)
        || this.#entries.has(delivery.questionId)) throw new QuestionError('INVALID_QUESTION');
      this.#entries.set(delivery.questionId, structuredClone(entry));
    }
  }
  get(questionId: QuestionId): BackendQuestion {
    const entry = this.#entries.get(questionId);
    if (!entry) throw new QuestionError('INVALID_QUESTION');
    return structuredClone(entry);
  }
}

export interface StoredIssue {
  issueId: string; learnerId: string; sessionId: string; questionId: QuestionId;
  objectiveId: QuestionDelivery['objectiveId']; answerKind: QuestionDelivery['answerKind'];
  curriculumDigest: string; assessmentRuleVersion: string; state: 'issued' | 'answered' | 'expired';
  issuedAtMs: number; expiresAtMs: number;
}

function mapIssue(row: Record<string, unknown>): StoredIssue {
  return { issueId: row.issue_id as string, learnerId: row.learner_id as string,
    sessionId: row.session_id as string, questionId: row.question_id as QuestionId,
    objectiveId: row.objective_id as QuestionDelivery['objectiveId'],
    answerKind: row.answer_kind as QuestionDelivery['answerKind'],
    curriculumDigest: row.curriculum_digest as string, assessmentRuleVersion: row.assessment_rule_version as string,
    state: row.state as StoredIssue['state'], issuedAtMs: row.issued_at_ms as number,
    expiresAtMs: row.expires_at_ms as number };
}

export function requireActiveCurriculumSession(db: StudentDatabase, context: AuthorizedLearnerContext,
  sessionId: string, index: CurriculumIndex, nowMs: number): StoredSession {
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) throw new QuestionError('INVALID_QUESTION');
  const session = getOwnedSession(db, context, sessionId);
  if (session.state !== 'active' || nowMs < session.startedAtMs || nowMs >= session.expiresAtMs) {
    throw new QuestionError('SESSION_NOT_ACTIVE');
  }
  if (session.curriculumDigest !== index.digest || session.curriculumPackageId !== index.packageId
    || session.curriculumContentVersion !== index.contentVersion) throw new QuestionError('INVALID_QUESTION');
  return session;
}

/** Returns only the approved learner-facing question projection. The issue ID remains internal. */
export function issueQuestion(db: StudentDatabase, context: AuthorizedLearnerContext,
  catalog: QuestionCatalog, sessionId: string, questionId: QuestionId,
  nowMs: number, ttlMs: number): QuestionDelivery {
  const learnerId = requireAuthorizedLearner(db, context);
  if (!Number.isSafeInteger(ttlMs) || ttlMs < 1 || ttlMs > 86_400_000) throw new QuestionError('INVALID_QUESTION');
  const entry = catalog.get(questionId);
  writeTransaction(db, () => {
    const session = requireActiveCurriculumSession(db, context, sessionId, catalog.index, nowMs);
    catalog.index.scope({ subjectId: entry.subjectId, chapterId: session.chapterId, topicId: session.topicId,
      objectiveId: entry.delivery.objectiveId });
    if (session.objectiveId !== null && session.objectiveId !== entry.delivery.objectiveId) {
      throw new QuestionError('INVALID_QUESTION');
    }
    const expiresAtMs = Math.min(session.expiresAtMs, nowMs + ttlMs);
    if (!Number.isSafeInteger(expiresAtMs) || expiresAtMs <= nowMs) throw new QuestionError('INVALID_QUESTION');
    db.prepare("UPDATE question_issues SET state = 'expired' WHERE learner_id = ? AND session_id = ? AND state = 'issued' AND expires_at_ms <= ?")
      .run(learnerId, sessionId, nowMs);
    const existing = db.prepare("SELECT 1 FROM question_issues WHERE learner_id = ? AND session_id = ? AND question_id = ? AND state = 'issued'")
      .get(learnerId, sessionId, questionId);
    if (existing) throw new QuestionError('ISSUE_OUTSTANDING');
    db.prepare(`INSERT INTO question_issues(issue_id, learner_id, session_id, question_id, objective_id,
      answer_kind, curriculum_digest, assessment_rule_version, state, issued_at_ms, expires_at_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'issued', ?, ?)`).run(`issue:${randomUUID()}`, learnerId, sessionId,
      questionId, entry.delivery.objectiveId, entry.delivery.answerKind, catalog.index.digest,
      entry.assessmentRuleVersion, nowMs, expiresAtMs);
  });
  return structuredClone(entry.delivery);
}

export function getCurrentOwnedIssue(db: StudentDatabase, context: AuthorizedLearnerContext,
  sessionId: string, questionId: QuestionId, nowMs: number): StoredIssue {
  const learnerId = requireAuthorizedLearner(db, context);
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) throw new QuestionError('INVALID_QUESTION');
  const row = db.prepare(`SELECT * FROM question_issues WHERE learner_id = ? AND session_id = ?
    AND question_id = ? AND state = 'issued' AND issued_at_ms <= ? AND expires_at_ms > ?`)
    .get(learnerId, sessionId, questionId, nowMs, nowMs);
  if (!row) throw new QuestionError('ISSUE_NOT_FOUND');
  return mapIssue(row);
}
