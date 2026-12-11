import { randomUUID } from 'node:crypto';
import type { Language } from '../../shared/education/contracts.v1';
import { requireAuthorizedLearner, syntheticBindingDigest,
  type AuthorizedLearnerContext, type SyntheticBindingConfig } from './identity';
import type { StudentDatabase } from './sqlite';
import { writeTransaction } from './transaction';

export interface LearnerProfile { learnerId: string; preferredLanguage: Language; createdAtMs: number }
export class LearnerError extends Error {
  constructor(readonly code: 'INVALID_LEARNER' | 'NOT_FOUND') { super(code); }
}

function language(value: Language): void {
  if (!['en', 'mr', 'mixed'].includes(value)) throw new LearnerError('INVALID_LEARNER');
}
function instant(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new LearnerError('INVALID_LEARNER');
}

/** Backend-only synthetic setup. No student HTTP route calls this function. */
export function createSyntheticLearner(db: StudentDatabase, preferredLanguage: Language,
  binding: SyntheticBindingConfig, nowMs = Date.now()): { learnerId: string; bindingId: string } {
  language(preferredLanguage); instant(nowMs);
  const digest = syntheticBindingDigest(binding);
  const learnerId = `learner:${randomUUID()}`;
  const bindingId = `binding:${randomUUID()}`;
  return writeTransaction(db, () => {
    db.prepare("INSERT INTO learners VALUES (?, ?, 'active', ?, ?)").run(learnerId, preferredLanguage, nowMs, nowMs);
    db.prepare('INSERT INTO learner_revisions(learner_id, revision) VALUES (?, 0)').run(learnerId);
    db.prepare("INSERT INTO access_bindings VALUES (?, ?, 'synthetic_dev', ?, 'active', ?, NULL)")
      .run(bindingId, learnerId, digest, nowMs);
    return { learnerId, bindingId };
  });
}

export function readAuthorizedLearner(db: StudentDatabase, context: AuthorizedLearnerContext): LearnerProfile {
  const learnerId = requireAuthorizedLearner(db, context);
  const row = db.prepare('SELECT learner_id, preferred_language, created_at_ms FROM learners WHERE learner_id = ?')
    .get(learnerId) as { learner_id: string; preferred_language: Language; created_at_ms: number } | undefined;
  if (!row) throw new LearnerError('NOT_FOUND');
  return { learnerId: row.learner_id, preferredLanguage: row.preferred_language, createdAtMs: row.created_at_ms };
}

export function updatePreferredLanguage(db: StudentDatabase, context: AuthorizedLearnerContext,
  preferredLanguage: Language, nowMs = Date.now()): void {
  language(preferredLanguage); instant(nowMs);
  const learnerId = requireAuthorizedLearner(db, context);
  db.prepare('UPDATE learners SET preferred_language = ?, updated_at_ms = ? WHERE learner_id = ?')
    .run(preferredLanguage, nowMs, learnerId);
}

export function createSyntheticBinding(db: StudentDatabase, context: AuthorizedLearnerContext,
  binding: SyntheticBindingConfig, nowMs = Date.now()): string {
  instant(nowMs);
  const learnerId = requireAuthorizedLearner(db, context);
  const bindingId = `binding:${randomUUID()}`;
  db.prepare("INSERT INTO access_bindings VALUES (?, ?, 'synthetic_dev', ?, 'active', ?, NULL)")
    .run(bindingId, learnerId, syntheticBindingDigest(binding), nowMs);
  return bindingId;
}

export function revokeSyntheticBinding(db: StudentDatabase, context: AuthorizedLearnerContext,
  bindingId: string, nowMs = Date.now()): void {
  instant(nowMs);
  const learnerId = requireAuthorizedLearner(db, context);
  const result = db.prepare("UPDATE access_bindings SET state = 'revoked', revoked_at_ms = ? WHERE binding_id = ? AND learner_id = ? AND state = 'active'")
    .run(nowMs, bindingId, learnerId);
  if (result.changes !== 1) throw new LearnerError('NOT_FOUND');
}

export function disableLearner(db: StudentDatabase, context: AuthorizedLearnerContext, nowMs = Date.now()): void {
  instant(nowMs);
  const learnerId = requireAuthorizedLearner(db, context);
  db.prepare("UPDATE learners SET state = 'disabled', updated_at_ms = ? WHERE learner_id = ?")
    .run(nowMs, learnerId);
}

/** Minimal export of currently implemented learning data; no binding digests or secrets. */
export function exportAuthorizedLearner(db: StudentDatabase, context: AuthorizedLearnerContext) {
  const profile = readAuthorizedLearner(db, context);
  // Retry receipts are diagnostic metadata. Educational outcomes have their own complete projections below.
  const receiptLimit = 256;
  const receipts = db.prepare(`SELECT operation, resource_id, state, response_status, created_at_ms
    FROM idempotency_ledger WHERE learner_id = ? AND client_request_id NOT GLOB 'instr:*'
    ORDER BY created_at_ms DESC, operation, resource_id, client_request_id LIMIT ?`).all(profile.learnerId, receiptLimit + 1);
  return {
    profile,
    sessions: db.prepare('SELECT session_id, chapter_id, topic_id, objective_id, lesson_id, curriculum_package_id, curriculum_content_version, curriculum_digest, requested_language, state, started_at_ms, expires_at_ms, ended_at_ms FROM learning_sessions WHERE learner_id = ? ORDER BY started_at_ms, session_id')
      .all(profile.learnerId),
    progress: db.prepare('SELECT objective_id, curriculum_package_id, curriculum_content_version, curriculum_digest, state, last_revision, updated_at_ms FROM objective_progress WHERE learner_id = ? ORDER BY objective_id, curriculum_digest')
      .all(profile.learnerId),
    questionIssues: db.prepare('SELECT issue_id, session_id, question_id, objective_id, answer_kind, curriculum_digest, assessment_rule_version, state, issued_at_ms, expires_at_ms FROM question_issues WHERE learner_id = ? ORDER BY issued_at_ms, issue_id')
      .all(profile.learnerId),
    assessmentAttempts: db.prepare('SELECT attempt_id, session_id, issue_id, answer_kind, correct, feedback_code, assessment_rule_version, submitted_at_ms, progress_revision FROM assessment_attempts WHERE learner_id = ? ORDER BY submitted_at_ms, attempt_id')
      .all(profile.learnerId),
    activityRuns: db.prepare('SELECT run_id, session_id, activity_id, game_id, curriculum_digest, activity_rule_version, state, started_at_ms, updated_at_ms FROM activity_runs WHERE learner_id = ? ORDER BY started_at_ms, run_id')
      .all(profile.learnerId),
    activityCompletions: db.prepare('SELECT run_id, completed_at_ms, activity_rule_version, score_earned, score_possible, progress_revision FROM activity_completions WHERE learner_id = ? ORDER BY completed_at_ms, run_id')
      .all(profile.learnerId),
    instruction: db.prepare('SELECT session_id,target_objective,stage,revision FROM instruction_sessions WHERE learner_id=? ORDER BY session_id').all(profile.learnerId),
    exposures: db.prepare('SELECT objective_key,digest_key,family_key FROM instruction_exposures WHERE learner_id=? ORDER BY objective_key,digest_key,family_key').all(profile.learnerId),
    checks: db.prepare('SELECT session_id,issue_id,final_origin FROM instruction_checks WHERE learner_id=? ORDER BY session_id,issue_id').all(profile.learnerId),
    retryResults: receipts.slice(0, receiptLimit),
    retryResultsTruncated: receipts.length > receiptLimit,
  };
}

/** Physical row deletion; it does not erase WAL pages, backups or storage remnants. */
export function deleteAuthorizedLearner(db: StudentDatabase, context: AuthorizedLearnerContext): void {
  const learnerId = requireAuthorizedLearner(db, context);
  writeTransaction(db, () => {
    const result = db.prepare('DELETE FROM learners WHERE learner_id = ?').run(learnerId);
    if (result.changes !== 1) throw new LearnerError('NOT_FOUND');
  });
}
