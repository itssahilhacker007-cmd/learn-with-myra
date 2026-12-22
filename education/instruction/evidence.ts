import type { ObjectiveId, ObjectiveProgressState, QuestionId } from '../../shared/education/contracts.v1';
import type { CurriculumIndex } from '../curriculum/index';
import type { StudentDatabase } from '../storage/sqlite';
import type { AuthorizedLearnerContext } from '../storage/identity';
import { SYNTHETIC_MASTERY_V2 } from '../assessment/masteryPolicy';
import { contentSeal, pinnedQuestion } from './exposureRepo';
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
    // Detect gaps across the whole compatible scope before filtering. Only ordered
    // attempts can rank, but any gap still disqualifies targeted corrections.
    const rows = db.prepare(`WITH compatible AS (
      SELECT q.question_id, a.correct, o.sequence, a.attempt_id, q.issue_id, q.session_id, q.learner_id,
        q.assessment_definition_seal, q.answer_kind, a.answer_kind AS submitted_kind, s.objective_id AS restriction,
        count(*) FILTER (WHERE o.sequence IS NULL OR o.sequence NOT BETWEEN 1 AND 9007199254740991) OVER () AS unordered
      FROM assessment_attempts a LEFT JOIN assessment_attempt_order o ON o.attempt_id=a.attempt_id
      JOIN question_issues q ON (q.learner_id,q.session_id,q.issue_id)=(a.learner_id,a.session_id,a.issue_id)
      JOIN learning_sessions s ON (s.learner_id,s.session_id)=(q.learner_id,q.session_id)
      WHERE a.learner_id=? AND q.objective_id=? AND q.curriculum_digest=?
        AND s.curriculum_package_id=? AND s.curriculum_content_version=? AND s.curriculum_digest=q.curriculum_digest
        AND s.topic_id=? AND s.chapter_id=? AND q.assessment_rule_version=? AND a.assessment_rule_version=?
        AND q.state='answered'),
      ranked AS (
        SELECT *, row_number() OVER (PARTITION BY question_id ORDER BY sequence DESC) AS position
        FROM compatible WHERE sequence BETWEEN 1 AND 9007199254740991),
      recent AS (SELECT * FROM ranked WHERE position=1 ORDER BY sequence DESC LIMIT 5)
      SELECT r.*,m.mapping_id,c.definition_digest,c.origin_at_issue,c.final_origin,
        c.attempt_id AS consumed_attempt,c.attempt_sequence AS consumed_sequence FROM recent r
      LEFT JOIN assessment_misconception_evidence m USING(attempt_id)
      LEFT JOIN instruction_checks c USING(learner_id,session_id,issue_id)
      ORDER BY r.sequence DESC`)
      .all(...binding,session.topicId,session.chapterId,ruleVersion,ruleVersion);
    // Enrich only after the window is closed. Never replace an ineligible row with an older error.
    const outcomes: ObjectiveEvidence['outcomes'] = [];
    const vector = rows.map(row => {
      const question = row.question_id as QuestionId;
      let definition;
      try { definition = pinnedQuestion(index, question); } catch { /* unavailable authority */ }
      const current = definition ? contentSeal('question', definition) : null;
      const seal = row.definition_digest ?? row.assessment_definition_seal;
      const compatible = !!definition && row.unordered === 0
        && seal === current && (row.assessment_definition_seal === null || row.assessment_definition_seal === current)
        && (!row.restriction || row.restriction === objectiveId) && definition.objectiveId === objectiveId
        && definition.topicId === session.topicId && definition.chapterId === session.chapterId
        && definition.ruleVersion === ruleVersion && definition.protectedAnswer.kind === row.answer_kind
        && row.answer_kind === row.submitted_kind;
      // Only a scored, sealed check may carry a positive pre-issue witness.
      // Do not consult disclosures made after the attempt or infer independence.
      const assisted = compatible && row.definition_digest === current && row.assessment_definition_seal === current
        && row.origin_at_issue === 'known_assisted' && (row.final_origin === null
          || (row.final_origin === 'known_assisted' && row.consumed_attempt === row.attempt_id
            && row.consumed_sequence === row.sequence));
      outcomes.push({ questionId: question, correct: row.correct === 1,
        origin: assisted ? 'known_assisted' : 'legacy_independence_unknown' });
      const eligible = compatible && row.correct === 0 && !!definition.misconceptions?.some(mapping =>
          mapping.id === row.mapping_id && mapping.objectiveId === objectiveId && mapping.ruleVersion === ruleVersion);
      return { question, issue: row.issue_id, attempt: row.attempt_id, sequence: row.sequence, session: row.session_id,
        seal, current, mapping: row.mapping_id, eligible, correct: row.correct };
    });
    const correct = outcomes.filter(o => o.correct).length;
    let signal: PlanningSignal = 'unknown';
    if (correct > 0) signal = correct === outcomes.length ? 'recent_success' : 'mixed_evidence';
    else if (outcomes.length >= 2) signal = 'recent_difficulty';
    if (ownTransaction) db.execTrusted('COMMIT');
    const evidence: ObjectiveEvidence = { objectiveId, curriculumDigest: index.digest, ruleVersion,
      progress: (stored?.state ?? 'not_started') as ObjectiveProgressState, outcomes, signal, confirmedMisconception: null };
    return { evidence, vector, scope: [session.chapterId, session.topicId, objectiveId, index.packageId,
      index.contentVersion, index.digest, index.publicationId, ruleVersion], progressRevision: stored?.last_revision ?? null, sequences: rows.map(row => row.sequence) };
  } catch (error) {
    if (ownTransaction && db.isTransaction) db.execTrusted('ROLLBACK');
    throw error;
  }
}
