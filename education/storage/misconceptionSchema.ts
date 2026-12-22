// V6. NULL is preserved on upgrade. Only the non-evaluator synthetic-1 test policy
// can still issue an unsealed projection. It cannot qualify for v2 evidence.
export const MISCONCEPTION_SCHEMA_V6 = `
ALTER TABLE question_issues ADD COLUMN assessment_definition_seal TEXT
  CHECK (assessment_definition_seal IS NULL OR
    (length(assessment_definition_seal) = 64 AND instr(assessment_definition_seal,char(0))=0
     AND assessment_definition_seal NOT GLOB '*[^0-9a-f]*'));

CREATE TABLE assessment_misconception_evidence (
  attempt_id TEXT PRIMARY KEY NOT NULL
    REFERENCES assessment_attempt_order(attempt_id) ON DELETE CASCADE,
  mapping_id TEXT NOT NULL CHECK (
    instr(mapping_id,char(0))=0 AND typeof(mapping_id)='text' AND length(mapping_id) BETWEEN 1 AND 64
    AND mapping_id NOT GLOB '*[^A-Za-z0-9._-]*')
) STRICT, WITHOUT ROWID;

CREATE TRIGGER mapped_attempt_insert BEFORE INSERT ON assessment_misconception_evidence
WHEN EXISTS (SELECT 1 FROM assessment_misconception_evidence
             WHERE attempt_id = NEW.attempt_id)
  OR NOT EXISTS (
    SELECT 1 FROM assessment_attempt_order o
    JOIN assessment_attempts a ON a.attempt_id = o.attempt_id
    JOIN question_issues q USING (learner_id, session_id, issue_id)
    JOIN learning_sessions s USING (learner_id, session_id)
    LEFT JOIN instruction_checks c USING (learner_id, session_id, issue_id)
    WHERE o.attempt_id = NEW.attempt_id AND o.sequence BETWEEN 1 AND 9007199254740991
      AND a.correct = 0 AND a.answer_kind = q.answer_kind
      AND a.assessment_rule_version = q.assessment_rule_version
      AND q.state = 'issued' AND s.state = 'active'
      AND q.curriculum_digest = s.curriculum_digest
      AND (s.objective_id IS NULL OR s.objective_id = q.objective_id)
      AND COALESCE(c.definition_digest, q.assessment_definition_seal) IS NOT NULL
      AND (c.issue_id IS NULL OR q.assessment_definition_seal IS NULL
           OR c.definition_digest = q.assessment_definition_seal))
BEGIN SELECT RAISE(ABORT, 'invalid mapped attempt'); END;

CREATE TRIGGER mapped_attempt_update BEFORE UPDATE ON assessment_misconception_evidence
BEGIN SELECT RAISE(ABORT, 'immutable mapped attempt'); END;

CREATE TRIGGER mapped_attempt_delete BEFORE DELETE ON assessment_misconception_evidence
WHEN EXISTS (SELECT 1 FROM assessment_attempt_order WHERE attempt_id = OLD.attempt_id)
BEGIN SELECT RAISE(ABORT, 'owned evidence'); END;

-- Check incoming collisions before SQLite conflict resolution, including when
-- recursive_triggers is off. Updates cannot change any unique identity.
CREATE TRIGGER evidence_learner_insert BEFORE INSERT ON learners
WHEN EXISTS(SELECT 1 FROM learners WHERE rowid=NEW.rowid OR learner_id=NEW.learner_id)
BEGIN SELECT RAISE(ABORT,'learner collision'); END;
CREATE TRIGGER evidence_learner_update BEFORE UPDATE ON learners
WHEN NEW.rowid IS NOT OLD.rowid OR NEW.learner_id IS NOT OLD.learner_id
BEGIN SELECT RAISE(ABORT,'immutable learner identity'); END;

CREATE TRIGGER evidence_session_insert BEFORE INSERT ON learning_sessions
WHEN EXISTS(SELECT 1 FROM learning_sessions WHERE rowid=NEW.rowid OR session_id=NEW.session_id)
BEGIN SELECT RAISE(ABORT,'session collision'); END;
CREATE TRIGGER evidence_session_update BEFORE UPDATE ON learning_sessions
WHEN NEW.rowid IS NOT OLD.rowid OR NEW.session_id IS NOT OLD.session_id OR NEW.learner_id IS NOT OLD.learner_id
 OR (EXISTS(SELECT 1 FROM question_issues WHERE session_id=OLD.session_id AND learner_id=OLD.learner_id)
 AND (NEW.topic_id IS NOT OLD.topic_id OR NEW.chapter_id IS NOT OLD.chapter_id
 OR NEW.objective_id IS NOT OLD.objective_id OR NEW.lesson_id IS NOT OLD.lesson_id
 OR NEW.curriculum_package_id IS NOT OLD.curriculum_package_id
 OR NEW.curriculum_content_version IS NOT OLD.curriculum_content_version
 OR NEW.curriculum_digest IS NOT OLD.curriculum_digest OR NEW.requested_language IS NOT OLD.requested_language
 OR NEW.started_at_ms IS NOT OLD.started_at_ms OR NEW.expires_at_ms IS NOT OLD.expires_at_ms
 OR (OLD.state<>'active' AND OLD.state<>NEW.state)))
BEGIN SELECT RAISE(ABORT,'immutable assessment session'); END;
CREATE TRIGGER evidence_session_delete BEFORE DELETE ON learning_sessions
WHEN EXISTS(SELECT 1 FROM learners WHERE learner_id=OLD.learner_id)
 AND EXISTS(SELECT 1 FROM question_issues WHERE session_id=OLD.session_id AND learner_id=OLD.learner_id)
BEGIN SELECT RAISE(ABORT,'owned assessment session'); END;

CREATE TRIGGER evidence_issue_insert BEFORE INSERT ON question_issues
WHEN (NEW.assessment_definition_seal IS NULL AND NEW.assessment_rule_version<>'synthetic-1')
 OR NEW.state<>'issued'
 OR EXISTS(SELECT 1 FROM question_issues WHERE rowid=NEW.rowid OR issue_id=NEW.issue_id
   OR (learner_id=NEW.learner_id AND session_id=NEW.session_id AND state='issued'))
BEGIN SELECT RAISE(ABORT,'invalid assessment issue'); END;
CREATE TRIGGER evidence_issue_update BEFORE UPDATE ON question_issues
WHEN NEW.rowid IS NOT OLD.rowid OR NEW.issue_id IS NOT OLD.issue_id
 OR NEW.learner_id IS NOT OLD.learner_id OR NEW.session_id IS NOT OLD.session_id
 OR NEW.assessment_definition_seal IS NOT OLD.assessment_definition_seal
 OR NEW.question_id IS NOT OLD.question_id OR NEW.objective_id IS NOT OLD.objective_id
 OR NEW.assessment_rule_version IS NOT OLD.assessment_rule_version OR NEW.answer_kind IS NOT OLD.answer_kind
 OR NEW.curriculum_digest IS NOT OLD.curriculum_digest OR NEW.issued_at_ms IS NOT OLD.issued_at_ms
 OR NEW.expires_at_ms IS NOT OLD.expires_at_ms OR OLD.state<>'issued' OR NEW.state NOT IN ('answered','expired')
 OR (NEW.state='answered') <> EXISTS(SELECT 1 FROM assessment_attempts a
   JOIN assessment_attempt_order o USING(attempt_id) WHERE a.learner_id=OLD.learner_id AND a.issue_id=OLD.issue_id)
BEGIN SELECT RAISE(ABORT,'invalid assessment transition'); END;
CREATE TRIGGER evidence_issue_delete BEFORE DELETE ON question_issues
WHEN EXISTS(SELECT 1 FROM learning_sessions WHERE session_id=OLD.session_id)
BEGIN SELECT RAISE(ABORT,'owned issue'); END;
CREATE TRIGGER evidence_check_insert BEFORE INSERT ON instruction_checks
WHEN NOT EXISTS(SELECT 1 FROM question_issues WHERE issue_id=NEW.issue_id
 AND assessment_definition_seal=NEW.definition_digest)
BEGIN SELECT RAISE(ABORT,'missing or conflicting assessment seal'); END;

CREATE TRIGGER evidence_attempt_insert BEFORE INSERT ON assessment_attempts
WHEN EXISTS(SELECT 1 FROM assessment_attempts WHERE rowid=NEW.rowid OR attempt_id=NEW.attempt_id
 OR (learner_id=NEW.learner_id AND issue_id=NEW.issue_id))
 OR NOT EXISTS(SELECT 1 FROM question_issues WHERE issue_id=NEW.issue_id AND state='issued'
 AND learner_id=NEW.learner_id AND session_id=NEW.session_id AND answer_kind=NEW.answer_kind
 AND assessment_rule_version=NEW.assessment_rule_version)
BEGIN SELECT RAISE(ABORT,'invalid attempt'); END;
CREATE TRIGGER evidence_attempt_update BEFORE UPDATE ON assessment_attempts
BEGIN SELECT RAISE(ABORT,'immutable assessment attempt'); END;
CREATE TRIGGER evidence_attempt_delete BEFORE DELETE ON assessment_attempts
WHEN EXISTS(SELECT 1 FROM question_issues WHERE issue_id=OLD.issue_id)
BEGIN SELECT RAISE(ABORT,'owned attempt'); END;

CREATE TRIGGER evidence_order_insert BEFORE INSERT ON assessment_attempt_order
WHEN EXISTS(SELECT 1 FROM assessment_attempt_order WHERE sequence=NEW.sequence OR attempt_id=NEW.attempt_id)
 OR NOT EXISTS(SELECT 1 FROM assessment_attempts a JOIN question_issues q USING(learner_id,session_id,issue_id)
 WHERE a.attempt_id=NEW.attempt_id AND q.state='issued')
BEGIN SELECT RAISE(ABORT,'invalid assessment sequence'); END;
CREATE TRIGGER evidence_order_bounds AFTER INSERT ON assessment_attempt_order
WHEN NEW.sequence NOT BETWEEN 1 AND 9007199254740991 OR NEW.sequence<>(SELECT max(sequence) FROM assessment_attempt_order)
BEGIN SELECT RAISE(ABORT,'invalid assessment order'); END;
CREATE TRIGGER evidence_order_update BEFORE UPDATE ON assessment_attempt_order
BEGIN SELECT RAISE(ABORT,'immutable assessment sequence'); END;
CREATE TRIGGER evidence_order_delete BEFORE DELETE ON assessment_attempt_order
WHEN EXISTS(SELECT 1 FROM assessment_attempts WHERE attempt_id=OLD.attempt_id)
BEGIN SELECT RAISE(ABORT,'owned assessment sequence'); END;
`;
