import { requireAuthorizedLearner, type AuthorizedLearnerContext } from './identity';
import type { StudentDatabase } from './sqlite';

export interface AssessmentProtectionSnapshot {
  readonly epoch: number;
  readonly activeIds: readonly string[];
}

/** Learner-wide, authoritative protection over valid active sessions. Legacy unbound runs still protect. */
export function assessmentProtectionSnapshot(db: StudentDatabase, context: AuthorizedLearnerContext,
  nowMs: number): AssessmentProtectionSnapshot {
  const learnerId = requireAuthorizedLearner(db, context);
  const epochRow = db.prepare('SELECT epoch FROM learner_protection_epochs WHERE learner_id = ?')
    .get(learnerId);
  const issues = db.prepare(`SELECT q.issue_id AS id FROM question_issues q
    JOIN learning_sessions s ON s.learner_id = q.learner_id AND s.session_id = q.session_id
    WHERE q.learner_id = ? AND q.state = 'issued' AND q.issued_at_ms <= ? AND q.expires_at_ms > ?
      AND s.state = 'active' AND s.started_at_ms <= ? AND s.expires_at_ms > ? ORDER BY q.issue_id`)
    .all(learnerId, nowMs, nowMs, nowMs, nowMs) as Array<{ id: string }>;
  const runs = db.prepare(`SELECT r.run_id AS id FROM activity_runs r
    JOIN learning_sessions s ON s.learner_id = r.learner_id AND s.session_id = r.session_id
    WHERE r.learner_id = ? AND r.state = 'active' AND r.started_at_ms <= ?
      AND s.state = 'active' AND s.started_at_ms <= ? AND s.expires_at_ms > ? ORDER BY r.run_id`)
    .all(learnerId, nowMs, nowMs, nowMs) as Array<{ id: string }>;
  return { epoch: Number(epochRow?.epoch ?? 0),
    activeIds: [...issues.map((row) => `issue:${row.id}`), ...runs.map((row) => `run:${row.id}`)] };
}

export function sameProtectionSnapshot(a: AssessmentProtectionSnapshot, b: AssessmentProtectionSnapshot): boolean {
  return a.epoch === b.epoch && a.activeIds.length === b.activeIds.length
    && a.activeIds.every((id, i) => id === b.activeIds[i]);
}
