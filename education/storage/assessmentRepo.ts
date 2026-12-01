import { randomUUID } from 'node:crypto';
import type { QuestionId, StudentAnswer, SubmitAnswerResponse } from '../../shared/education/contracts.v1';
import { CurriculumIndex } from '../curriculum/index';
import { requireAuthorizedLearner, type AuthorizedLearnerContext } from './identity';
import { canonicalPayload } from './idempotencyRepo';
import { applySyntheticProgressEventInTransaction, getOwnedProgress,
  type SyntheticProgressEvent } from './progressRepo';
import { getCurrentOwnedIssue, QuestionCatalog, requireActiveCurriculumSession,
  validAnswerForQuestion } from './questionRepo';
import type { StudentDatabase } from './sqlite';

export class AssessmentError extends Error {
  constructor(readonly code: 'INVALID_OUTCOME' | 'ANSWER_KIND_MISMATCH' | 'INVALID_ASSESSMENT') { super(code); }
}

const issued = new WeakMap<object, { db: StudentDatabase; learnerId: string; questionId: QuestionId; answer: string }>();
const outcomeBrand: unique symbol = Symbol('synthetic-assessment-policy');
export interface SyntheticAssessmentResult {
  correct: boolean; feedbackCode: string; feedback: string; hintLevel?: 1 | 2 | 3;
  progressEvent?: SyntheticProgressEvent;
}
export interface SyntheticAssessmentOutcome extends Readonly<SyntheticAssessmentResult> {
  readonly [outcomeBrand]: true;
}

/** Backend test policy issues an outcome for one exact answer; raw answer is not persisted. */
export function authorizeSyntheticAssessmentOutcome(db: StudentDatabase, context: AuthorizedLearnerContext,
  questionId: QuestionId, answer: StudentAnswer, result: SyntheticAssessmentResult): SyntheticAssessmentOutcome {
  const learnerId = requireAuthorizedLearner(db, context);
  if (typeof result.correct !== 'boolean' || !/^[a-z0-9._-]{1,64}$/.test(result.feedbackCode)
    || typeof result.feedback !== 'string' || !result.feedback.trim() || result.feedback.length > 500
    || (result.hintLevel !== undefined && ![1, 2, 3].includes(result.hintLevel))) {
    throw new AssessmentError('INVALID_OUTCOME');
  }
  const outcome = Object.freeze({ ...result, [outcomeBrand]: true as const });
  issued.set(outcome, { db, learnerId, questionId, answer: canonicalPayload(answer) });
  return outcome;
}

/** Called only inside the same outer transaction as idempotency reservation/finalization. */
export function recordAssessmentInTransaction(db: StudentDatabase, context: AuthorizedLearnerContext,
  catalog: QuestionCatalog, sessionId: string, questionId: QuestionId, answer: StudentAnswer,
  outcome: SyntheticAssessmentOutcome, nowMs: number): SubmitAnswerResponse {
  if (!db.isTransaction) throw new AssessmentError('INVALID_ASSESSMENT');
  const learnerId = requireAuthorizedLearner(db, context);
  const authorization = outcome && typeof outcome === 'object' ? issued.get(outcome) : undefined;
  if (authorization?.db !== db || authorization.learnerId !== learnerId
    || authorization.questionId !== questionId || authorization.answer !== canonicalPayload(answer)) {
    throw new AssessmentError('INVALID_OUTCOME');
  }
  const index: CurriculumIndex = catalog.index;
  const session = requireActiveCurriculumSession(db, context, sessionId, index, nowMs);
  const entry = catalog.get(questionId);
  const issue = getCurrentOwnedIssue(db, context, sessionId, questionId, nowMs);
  if (issue.curriculumDigest !== index.digest || issue.assessmentRuleVersion !== entry.assessmentRuleVersion
    || issue.objectiveId !== entry.delivery.objectiveId || issue.answerKind !== entry.delivery.answerKind
    || !validAnswerForQuestion(entry.delivery, answer)) throw new AssessmentError('ANSWER_KIND_MISMATCH');
  if (session.objectiveId !== null && session.objectiveId !== issue.objectiveId) {
    throw new AssessmentError('INVALID_ASSESSMENT');
  }
  index.scope({ subjectId: entry.subjectId, chapterId: session.chapterId,
    topicId: session.topicId, objectiveId: issue.objectiveId });
  if (outcome.progressEvent && (outcome.progressEvent.sessionId !== sessionId
    || outcome.progressEvent.objectiveId !== issue.objectiveId)) {
    throw new AssessmentError('INVALID_OUTCOME');
  }
  let revision = getOwnedProgress(db, context, index.digest).revision;
  if (outcome.progressEvent) {
    revision = applySyntheticProgressEventInTransaction(db, context, index, outcome.progressEvent);
  }
  db.prepare(`INSERT INTO assessment_attempts(attempt_id, learner_id, session_id, issue_id, answer_kind,
    correct, feedback_code, assessment_rule_version, submitted_at_ms, progress_revision)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(`attempt:${randomUUID()}`, learnerId, sessionId,
    issue.issueId, answer.kind, outcome.correct ? 1 : 0, outcome.feedbackCode,
    entry.assessmentRuleVersion, nowMs, revision);
  const transitioned = db.prepare("UPDATE question_issues SET state = 'answered' WHERE issue_id = ? AND learner_id = ? AND state = 'issued'")
    .run(issue.issueId, learnerId);
  if (transitioned.changes !== 1) throw new AssessmentError('INVALID_ASSESSMENT');
  return { questionId, correct: outcome.correct, feedback: outcome.feedback,
    ...(outcome.hintLevel === undefined ? {} : { hintLevel: outcome.hintLevel }), progressRevision: revision };
}

export function isSubmitAnswerResponse(value: unknown): value is SubmitAnswerResponse {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return Object.keys(item).every((key) => ['questionId', 'correct', 'feedback', 'hintLevel', 'progressRevision'].includes(key))
    && typeof item.questionId === 'string' && /^[^:\s]+:question:[^\s]+$/.test(item.questionId)
    && typeof item.correct === 'boolean' && typeof item.feedback === 'string'
    && item.feedback.length > 0 && item.feedback.length <= 500
    && Number.isSafeInteger(item.progressRevision) && (item.progressRevision as number) >= 0
    && (item.hintLevel === undefined || [1, 2, 3].includes(item.hintLevel as number));
}
