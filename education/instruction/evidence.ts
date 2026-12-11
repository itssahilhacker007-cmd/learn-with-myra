import type { ObjectiveId, ObjectiveProgressState, QuestionId } from '../../shared/education/contracts.v1';
import type { CurriculumIndex } from '../curriculum/index';
import type { StudentDatabase } from '../storage/sqlite';
import type { AuthorizedLearnerContext } from '../storage/identity';
import { SYNTHETIC_MASTERY_V2 } from '../assessment/masteryPolicy';
import { instructionalSession } from './scope';

export type EvidenceOrigin = 'known_independent' | 'known_assisted' | 'legacy_independence_unknown' | 'ungraded';
export type PlanningSignal = 'unknown' | 'recent_success' | 'recent_difficulty' | 'mixed_evidence';
export interface ObjectiveEvidence {
  objectiveId: ObjectiveId;
  curriculumDigest: string;
  ruleVersion: string;
  progress: ObjectiveProgressState;
  outcomes: { questionId: QuestionId; correct: boolean; origin: EvidenceOrigin }[];
  signal: PlanningSignal;
  confirmedMisconception: null;
}

/** Backend-only. Newest distinct question first; no raw answers, issue IDs or learner identifiers. */
export function readObjectiveEvidence(db: StudentDatabase, owner: AuthorizedLearnerContext, index: CurriculumIndex,
  sessionId: string, objectiveId: ObjectiveId, nowMs: number): ObjectiveEvidence {
  return readObjectiveEvidenceSnapshot(db,owner,index,sessionId,objectiveId,nowMs).evidence;
}

/** Internal command dependencies and the advisory summary share the same authorized rows. */
export function readObjectiveEvidenceSnapshot(db: StudentDatabase, owner: AuthorizedLearnerContext, index: CurriculumIndex,
  sessionId: string, objectiveId: ObjectiveId, nowMs: number) {
  const ownTransaction = !db.isTransaction;
  if (ownTransaction) db.execTrusted('BEGIN');
  try {
    const session = instructionalSession(db, owner, index, sessionId, objectiveId, nowMs);
    const ruleVersion = SYNTHETIC_MASTERY_V2.assessmentRuleVersion;
    const binding = [session.learnerId, objectiveId, index.digest, index.packageId, index.contentVersion];
    const stored = db.prepare(`SELECT state,last_revision FROM objective_progress WHERE learner_id=? AND objective_id=?
      AND curriculum_digest=? AND curriculum_package_id=? AND curriculum_content_version=?`).get(...binding);
    const rows = db.prepare(`WITH ranked AS (
      SELECT q.question_id, a.correct, o.sequence,
        row_number() OVER (PARTITION BY q.question_id ORDER BY o.sequence DESC) AS position
      FROM assessment_attempts a JOIN assessment_attempt_order o ON o.attempt_id=a.attempt_id
      JOIN question_issues q ON (q.learner_id,q.session_id,q.issue_id)=(a.learner_id,a.session_id,a.issue_id)
      JOIN learning_sessions s ON (s.learner_id,s.session_id)=(q.learner_id,q.session_id)
      WHERE a.learner_id=? AND q.objective_id=? AND q.curriculum_digest=?
        AND s.curriculum_package_id=? AND s.curriculum_content_version=? AND s.curriculum_digest=q.curriculum_digest
        AND s.topic_id=? AND s.chapter_id=? AND q.assessment_rule_version=? AND a.assessment_rule_version=?
        AND q.state='answered')
      SELECT question_id, correct, sequence FROM ranked WHERE position=1 ORDER BY sequence DESC LIMIT 5`)
      .all(...binding,session.topicId,session.chapterId,ruleVersion,ruleVersion);
    const outcomes: ObjectiveEvidence['outcomes'] = rows.map(row => ({ questionId: row.question_id as QuestionId,
      correct: row.correct === 1, origin: 'legacy_independence_unknown' }));
    const correct = outcomes.filter(o => o.correct).length;
    let signal: PlanningSignal = 'unknown';
    if (correct > 0) signal = correct === outcomes.length ? 'recent_success' : 'mixed_evidence';
    else if (outcomes.length >= 2) signal = 'recent_difficulty';
    if (ownTransaction) db.execTrusted('COMMIT');
    const evidence: ObjectiveEvidence = { objectiveId, curriculumDigest: index.digest, ruleVersion,
      progress: (stored?.state ?? 'not_started') as ObjectiveProgressState, outcomes, signal, confirmedMisconception: null };
    return { evidence, progressRevision: stored?.last_revision ?? null, sequences: rows.map(row => row.sequence) };
  } catch (error) {
    if (ownTransaction && db.isTransaction) db.execTrusted('ROLLBACK');
    throw error;
  }
}
