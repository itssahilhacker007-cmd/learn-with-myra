import { recordUnclassifiedResource, recordQuestionExposure } from '../instruction/exposureRepo';
import { randomUUID } from 'node:crypto';
import type { ActivityId, CompleteActivityRequest, CompleteActivityResponse, GameDefinition,
  QuestionDelivery, StartActivityResponse, SubjectId } from '../../shared/education/contracts.v1';
import { CurriculumIndex } from '../curriculum/index';
import { AssessmentCatalog } from '../assessment/catalog';
import type { Language } from '../../shared/education/contracts.v1';
import { activityDefinitionFingerprint } from '../activities/definitionIdentity';
import { requireAuthorizedLearner, type AuthorizedLearnerContext } from './identity';
import { canonicalPayload } from './idempotencyRepo';
import { applySyntheticProgressEventInTransaction, getOwnedProgress,
  type SyntheticProgressEvent } from './progressRepo';
import { requireActiveCurriculumSession, validAnswerForQuestion, validQuestionDelivery } from './questionRepo';
import type { StudentDatabase } from './sqlite';
import { writeTransaction } from './transaction';

export class ActivityError extends Error {
  constructor(readonly code: 'INVALID_ACTIVITY' | 'RUN_NOT_FOUND' | 'RUN_NOT_ACTIVE'
    | 'INVALID_OUTCOME' | 'ACTIVITY_ALREADY_COMPLETED' | 'INCONSISTENT_RUNS'
    | 'DEFINITION_UNAVAILABLE') { super(code); }
}

export interface BackendActivity {
  readonly subjectId: SubjectId;
  readonly game: GameDefinition;
  readonly questions: readonly QuestionDelivery[];
  readonly activityRuleVersion: string;
}

export class ActivityCatalog {
  readonly #entries: Map<ActivityId, BackendActivity>;
  readonly #fingerprints = new Map<ActivityId, string>();
  constructor(readonly index: CurriculumIndex, entries: readonly BackendActivity[],
    identitySource: AssessmentCatalog | 'synthetic-test-public-only', language?: Language) {
    if (!identitySource || (identitySource !== 'synthetic-test-public-only'
      && (!(identitySource instanceof AssessmentCatalog)
        || !['en', 'mr', 'mixed'].includes(language ?? '') || identitySource.index !== index))) {
      throw new ActivityError('INVALID_ACTIVITY');
    }
    if (identitySource === 'synthetic-test-public-only' && (index.trust !== 'synthetic' || language !== undefined)) {
      throw new ActivityError('INVALID_ACTIVITY');
    }
    const assessment = identitySource === 'synthetic-test-public-only' ? undefined : identitySource;
    this.#entries = new Map();
    for (const entry of entries) {
      if (entry.game.schemaVersion !== 1 || this.#entries.has(entry.game.activityId)
        || !/^[A-Za-z0-9._-]{1,64}$/.test(entry.activityRuleVersion)
        || !/^[^:\s]+:activity:[^\s]+$/.test(entry.game.activityId)
        || !/^[^:\s]+:game:[^\s]+$/.test(entry.game.gameId)
        || entry.game.objectiveIds.length < 1 || entry.game.objectiveIds.length > 20
        || new Set(entry.game.objectiveIds).size !== entry.game.objectiveIds.length
        || entry.questions.length > 20 || new Set(entry.questions.map((item) => item.questionId)).size !== entry.questions.length
        || entry.questions.some((item) => !validQuestionDelivery(item)
          || !entry.game.objectiveIds.includes(item.objectiveId)
          || !entry.game.answerKinds.includes(item.answerKind))) {
        throw new ActivityError('INVALID_ACTIVITY');
      }
      const copy = structuredClone(entry);
      this.#fingerprints.set(entry.game.activityId,
        activityDefinitionFingerprint(index, copy, assessment, language));
      this.#entries.set(entry.game.activityId, copy);
    }
  }
  get(activityId: ActivityId): BackendActivity {
    const entry = this.#entries.get(activityId);
    if (!entry) throw new ActivityError('INVALID_ACTIVITY');
    return structuredClone(entry);
  }
  fingerprint(activityId: ActivityId): string {
    const value = this.#fingerprints.get(activityId);
    if (!value) throw new ActivityError('INVALID_ACTIVITY');
    return value;
  }
}

export interface StoredRun {
  runId: string; learnerId: string; sessionId: string; activityId: ActivityId; gameId: string;
  curriculumDigest: string; activityRuleVersion: string; state: 'active' | 'incomplete' | 'completed';
}

function requireRunBinding(db: StudentDatabase, learnerId: string, runId: string,
  fingerprint: string, code: 'DEFINITION_UNAVAILABLE' | 'INCONSISTENT_RUNS' = 'DEFINITION_UNAVAILABLE'): void {
  const row = db.prepare(`SELECT fingerprint FROM activity_run_definitions
    WHERE learner_id = ? AND run_id = ?`).get(learnerId, runId);
  if (!row || row.fingerprint !== fingerprint) throw new ActivityError(code);
}

export function requireMatchingRunDefinition(db: StudentDatabase, context: AuthorizedLearnerContext,
  catalog: ActivityCatalog, runId: string): StoredRun {
  const run = getOwnedRun(db, context, runId);
  const entry = catalog.get(run.activityId);
  if (run.gameId !== entry.game.gameId || run.curriculumDigest !== catalog.index.digest
    || run.activityRuleVersion !== entry.activityRuleVersion) throw new ActivityError('INVALID_ACTIVITY');
  requireRunBinding(db, run.learnerId, runId, catalog.fingerprint(run.activityId));
  return run;
}

export function getOwnedRun(db: StudentDatabase, context: AuthorizedLearnerContext, runId: string): StoredRun {
  const learnerId = requireAuthorizedLearner(db, context);
  const row = db.prepare(`SELECT run_id, learner_id, session_id, activity_id, game_id, curriculum_digest,
    activity_rule_version, state FROM activity_runs WHERE learner_id = ? AND run_id = ?`)
    .get(learnerId, runId) as Record<string, unknown> | undefined;
  if (!row) throw new ActivityError('RUN_NOT_FOUND');
  return { runId: row.run_id as string, learnerId, sessionId: row.session_id as string,
    activityId: row.activity_id as ActivityId, gameId: row.game_id as string,
    curriculumDigest: row.curriculum_digest as string, activityRuleVersion: row.activity_rule_version as string,
    state: row.state as StoredRun['state'] };
}

export function startActivity(db: StudentDatabase, context: AuthorizedLearnerContext,
  catalog: ActivityCatalog, sessionId: string, activityId: ActivityId, nowMs: number): StartActivityResponse {
  return getOrStartActivity(db, context, catalog, sessionId, activityId, nowMs);
}

/** Session-wide start recovery, serialized across database connections. */
export function getOrStartActivity(db: StudentDatabase, context: AuthorizedLearnerContext,
  catalog: ActivityCatalog, sessionId: string, activityId: ActivityId, nowMs: number): StartActivityResponse {
  return writeTransaction(db, () => {
    const learnerId = requireAuthorizedLearner(db, context);
    const session = requireActiveCurriculumSession(db, context, sessionId, catalog.index, nowMs);
    const entry = catalog.get(activityId);
    const fingerprint = catalog.fingerprint(activityId);
    for (const objectiveId of entry.game.objectiveIds) {
      catalog.index.scope({ subjectId: entry.subjectId, chapterId: session.chapterId,
        topicId: session.topicId, objectiveId });
      if (session.objectiveId !== null && session.objectiveId !== objectiveId) throw new ActivityError('INVALID_ACTIVITY');
    }
    const active = db.prepare(`SELECT run_id, game_id, curriculum_digest, activity_rule_version
      FROM activity_runs WHERE learner_id = ? AND session_id = ? AND activity_id = ? AND state = 'active'`)
      .all(learnerId, sessionId, activityId) as Array<Record<string, unknown>>;
    if (active.length > 1) throw new ActivityError('INCONSISTENT_RUNS');
    let runId: string;
    if (active.length === 1) {
      const current = active[0];
      if (current.game_id !== entry.game.gameId || current.curriculum_digest !== catalog.index.digest
        || current.activity_rule_version !== entry.activityRuleVersion) throw new ActivityError('INCONSISTENT_RUNS');
      runId = current.run_id as string;
      requireRunBinding(db, learnerId, runId, fingerprint, 'INCONSISTENT_RUNS');
    } else {
      runId = `run:${randomUUID()}`;
      // The deferred foreign key permits an internal binding-first insert in this one write transaction.
      // Any run inserted without its binding is permanently classified as unbound by the v3 trigger.
      db.prepare(`INSERT INTO activity_run_definitions(learner_id, run_id, fingerprint) VALUES (?, ?, ?)`)
        .run(learnerId, runId, fingerprint);
      db.prepare(`INSERT INTO activity_runs(run_id, learner_id, session_id, activity_id, game_id,
        curriculum_digest, activity_rule_version, state, started_at_ms, updated_at_ms)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`).run(runId, learnerId, sessionId,
        entry.game.activityId, entry.game.gameId, catalog.index.digest, entry.activityRuleVersion, nowMs, nowMs);
    }
    for (const question of entry.questions) recordQuestionExposure(db,catalog.index,learnerId,question.objectiveId,question.questionId,nowMs);
    return { activityRunId: runId as StartActivityResponse['activityRunId'],
      sessionId: sessionId as StartActivityResponse['sessionId'], activityId,
      gameId: entry.game.gameId, questions: structuredClone(Array.from(entry.questions)), state: 'active' };
  });
}

const issued = new WeakMap<object, { db: StudentDatabase; learnerId: string; runId: string;
  sessionId: string; activityId: ActivityId; gameId: string; digest: string;
  ruleVersion: string; fingerprint: string; request: string }>();
const outcomeBrand: unique symbol = Symbol('synthetic-activity-policy');
export interface SyntheticActivityResult {
  completion: 'complete' | 'incomplete'; feedback: string; remainingQuestionIds: readonly string[];
  score?: { earned: number; possible: number }; progressEvent?: SyntheticProgressEvent;
}
export interface SyntheticActivityOutcome extends Readonly<SyntheticActivityResult> { readonly [outcomeBrand]: true }

export function authorizeSyntheticActivityOutcome(db: StudentDatabase, context: AuthorizedLearnerContext,
  catalog: ActivityCatalog, runId: string, request: CompleteActivityRequest,
  result: SyntheticActivityResult, nowMs: number): SyntheticActivityOutcome {
  const learnerId = requireAuthorizedLearner(db, context);
  const run = requireMatchingRunDefinition(db, context, catalog, runId);
  if (run.state !== 'active') throw new ActivityError('RUN_NOT_ACTIVE');
  requireActiveCurriculumSession(db, context, run.sessionId, catalog.index, nowMs);
  const entry = catalog.get(run.activityId);
  const fingerprint = catalog.fingerprint(run.activityId);
  if (run.gameId !== entry.game.gameId || run.curriculumDigest !== catalog.index.digest
    || run.activityRuleVersion !== entry.activityRuleVersion) throw new ActivityError('INVALID_ACTIVITY');
  if (result.completion !== request.completion || typeof result.feedback !== 'string'
    || !result.feedback.trim() || result.feedback.length > 500 || !Array.isArray(result.remainingQuestionIds)
    || result.remainingQuestionIds.length > 20 || result.remainingQuestionIds.some((id) => typeof id !== 'string')
    || (result.completion === 'incomplete' && (result.score !== undefined || result.progressEvent !== undefined))
    || (result.score !== undefined && (!Number.isSafeInteger(result.score.earned)
      || !Number.isSafeInteger(result.score.possible) || result.score.earned < 0
      || result.score.possible < 0 || result.score.earned > result.score.possible))) {
    throw new ActivityError('INVALID_OUTCOME');
  }
  const outcome = Object.freeze({ ...result, remainingQuestionIds: Object.freeze([...result.remainingQuestionIds]),
    ...(result.score ? { score: Object.freeze({ ...result.score }) } : {}), [outcomeBrand]: true as const });
  issued.set(outcome, { db, learnerId, runId, sessionId: run.sessionId, activityId: run.activityId,
    gameId: run.gameId, digest: run.curriculumDigest, ruleVersion: run.activityRuleVersion,
    fingerprint,
    request: canonicalPayload({ completion: request.completion, responses: request.responses }) });
  return outcome;
}

/** The caller owns the transaction containing ledger reservation, this operation and ledger finalization. */
export function completeActivityInTransaction(db: StudentDatabase, context: AuthorizedLearnerContext,
  catalog: ActivityCatalog, runId: string, request: CompleteActivityRequest,
  outcome: SyntheticActivityOutcome, nowMs: number): CompleteActivityResponse {
  if (!db.isTransaction) throw new ActivityError('INVALID_ACTIVITY');
  const learnerId = requireAuthorizedLearner(db, context);
  const authorization = outcome && typeof outcome === 'object' ? issued.get(outcome) : undefined;
  if (authorization?.db !== db || authorization.learnerId !== learnerId || authorization.runId !== runId
    || authorization.request !== canonicalPayload({ completion: request.completion, responses: request.responses })) {
    throw new ActivityError('INVALID_OUTCOME');
  }
  const run = requireMatchingRunDefinition(db, context, catalog, runId);
  if (authorization.sessionId !== run.sessionId || authorization.activityId !== run.activityId
    || authorization.gameId !== run.gameId || authorization.digest !== run.curriculumDigest
    || authorization.ruleVersion !== run.activityRuleVersion
    || authorization.fingerprint !== catalog.fingerprint(run.activityId)) throw new ActivityError('INVALID_OUTCOME');
  requireRunBinding(db, learnerId, runId, authorization.fingerprint);
  if (run.state === 'completed') throw new ActivityError('ACTIVITY_ALREADY_COMPLETED');
  if (run.state !== 'active') throw new ActivityError('RUN_NOT_ACTIVE');
  const session = requireActiveCurriculumSession(db, context, run.sessionId, catalog.index, nowMs);
  const entry = catalog.get(run.activityId);
  if (run.gameId !== entry.game.gameId || run.curriculumDigest !== catalog.index.digest
    || run.activityRuleVersion !== entry.activityRuleVersion) throw new ActivityError('INVALID_ACTIVITY');
  for (const objectiveId of entry.game.objectiveIds) {
    catalog.index.scope({ subjectId: entry.subjectId, chapterId: session.chapterId,
      topicId: session.topicId, objectiveId });
    if (session.objectiveId !== null && session.objectiveId !== objectiveId) throw new ActivityError('INVALID_ACTIVITY');
  }
  if (!Array.isArray(request.responses) || request.responses.length > entry.questions.length) {
    throw new ActivityError('INVALID_ACTIVITY');
  }
  const questionById = new Map(entry.questions.map((item) => [item.questionId, item]));
  const submitted = new Set<string>();
  for (const response of request.responses) {
    const question = questionById.get(response.questionId);
    if (!question || submitted.has(response.questionId) || !validAnswerForQuestion(question, response.answer)) {
      throw new ActivityError('INVALID_ACTIVITY');
    }
    submitted.add(response.questionId);
  }
  if (request.completion === 'complete' && submitted.size !== entry.questions.length) {
    throw new ActivityError('INVALID_ACTIVITY');
  }
  const remaining = entry.questions.filter((item) => !submitted.has(item.questionId)).map((item) => item.questionId);
  if (outcome.remainingQuestionIds.length !== remaining.length
    || outcome.remainingQuestionIds.some((id, i) => id !== remaining[i])) {
    throw new ActivityError('INVALID_OUTCOME');
  }
  if (outcome.progressEvent && (outcome.progressEvent.sessionId !== run.sessionId
    || !entry.game.objectiveIds.includes(outcome.progressEvent.objectiveId))) {
    throw new ActivityError('INVALID_OUTCOME');
  }
  let revision = getOwnedProgress(db, context, catalog.index.digest).revision;
  if (outcome.progressEvent) {
    revision = applySyntheticProgressEventInTransaction(db, context, catalog.index, outcome.progressEvent);
  }
  const state = request.completion === 'complete' ? 'completed' : 'incomplete';
  const updated = db.prepare("UPDATE activity_runs SET state = ?, updated_at_ms = ? WHERE learner_id = ? AND run_id = ? AND state = 'active'")
    .run(state, nowMs, learnerId, runId);
  if (updated.changes !== 1) throw new ActivityError('RUN_NOT_ACTIVE');
  if (state === 'completed') {
    db.prepare(`INSERT INTO activity_completions(learner_id, run_id, completed_at_ms,
      activity_rule_version, score_earned, score_possible, progress_revision) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(learnerId, runId, nowMs, entry.activityRuleVersion,
        outcome.score?.earned ?? null, outcome.score?.possible ?? null, revision);
  }
  for (const objective of entry.game.objectiveIds) {
    recordUnclassifiedResource(db,context,catalog.index,nowMs,{topic:session.topicId,objective});
  }
  return { activityRunId: runId as CompleteActivityResponse['activityRunId'], state,
    feedback: outcome.feedback, remainingQuestionIds: Array.from(outcome.remainingQuestionIds) as CompleteActivityResponse['remainingQuestionIds'],
    ...(state === 'completed' && outcome.score ? { score: outcome.score } : {}), progressRevision: revision };
}

export function isCompleteActivityResponse(value: unknown): value is CompleteActivityResponse {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return Object.keys(item).every((key) => ['activityRunId', 'state', 'feedback', 'remainingQuestionIds',
    'score', 'progressRevision'].includes(key))
    && typeof item.activityRunId === 'string' && /^run:[0-9a-f-]{36}$/i.test(item.activityRunId)
    && (item.state === 'completed' || item.state === 'incomplete')
    && typeof item.feedback === 'string' && item.feedback.length > 0 && item.feedback.length <= 500
    && Array.isArray(item.remainingQuestionIds) && item.remainingQuestionIds.length <= 20
    && item.remainingQuestionIds.every((id) => typeof id === 'string' && /^[^:\s]+:question:[^\s]+$/.test(id))
    && Number.isSafeInteger(item.progressRevision) && (item.progressRevision as number) >= 0
    && (item.state !== 'incomplete' || item.score === undefined)
    && (item.score === undefined || (!!item.score && typeof item.score === 'object'
      && Object.keys(item.score).every((key) => ['earned', 'possible'].includes(key))
      && Number.isSafeInteger((item.score as Record<string, unknown>).earned)
      && Number.isSafeInteger((item.score as Record<string, unknown>).possible)
      && ((item.score as { earned: number }).earned >= 0)
      && ((item.score as { possible: number }).possible >= (item.score as { earned: number }).earned)));
}
