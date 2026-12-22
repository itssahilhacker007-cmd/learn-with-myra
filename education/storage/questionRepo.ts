import { issuanceDefinition } from '../assessment/catalog';
import { contentSeal, recordQuestionExposure } from '../instruction/exposureRepo';
import { randomUUID } from 'node:crypto';
import type { GetQuestionResponse, QuestionDelivery, QuestionId, QuestionIssueId, StudentAnswer, SubjectId,
  ObjectiveId } from '../../shared/education/contracts.v1';
import { CurriculumIndex } from '../curriculum/index';
import { requireAuthorizedLearner, type AuthorizedLearnerContext } from './identity';
import { getOwnedSession, type StoredSession } from './sessionRepo';
import type { StudentDatabase } from './sqlite';
import { writeTransaction } from './transaction';

export class QuestionError extends Error {
  constructor(readonly code: 'INVALID_QUESTION' | 'SESSION_NOT_ACTIVE' | 'ISSUE_OUTSTANDING'
    | 'ISSUE_NOT_FOUND' | 'ISSUE_OBJECTIVE_CONFLICT' | 'INCONSISTENT_ISSUES') {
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
  list(): BackendQuestion[] { return Array.from(this.#entries.values(), (entry) => structuredClone(entry)); }
}

export function issuanceSeal(catalog: QuestionCatalog, entry: BackendQuestion): string | null {
  const id = entry.delivery.questionId;
  const local = issuanceDefinition(catalog, id);
  if (!local && entry.assessmentRuleVersion === 'synthetic-1') return null;
  const admitted = catalog.index.instructionalCatalogs()?.assessment?.get(id);
  const definition = local ?? admitted;
  if (!definition || definition.ruleVersion !== entry.assessmentRuleVersion
    || definition.subjectId !== entry.subjectId || definition.objectiveId !== entry.delivery.objectiveId
    || !Object.values(definition.publicByLanguage).some(value =>
      contentSeal('delivery', value) === contentSeal('delivery', entry.delivery))) throw new QuestionError('INVALID_QUESTION');
  const seal = contentSeal('question', definition);
  if (admitted && contentSeal('question', admitted) !== seal) throw new QuestionError('INCONSISTENT_ISSUES');
  return seal;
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
    recordQuestionExposure(db,catalog.index,learnerId,entry.delivery.objectiveId,questionId,nowMs);
    const existing = db.prepare("SELECT 1 FROM question_issues WHERE learner_id = ? AND session_id = ? AND state = 'issued'")
      .get(learnerId, sessionId);
    if (existing) throw new QuestionError('ISSUE_OUTSTANDING');
    db.prepare(`INSERT INTO question_issues(issue_id, learner_id, session_id, question_id, objective_id,
      answer_kind, curriculum_digest, assessment_rule_version, state, issued_at_ms, expires_at_ms, assessment_definition_seal)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'issued', ?, ?, ?)`).run(`issue:${randomUUID()}`, learnerId, sessionId,
      questionId, entry.delivery.objectiveId, entry.delivery.answerKind, catalog.index.digest,
      entry.assessmentRuleVersion, nowMs, expiresAtMs, issuanceSeal(catalog, entry));
  });
  return structuredClone(entry.delivery);
}

/** Atomic session-wide recovery or issuance across separate SQLite connections. */
export function getOrIssueQuestion(db: StudentDatabase, context: AuthorizedLearnerContext,
  catalog: QuestionCatalog, sessionId: string, objectiveId: ObjectiveId | undefined,
  assessmentRuleVersion: string, nowMs: number, ttlMs: number): GetQuestionResponse {
  return writeTransaction(db, () => getOrIssueQuestionInTransaction(db,context,catalog,sessionId,objectiveId,
    assessmentRuleVersion,nowMs,ttlMs));
}

export function getOrIssueQuestionInTransaction(db:StudentDatabase,context:AuthorizedLearnerContext,
  catalog:QuestionCatalog,sessionId:string,objectiveId:ObjectiveId|undefined,assessmentRuleVersion:string,
  nowMs:number,ttlMs:number):GetQuestionResponse {
  if (!db.isTransaction || !Number.isSafeInteger(ttlMs) || ttlMs < 1 || ttlMs > 86_400_000
    || !Number.isSafeInteger(nowMs) || nowMs < 0) throw new QuestionError('INVALID_QUESTION');
    const learnerId = requireAuthorizedLearner(db, context);
    const index = catalog.index;
    const session = requireActiveCurriculumSession(db, context, sessionId, index, nowMs);
    const objectives = new Set(index.objectivesFor(session.topicId).map((item) => item.objectiveId));
    if (objectiveId && (!objectives.has(objectiveId)
      || (session.objectiveId !== null && session.objectiveId !== objectiveId))) throw new QuestionError('INVALID_QUESTION');
    db.prepare("UPDATE question_issues SET state = 'expired' WHERE learner_id = ? AND session_id = ? AND state = 'issued' AND expires_at_ms <= ?")
      .run(learnerId, sessionId, nowMs);
    const outstanding = db.prepare("SELECT * FROM question_issues WHERE learner_id = ? AND session_id = ? AND state = 'issued'")
      .all(learnerId, sessionId) as Array<Record<string, unknown>>;
    if (outstanding.length > 1) throw new QuestionError('INCONSISTENT_ISSUES');
    if (outstanding.length === 1) {
      const issue = mapIssue(outstanding[0]);
      if (issue.issuedAtMs > nowMs || issue.expiresAtMs <= nowMs
        || (objectiveId && objectiveId !== issue.objectiveId)) {
        if (objectiveId && objectiveId !== issue.objectiveId) throw new QuestionError('ISSUE_OBJECTIVE_CONFLICT');
        throw new QuestionError('INCONSISTENT_ISSUES');
      }
      let entry: BackendQuestion;
      try { entry = catalog.get(issue.questionId); }
      catch (error) {
        if (error instanceof QuestionError && error.code === 'INVALID_QUESTION') {
          throw new QuestionError('INCONSISTENT_ISSUES');
        }
        throw error;
      }
      if ((outstanding[0].assessment_definition_seal !== null
        && outstanding[0].assessment_definition_seal !== issuanceSeal(catalog, entry))
        || issue.curriculumDigest !== index.digest || issue.assessmentRuleVersion !== assessmentRuleVersion
        || entry.assessmentRuleVersion !== issue.assessmentRuleVersion
        || entry.delivery.objectiveId !== issue.objectiveId || entry.delivery.answerKind !== issue.answerKind
        || (session.objectiveId !== null && session.objectiveId !== issue.objectiveId)) {
        throw new QuestionError('INCONSISTENT_ISSUES');
      }
      index.scope({ subjectId: entry.subjectId, chapterId: session.chapterId,
        topicId: session.topicId, objectiveId: issue.objectiveId });
      recordQuestionExposure(db,index,learnerId,entry.delivery.objectiveId,issue.questionId,nowMs);
      return { ...entry.delivery, questionIssueId: issue.issueId as QuestionIssueId };
    }
    const eligible = catalog.list().filter((entry) => {
      if (entry.assessmentRuleVersion !== assessmentRuleVersion || !objectives.has(entry.delivery.objectiveId)
        || (objectiveId && entry.delivery.objectiveId !== objectiveId)
        || (session.objectiveId !== null && entry.delivery.objectiveId !== session.objectiveId)) return false;
      try { index.scope({ subjectId: entry.subjectId, chapterId: session.chapterId,
        topicId: session.topicId, objectiveId: entry.delivery.objectiveId }); return true; }
      catch { return false; }
    });
    const issued = db.prepare(`SELECT question_id, COUNT(*) AS count FROM question_issues
      WHERE learner_id = ? AND session_id = ? GROUP BY question_id`).all(learnerId, sessionId) as Array<{ question_id: string; count: number }>;
    const counts = new Map(issued.map((row) => [row.question_id, row.count]));
    eligible.sort((left, right) => (counts.get(left.delivery.questionId) ?? 0) - (counts.get(right.delivery.questionId) ?? 0)
      || left.delivery.questionId.localeCompare(right.delivery.questionId));
    const selected = eligible[0];
    if (!selected) throw new QuestionError('INVALID_QUESTION');
    const expiresAtMs = Math.min(session.expiresAtMs, nowMs + ttlMs);
    if (!Number.isSafeInteger(expiresAtMs) || expiresAtMs <= nowMs) throw new QuestionError('INVALID_QUESTION');
    const issueId = `issue:${randomUUID()}` as QuestionIssueId;
    db.prepare(`INSERT INTO question_issues(issue_id, learner_id, session_id, question_id, objective_id,
      answer_kind, curriculum_digest, assessment_rule_version, state, issued_at_ms, expires_at_ms, assessment_definition_seal)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'issued', ?, ?, ?)`).run(issueId, learnerId, sessionId,
      selected.delivery.questionId, selected.delivery.objectiveId, selected.delivery.answerKind,
      index.digest, selected.assessmentRuleVersion, nowMs, expiresAtMs, issuanceSeal(catalog, selected));
    recordQuestionExposure(db,index,learnerId,selected.delivery.objectiveId,selected.delivery.questionId,nowMs);
    return { ...selected.delivery, questionIssueId: issueId };
}

/** Never substitute a newer issue of the same question for the supplied identity. */
export function getExactOwnedIssue(db: StudentDatabase, context: AuthorizedLearnerContext,
  sessionId: string, questionId: QuestionId, questionIssueId: QuestionIssueId, nowMs: number): StoredIssue {
  const learnerId = requireAuthorizedLearner(db, context);
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) throw new QuestionError('INVALID_QUESTION');
  const row = db.prepare(`SELECT * FROM question_issues WHERE learner_id = ? AND session_id = ?
    AND question_id = ? AND issue_id = ? AND state = 'issued' AND issued_at_ms <= ? AND expires_at_ms > ?`)
    .get(learnerId, sessionId, questionId, questionIssueId, nowMs, nowMs);
  if (!row) throw new QuestionError('ISSUE_NOT_FOUND');
  return mapIssue(row);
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
