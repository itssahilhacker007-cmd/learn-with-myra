export const INSTRUCTION_SCHEMA_V5 = `CREATE TABLE instruction_commands (
  learner_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  request_id TEXT NOT NULL CHECK(length(request_id)=36),
  payload_mac TEXT NOT NULL CHECK(length(payload_mac)=64
    AND payload_mac NOT GLOB '*[^0-9a-f]*'),
  expected_revision INTEGER NOT NULL CHECK(expected_revision BETWEEN 0 AND 127),
  expected_step TEXT,
  kind TEXT NOT NULL CHECK(kind IN
    ('start','reply','doubt','help','explain','continue','check','return','finish')),
  state TEXT NOT NULL CHECK(state IN ('pending','completed','failed')),
  created_ms INTEGER NOT NULL CHECK(created_ms BETWEEN 0 AND 9007199254680991),
  expires_ms INTEGER NOT NULL CHECK(expires_ms=created_ms+60000),
  lease_token TEXT,
  lease_until_ms INTEGER,
  base_epoch INTEGER NOT NULL CHECK(base_epoch BETWEEN 0 AND 9007199254740991),
  dependencies_mac TEXT NOT NULL CHECK(length(dependencies_mac)=64
    AND dependencies_mac NOT GLOB '*[^0-9a-f]*'),
  teaching_key TEXT CHECK(teaching_key IS NULL OR length(teaching_key)=42),
  terminal_ms INTEGER,
  result_revision INTEGER,
  result_step TEXT,
  delivery_epoch INTEGER CHECK(delivery_epoch IS NULL
    OR delivery_epoch BETWEEN 0 AND 9007199254740991),
  delivery_class TEXT CHECK(delivery_class IS NULL
    OR delivery_class IN ('unrestricted','exact_issue','neutral')),
  result_descriptor TEXT CHECK(result_descriptor IS NULL OR
    (json_valid(result_descriptor) AND
     length(CAST(result_descriptor AS BLOB)) BETWEEN 2 AND 32768)),
  failure_status INTEGER,
  failure_code TEXT,
  PRIMARY KEY(learner_id,session_id,request_id),
  FOREIGN KEY(learner_id,session_id)
    REFERENCES learning_sessions(learner_id,session_id) ON DELETE CASCADE,
  CHECK((kind='start' AND expected_revision=0 AND expected_step IS NULL)
    OR (kind<>'start' AND expected_revision>0 AND expected_step IS NOT NULL
        AND length(expected_step)=41)),
  CHECK((state='pending' AND lease_token IS NOT NULL AND length(lease_token)=36
      AND lease_until_ms IS NOT NULL
      AND lease_until_ms BETWEEN created_ms+1 AND expires_ms
      AND terminal_ms IS NULL)
    OR (state<>'pending' AND lease_token IS NULL AND lease_until_ms IS NULL
      AND terminal_ms IS NOT NULL
      AND terminal_ms BETWEEN created_ms AND 9007199254740991)),
  CHECK((state='completed' AND result_revision IS NOT NULL
      AND result_revision=expected_revision+1 AND result_step IS NOT NULL
      AND length(result_step)=41 AND delivery_epoch IS NOT NULL
      AND delivery_class IS NOT NULL AND result_descriptor IS NOT NULL
      AND failure_status IS NULL AND failure_code IS NULL)
    OR (state IN ('pending','failed') AND result_revision IS NULL
      AND result_step IS NULL AND delivery_epoch IS NULL
      AND delivery_class IS NULL AND result_descriptor IS NULL
      AND ((state='pending' AND failure_status IS NULL AND failure_code IS NULL)
        OR (state='failed' AND failure_status IS NOT NULL
          AND failure_status IN (409,503,504) AND failure_code IS NOT NULL
          AND failure_code IN ('BUSY','SESSION_NOT_ACTIVE','IDEMPOTENCY_CONFLICT',
            'CONTENT_UNAVAILABLE','MODEL_UNAVAILABLE','SERVICE_UNAVAILABLE','TIMEOUT')))))
) STRICT, WITHOUT ROWID;

CREATE UNIQUE INDEX instruction_one_pending
  ON instruction_commands(learner_id,session_id) WHERE state='pending';
CREATE UNIQUE INDEX instruction_one_revision
  ON instruction_commands(learner_id,session_id,result_revision)
  WHERE state='completed';
CREATE UNIQUE INDEX instruction_one_step
  ON instruction_commands(result_step) WHERE state='completed';
CREATE UNIQUE INDEX instruction_one_teaching_key
  ON instruction_commands(learner_id,session_id,teaching_key)
  WHERE teaching_key IS NOT NULL;
CREATE INDEX instruction_pending_expiry
  ON instruction_commands(expires_ms) WHERE state='pending';

CREATE TABLE instruction_sessions (
  learner_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  target_objective TEXT NOT NULL CHECK(length(target_objective) BETWEEN 1 AND 160),
  stage TEXT NOT NULL CHECK(stage IN
    ('guide','assist','explain','reinforce','detour','check','complete')),
  revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 128),
  step_id TEXT NOT NULL CHECK(length(step_id)=41),
  current_request TEXT NOT NULL CHECK(length(current_request)=36),
  assistance_depth INTEGER NOT NULL CHECK(assistance_depth BETWEEN 0 AND 3),
  detour_relation TEXT CHECK(detour_relation IS NULL OR length(detour_relation) BETWEEN 1 AND 160),
  support_objective TEXT CHECK(support_objective IS NULL OR length(support_objective) BETWEEN 1 AND 160),
  support_concept TEXT CHECK(support_concept IS NULL OR length(support_concept) BETWEEN 1 AND 160),
  outstanding_issue TEXT,
  last_consumed_sequence INTEGER CHECK(last_consumed_sequence IS NULL
    OR last_consumed_sequence BETWEEN 1 AND 9007199254740991),
  updated_ms INTEGER NOT NULL CHECK(updated_ms BETWEEN 0 AND 9007199254740991),
  PRIMARY KEY(learner_id,session_id),
  FOREIGN KEY(learner_id,session_id)
    REFERENCES learning_sessions(learner_id,session_id) ON DELETE CASCADE,
  FOREIGN KEY(learner_id,session_id,current_request)
    REFERENCES instruction_commands(learner_id,session_id,request_id),
  FOREIGN KEY(learner_id,session_id,outstanding_issue)
    REFERENCES question_issues(learner_id,session_id,issue_id),
  CHECK((stage='detour' AND detour_relation IS NOT NULL AND support_objective IS NOT NULL)
    OR (stage<>'detour' AND detour_relation IS NULL AND support_objective IS NULL
        AND support_concept IS NULL)),
  CHECK((stage='check' AND outstanding_issue IS NOT NULL)
    OR (stage<>'check' AND outstanding_issue IS NULL)),
  CHECK(revision<128 OR stage='complete')
) STRICT, WITHOUT ROWID;

CREATE TABLE instruction_exposures (
  learner_id TEXT NOT NULL REFERENCES learners(learner_id) ON DELETE CASCADE,
  objective_key TEXT NOT NULL CHECK(length(objective_key) BETWEEN 1 AND 160),
  digest_key TEXT NOT NULL,
  family_key TEXT NOT NULL CHECK(length(family_key) BETWEEN 1 AND 160),
  first_ms INTEGER NOT NULL CHECK(first_ms BETWEEN 0 AND 9007199254740991),
  PRIMARY KEY(learner_id,objective_key,digest_key,family_key),
  CHECK((objective_key='*' AND digest_key='*'
         AND family_key IN ('coverage_from_creation','unknown'))
    OR (objective_key<>'*' AND length(digest_key)=64
         AND digest_key NOT GLOB '*[^0-9a-f]*'
         AND (family_key='unknown' OR family_key LIKE '%:exposure:%')))
) STRICT, WITHOUT ROWID;

CREATE TABLE instruction_checks (
  learner_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  issue_id TEXT NOT NULL,
  issued_request TEXT NOT NULL,
  definition_digest TEXT NOT NULL CHECK(length(definition_digest)=64
    AND definition_digest NOT GLOB '*[^0-9a-f]*'),
  origin_at_issue TEXT NOT NULL CHECK(origin_at_issue IN
    ('known_independent','known_assisted','legacy_independence_unknown')),
  issued_ms INTEGER NOT NULL CHECK(issued_ms BETWEEN 0 AND 9007199254740991),
  consumed_request TEXT,
  attempt_id TEXT,
  attempt_sequence INTEGER CHECK(attempt_sequence IS NULL
    OR attempt_sequence BETWEEN 1 AND 9007199254740991),
  final_origin TEXT CHECK(final_origin IS NULL OR final_origin IN
    ('known_independent','known_assisted','legacy_independence_unknown')),
  PRIMARY KEY(learner_id,session_id,issue_id),
  UNIQUE(learner_id,session_id,issued_request),
  UNIQUE(learner_id,session_id,consumed_request),
  UNIQUE(attempt_id),
  FOREIGN KEY(learner_id,session_id,issue_id)
    REFERENCES question_issues(learner_id,session_id,issue_id) ON DELETE CASCADE,
  FOREIGN KEY(learner_id,session_id,issued_request)
    REFERENCES instruction_commands(learner_id,session_id,request_id),
  FOREIGN KEY(learner_id,session_id,consumed_request)
    REFERENCES instruction_commands(learner_id,session_id,request_id),
  FOREIGN KEY(attempt_id) REFERENCES assessment_attempts(attempt_id),
  FOREIGN KEY(attempt_sequence) REFERENCES assessment_attempt_order(sequence),
  CHECK((consumed_request IS NULL AND attempt_id IS NULL AND attempt_sequence IS NULL
          AND final_origin IS NULL)
    OR (consumed_request IS NOT NULL AND attempt_id IS NOT NULL
          AND attempt_sequence IS NOT NULL AND final_origin IS NOT NULL))
) STRICT, WITHOUT ROWID;
CREATE TRIGGER instruction_commands_no_replace BEFORE INSERT ON instruction_commands
WHEN EXISTS(SELECT 1 FROM instruction_commands AS x WHERE x.learner_id=NEW.learner_id AND x.session_id=NEW.session_id AND x.request_id=NEW.request_id)
BEGIN SELECT RAISE(ABORT,'instruction identity already exists'); END;

CREATE TRIGGER instruction_commands_delete_guard BEFORE DELETE ON instruction_commands
WHEN EXISTS(SELECT 1 FROM learners WHERE learner_id=OLD.learner_id)
BEGIN SELECT RAISE(ABORT,'instruction history retained'); END;
CREATE TRIGGER instruction_sessions_no_replace BEFORE INSERT ON instruction_sessions
WHEN EXISTS(SELECT 1 FROM instruction_sessions AS x WHERE x.learner_id=NEW.learner_id AND x.session_id=NEW.session_id)
BEGIN SELECT RAISE(ABORT,'instruction identity already exists'); END;

CREATE TRIGGER instruction_sessions_delete_guard BEFORE DELETE ON instruction_sessions
WHEN EXISTS(SELECT 1 FROM learners WHERE learner_id=OLD.learner_id)
BEGIN SELECT RAISE(ABORT,'instruction history retained'); END;
CREATE TRIGGER instruction_checks_no_replace BEFORE INSERT ON instruction_checks
WHEN EXISTS(SELECT 1 FROM instruction_checks AS x WHERE x.learner_id=NEW.learner_id AND x.session_id=NEW.session_id AND x.issue_id=NEW.issue_id)
BEGIN SELECT RAISE(ABORT,'instruction identity already exists'); END;

CREATE TRIGGER instruction_checks_delete_guard BEFORE DELETE ON instruction_checks
WHEN EXISTS(SELECT 1 FROM learners WHERE learner_id=OLD.learner_id)
BEGIN SELECT RAISE(ABORT,'instruction history retained'); END;
CREATE TRIGGER instruction_exposures_no_replace BEFORE INSERT ON instruction_exposures
WHEN EXISTS(SELECT 1 FROM instruction_exposures AS x WHERE x.learner_id=NEW.learner_id AND x.objective_key=NEW.objective_key AND x.digest_key=NEW.digest_key AND x.family_key=NEW.family_key)
BEGIN SELECT RAISE(ABORT,'instruction identity already exists'); END;

CREATE TRIGGER instruction_exposures_delete_guard BEFORE DELETE ON instruction_exposures
WHEN EXISTS(SELECT 1 FROM learners WHERE learner_id=OLD.learner_id)
BEGIN SELECT RAISE(ABORT,'instruction history retained'); END;
CREATE TRIGGER instruction_command_insert BEFORE INSERT ON instruction_commands
WHEN NEW.state<>'pending' OR EXISTS (
  SELECT 1 FROM instruction_commands c WHERE c.learner_id=NEW.learner_id
  AND c.session_id=NEW.session_id
  AND (c.state='pending' OR c.teaching_key=NEW.teaching_key))
OR (SELECT count(*) FROM instruction_commands c WHERE c.learner_id=NEW.learner_id
    AND c.session_id=NEW.session_id)>=256
BEGIN SELECT RAISE(ABORT,'invalid instruction reservation'); END;

CREATE TRIGGER instruction_command_update BEFORE UPDATE ON instruction_commands
WHEN OLD.state<>'pending' OR NEW.learner_id<>OLD.learner_id
 OR NEW.session_id<>OLD.session_id OR NEW.request_id<>OLD.request_id
 OR NEW.kind<>OLD.kind OR NEW.payload_mac<>OLD.payload_mac
 OR NEW.expected_revision<>OLD.expected_revision OR NEW.expected_step IS NOT OLD.expected_step
 OR NEW.created_ms<>OLD.created_ms OR NEW.expires_ms<>OLD.expires_ms
 OR NEW.dependencies_mac<>OLD.dependencies_mac OR NEW.base_epoch<>OLD.base_epoch
 OR NEW.teaching_key IS NOT OLD.teaching_key
 OR (NEW.state='completed' AND (NEW.terminal_ms>=OLD.lease_until_ms
     OR NEW.terminal_ms>=OLD.expires_ms OR EXISTS (
       SELECT 1 FROM instruction_commands c WHERE c.state='completed'
       AND (c.result_step=NEW.result_step OR (c.learner_id=NEW.learner_id
       AND c.session_id=NEW.session_id AND c.result_revision=NEW.result_revision)))))
BEGIN SELECT RAISE(ABORT,'invalid instruction command transition'); END;

CREATE TRIGGER instruction_session_start BEFORE INSERT ON instruction_sessions
WHEN NEW.revision<>1 OR NEW.last_consumed_sequence IS NOT NULL OR NOT EXISTS (
 SELECT 1 FROM instruction_commands c WHERE c.learner_id=NEW.learner_id
 AND c.session_id=NEW.session_id AND c.request_id=NEW.current_request
 AND c.kind='start' AND c.state='completed' AND c.result_revision=1
 AND c.result_step=NEW.step_id)
BEGIN SELECT RAISE(ABORT,'invalid instruction start'); END;

CREATE TRIGGER instruction_session_advance BEFORE UPDATE ON instruction_sessions
WHEN OLD.stage='complete' OR NEW.learner_id<>OLD.learner_id
 OR NEW.session_id<>OLD.session_id OR NEW.target_objective<>OLD.target_objective
 OR NEW.revision<>OLD.revision+1 OR NEW.updated_ms<OLD.updated_ms
 OR (OLD.last_consumed_sequence IS NOT NULL AND
     (NEW.last_consumed_sequence IS NULL OR NEW.last_consumed_sequence<OLD.last_consumed_sequence))
 OR NOT EXISTS (SELECT 1 FROM instruction_commands c WHERE c.learner_id=NEW.learner_id
   AND c.session_id=NEW.session_id AND c.request_id=NEW.current_request
   AND c.state='completed' AND c.expected_step=OLD.step_id
   AND c.result_revision=NEW.revision AND c.result_step=NEW.step_id)
BEGIN SELECT RAISE(ABORT,'invalid instruction advancement'); END;

CREATE TRIGGER instruction_exposure_immutable BEFORE UPDATE ON instruction_exposures
BEGIN SELECT RAISE(ABORT,'immutable exposure'); END;

CREATE TRIGGER instruction_family_cap BEFORE INSERT ON instruction_exposures
WHEN NEW.objective_key<>'*' AND NEW.family_key<>'unknown' AND
 (SELECT count(*) FROM instruction_exposures e WHERE e.learner_id=NEW.learner_id
  AND e.objective_key=NEW.objective_key AND e.digest_key=NEW.digest_key
  AND e.family_key<>'unknown')>=128
BEGIN SELECT RAISE(ABORT,'exposure family limit'); END;

CREATE TRIGGER instruction_check_insert BEFORE INSERT ON instruction_checks
WHEN NEW.attempt_id IS NOT NULL OR EXISTS (
  SELECT 1 FROM instruction_checks c WHERE c.learner_id=NEW.learner_id
   AND c.session_id=NEW.session_id AND c.issued_request=NEW.issued_request)
BEGIN SELECT RAISE(ABORT,'invalid check association'); END;

CREATE TRIGGER instruction_check_consume BEFORE UPDATE ON instruction_checks
WHEN OLD.attempt_id IS NOT NULL OR NEW.attempt_id IS NULL
 OR NEW.learner_id<>OLD.learner_id OR NEW.session_id<>OLD.session_id
 OR NEW.issue_id<>OLD.issue_id OR NEW.issued_request<>OLD.issued_request
 OR NEW.definition_digest<>OLD.definition_digest OR NEW.origin_at_issue<>OLD.origin_at_issue
 OR NEW.issued_ms<>OLD.issued_ms
 OR (NEW.final_origin='known_independent' AND OLD.origin_at_issue<>'known_independent')
 OR EXISTS(SELECT 1 FROM instruction_checks c WHERE c.issue_id<>OLD.issue_id
   AND (c.attempt_id=NEW.attempt_id OR (c.learner_id=NEW.learner_id
   AND c.session_id=NEW.session_id AND c.consumed_request=NEW.consumed_request)))
 OR NOT EXISTS(SELECT 1 FROM assessment_attempts a
   JOIN assessment_attempt_order o ON o.attempt_id=a.attempt_id
   JOIN question_issues q ON q.issue_id=a.issue_id
   WHERE a.learner_id=NEW.learner_id AND a.session_id=NEW.session_id
   AND a.issue_id=NEW.issue_id AND a.attempt_id=NEW.attempt_id
   AND o.sequence=NEW.attempt_sequence AND q.state='answered'
   AND q.assessment_rule_version=a.assessment_rule_version)
BEGIN SELECT RAISE(ABORT,'invalid instruction outcome'); END;
CREATE TRIGGER learners_instruction_insert_guard BEFORE INSERT ON learners
WHEN EXISTS(SELECT 1 FROM learners x WHERE (x.learner_id=NEW.learner_id OR x.rowid=NEW.rowid) AND (EXISTS(SELECT 1 FROM instruction_commands c WHERE c.learner_id=x.learner_id) OR EXISTS(SELECT 1 FROM instruction_exposures c WHERE c.learner_id=x.learner_id)))
BEGIN SELECT RAISE(ABORT,'instruction parent replacement'); END;

CREATE TRIGGER learners_instruction_update_guard BEFORE UPDATE ON learners
WHEN ((NEW.learner_id<>OLD.learner_id OR NEW.rowid<>OLD.rowid) AND (EXISTS(SELECT 1 FROM instruction_commands c WHERE c.learner_id=OLD.learner_id) OR EXISTS(SELECT 1 FROM instruction_exposures c WHERE c.learner_id=OLD.learner_id)))
 OR EXISTS(SELECT 1 FROM learners x WHERE x.rowid<>OLD.rowid
           AND (x.learner_id=NEW.learner_id OR x.rowid=NEW.rowid) AND (EXISTS(SELECT 1 FROM instruction_commands c WHERE c.learner_id=x.learner_id) OR EXISTS(SELECT 1 FROM instruction_exposures c WHERE c.learner_id=x.learner_id)))
BEGIN SELECT RAISE(ABORT,'instruction parent reassignment'); END;
CREATE TRIGGER learning_sessions_instruction_insert_guard BEFORE INSERT ON learning_sessions
WHEN EXISTS(SELECT 1 FROM learning_sessions x WHERE (x.session_id=NEW.session_id OR x.rowid=NEW.rowid) AND (EXISTS(SELECT 1 FROM instruction_commands c WHERE c.session_id=x.session_id)))
BEGIN SELECT RAISE(ABORT,'instruction parent replacement'); END;

CREATE TRIGGER learning_sessions_instruction_update_guard BEFORE UPDATE ON learning_sessions
WHEN ((NEW.session_id<>OLD.session_id OR NEW.rowid<>OLD.rowid) AND (EXISTS(SELECT 1 FROM instruction_commands c WHERE c.session_id=OLD.session_id)))
 OR EXISTS(SELECT 1 FROM learning_sessions x WHERE x.rowid<>OLD.rowid
           AND (x.session_id=NEW.session_id OR x.rowid=NEW.rowid) AND (EXISTS(SELECT 1 FROM instruction_commands c WHERE c.session_id=x.session_id)))
BEGIN SELECT RAISE(ABORT,'instruction parent reassignment'); END;
CREATE TRIGGER instruction_question_issues_insert BEFORE INSERT ON question_issues
WHEN EXISTS(SELECT 1 FROM question_issues x WHERE (x.rowid=NEW.rowid OR x.issue_id=NEW.issue_id OR (x.state='issued' AND NEW.state='issued' AND x.learner_id=NEW.learner_id AND x.session_id=NEW.session_id AND x.question_id=NEW.question_id)) AND EXISTS(SELECT 1 FROM instruction_checks c WHERE c.issue_id=x.issue_id))
BEGIN SELECT RAISE(ABORT,'instruction integrity'); END;
CREATE TRIGGER instruction_question_issues_update BEFORE UPDATE ON question_issues
WHEN EXISTS(SELECT 1 FROM question_issues x WHERE (x.rowid=NEW.rowid OR x.issue_id=NEW.issue_id OR (x.state='issued' AND NEW.state='issued' AND x.learner_id=NEW.learner_id AND x.session_id=NEW.session_id AND x.question_id=NEW.question_id)) AND x.rowid<>OLD.rowid AND EXISTS(SELECT 1 FROM instruction_checks c WHERE c.issue_id=x.issue_id)) OR (EXISTS(SELECT 1 FROM instruction_checks c WHERE c.issue_id=OLD.issue_id) AND (NEW.rowid IS NOT OLD.rowid OR NEW.learner_id IS NOT OLD.learner_id OR NEW.session_id IS NOT OLD.session_id OR NEW.issue_id IS NOT OLD.issue_id OR NEW.question_id IS NOT OLD.question_id OR NEW.objective_id IS NOT OLD.objective_id OR NEW.assessment_rule_version IS NOT OLD.assessment_rule_version OR NEW.curriculum_digest IS NOT OLD.curriculum_digest OR NEW.answer_kind IS NOT OLD.answer_kind OR NEW.issued_at_ms IS NOT OLD.issued_at_ms OR NEW.expires_at_ms IS NOT OLD.expires_at_ms))
BEGIN SELECT RAISE(ABORT,'instruction integrity'); END;
CREATE TRIGGER instruction_question_issues_delete BEFORE DELETE ON question_issues
WHEN EXISTS(SELECT 1 FROM instruction_checks c WHERE c.issue_id=OLD.issue_id) AND EXISTS(SELECT 1 FROM learners WHERE learner_id=OLD.learner_id)
BEGIN SELECT RAISE(ABORT,'instruction integrity'); END;
CREATE TRIGGER instruction_issue_terminal BEFORE UPDATE OF state ON question_issues
WHEN OLD.state<>NEW.state AND OLD.state<>'issued' AND EXISTS(SELECT 1 FROM instruction_checks c WHERE c.issue_id=OLD.issue_id)
BEGIN SELECT RAISE(ABORT,'instruction integrity'); END;
CREATE TRIGGER instruction_assessment_attempts_insert BEFORE INSERT ON assessment_attempts
WHEN EXISTS(SELECT 1 FROM assessment_attempts x WHERE (x.rowid=NEW.rowid OR x.attempt_id=NEW.attempt_id OR (x.learner_id=NEW.learner_id AND x.issue_id=NEW.issue_id)) AND EXISTS(SELECT 1 FROM instruction_checks c WHERE c.issue_id=x.issue_id))
BEGIN SELECT RAISE(ABORT,'instruction integrity'); END;
CREATE TRIGGER instruction_assessment_attempts_update BEFORE UPDATE ON assessment_attempts
WHEN EXISTS(SELECT 1 FROM assessment_attempts x WHERE (x.rowid=NEW.rowid OR x.attempt_id=NEW.attempt_id OR (x.learner_id=NEW.learner_id AND x.issue_id=NEW.issue_id)) AND x.rowid<>OLD.rowid AND EXISTS(SELECT 1 FROM instruction_checks c WHERE c.issue_id=x.issue_id)) OR (EXISTS(SELECT 1 FROM instruction_checks c WHERE c.issue_id=OLD.issue_id) AND (NEW.rowid IS NOT OLD.rowid OR NEW.attempt_id IS NOT OLD.attempt_id OR NEW.learner_id IS NOT OLD.learner_id OR NEW.session_id IS NOT OLD.session_id OR NEW.issue_id IS NOT OLD.issue_id OR NEW.correct IS NOT OLD.correct OR NEW.progress_revision IS NOT OLD.progress_revision OR NEW.answer_kind IS NOT OLD.answer_kind OR NEW.submitted_at_ms IS NOT OLD.submitted_at_ms OR NEW.feedback_code IS NOT OLD.feedback_code OR NEW.assessment_rule_version IS NOT OLD.assessment_rule_version))
BEGIN SELECT RAISE(ABORT,'instruction integrity'); END;
CREATE TRIGGER instruction_assessment_attempts_delete BEFORE DELETE ON assessment_attempts
WHEN EXISTS(SELECT 1 FROM instruction_checks c WHERE c.issue_id=OLD.issue_id) AND EXISTS(SELECT 1 FROM learners WHERE learner_id=OLD.learner_id)
BEGIN SELECT RAISE(ABORT,'instruction integrity'); END;
CREATE TRIGGER instruction_assessment_attempt_order_insert BEFORE INSERT ON assessment_attempt_order
WHEN EXISTS(SELECT 1 FROM assessment_attempt_order x WHERE (x.sequence=NEW.sequence OR x.attempt_id=NEW.attempt_id) AND EXISTS(SELECT 1 FROM assessment_attempts a JOIN instruction_checks c ON c.issue_id=a.issue_id WHERE a.attempt_id=x.attempt_id))
BEGIN SELECT RAISE(ABORT,'instruction integrity'); END;
CREATE TRIGGER instruction_assessment_attempt_order_update BEFORE UPDATE ON assessment_attempt_order
WHEN EXISTS(SELECT 1 FROM assessment_attempt_order x WHERE (x.sequence=NEW.sequence OR x.attempt_id=NEW.attempt_id) AND x.rowid<>OLD.rowid AND EXISTS(SELECT 1 FROM assessment_attempts a JOIN instruction_checks c ON c.issue_id=a.issue_id WHERE a.attempt_id=x.attempt_id)) OR (EXISTS(SELECT 1 FROM assessment_attempts a JOIN instruction_checks c ON c.issue_id=a.issue_id WHERE a.attempt_id=OLD.attempt_id) AND (NEW.sequence IS NOT OLD.sequence OR NEW.attempt_id IS NOT OLD.attempt_id))
BEGIN SELECT RAISE(ABORT,'instruction integrity'); END;
CREATE TRIGGER instruction_assessment_attempt_order_delete BEFORE DELETE ON assessment_attempt_order
WHEN EXISTS(SELECT 1 FROM assessment_attempts a JOIN instruction_checks c ON c.issue_id=a.issue_id WHERE a.attempt_id=OLD.attempt_id) AND EXISTS(SELECT 1 FROM learners WHERE learner_id=(SELECT learner_id FROM assessment_attempts WHERE attempt_id=OLD.attempt_id))
BEGIN SELECT RAISE(ABORT,'instruction integrity'); END;
CREATE TRIGGER instruction_session_scope BEFORE UPDATE ON learning_sessions
WHEN EXISTS(SELECT 1 FROM instruction_commands c WHERE c.session_id=OLD.session_id) AND (NEW.learner_id IS NOT OLD.learner_id OR NEW.topic_id IS NOT OLD.topic_id OR NEW.chapter_id IS NOT OLD.chapter_id OR NEW.objective_id IS NOT OLD.objective_id OR NEW.curriculum_digest IS NOT OLD.curriculum_digest OR NEW.curriculum_content_version IS NOT OLD.curriculum_content_version OR NEW.curriculum_package_id IS NOT OLD.curriculum_package_id OR NEW.requested_language IS NOT OLD.requested_language OR NEW.started_at_ms IS NOT OLD.started_at_ms)
BEGIN SELECT RAISE(ABORT,'instruction integrity'); END;
CREATE TRIGGER instruction_idempotency_ledger_insert BEFORE INSERT ON idempotency_ledger
WHEN EXISTS(SELECT 1 FROM idempotency_ledger x WHERE (x.rowid=NEW.rowid OR (x.learner_id=NEW.learner_id AND x.resource_id=NEW.resource_id AND x.client_request_id=NEW.client_request_id AND x.operation=NEW.operation)) AND EXISTS(SELECT 1 FROM instruction_commands c WHERE c.learner_id=x.learner_id AND c.session_id=x.resource_id AND c.teaching_key=x.client_request_id AND x.operation='teaching_message'))
BEGIN SELECT RAISE(ABORT,'instruction integrity'); END;
CREATE TRIGGER instruction_idempotency_ledger_update BEFORE UPDATE ON idempotency_ledger
WHEN EXISTS(SELECT 1 FROM idempotency_ledger x WHERE (x.rowid=NEW.rowid OR (x.learner_id=NEW.learner_id AND x.resource_id=NEW.resource_id AND x.client_request_id=NEW.client_request_id AND x.operation=NEW.operation)) AND x.rowid<>OLD.rowid AND EXISTS(SELECT 1 FROM instruction_commands c WHERE c.learner_id=x.learner_id AND c.session_id=x.resource_id AND c.teaching_key=x.client_request_id AND x.operation='teaching_message')) OR (EXISTS(SELECT 1 FROM instruction_commands c WHERE c.learner_id=OLD.learner_id AND c.session_id=OLD.resource_id AND c.teaching_key=OLD.client_request_id AND OLD.operation='teaching_message') AND (NEW.rowid IS NOT OLD.rowid OR NEW.learner_id IS NOT OLD.learner_id OR NEW.operation IS NOT OLD.operation OR NEW.resource_id IS NOT OLD.resource_id OR NEW.client_request_id IS NOT OLD.client_request_id OR NEW.payload_mac IS NOT OLD.payload_mac OR NEW.created_at_ms IS NOT OLD.created_at_ms OR NEW.expires_at_ms IS NOT OLD.expires_at_ms))
BEGIN SELECT RAISE(ABORT,'instruction integrity'); END;
CREATE TRIGGER instruction_idempotency_ledger_delete BEFORE DELETE ON idempotency_ledger
WHEN EXISTS(SELECT 1 FROM instruction_commands c WHERE c.learner_id=OLD.learner_id AND c.session_id=OLD.resource_id AND c.teaching_key=OLD.client_request_id AND OLD.operation='teaching_message') AND EXISTS(SELECT 1 FROM learners WHERE learner_id=OLD.learner_id)
BEGIN SELECT RAISE(ABORT,'instruction integrity'); END;
CREATE TRIGGER instruction_private_key BEFORE INSERT ON idempotency_ledger
WHEN NEW.client_request_id GLOB 'instr:*' AND NOT EXISTS(SELECT 1 FROM instruction_commands c WHERE c.learner_id=NEW.learner_id AND c.session_id=NEW.resource_id AND c.teaching_key=NEW.client_request_id AND NEW.operation='teaching_message')
BEGIN SELECT RAISE(ABORT,'instruction integrity'); END;
CREATE TRIGGER instruction_check_command BEFORE INSERT ON instruction_checks
WHEN NOT EXISTS(SELECT 1 FROM instruction_commands c JOIN question_issues q
 ON q.learner_id=c.learner_id AND q.session_id=c.session_id
 WHERE c.learner_id=NEW.learner_id AND c.session_id=NEW.session_id AND c.request_id=NEW.issued_request
 AND c.state='pending' AND c.kind='check' AND q.issue_id=NEW.issue_id AND q.state='issued'
 AND NEW.issued_ms>=q.issued_at_ms AND NEW.issued_ms<q.expires_at_ms)
BEGIN SELECT RAISE(ABORT,'invalid issue command'); END;
CREATE TRIGGER instruction_check_consuming_command BEFORE UPDATE ON instruction_checks
WHEN NOT EXISTS(SELECT 1 FROM instruction_commands c JOIN instruction_sessions s USING(learner_id,session_id)
 WHERE c.learner_id=NEW.learner_id AND c.session_id=NEW.session_id AND c.request_id=NEW.consumed_request
 AND c.state='pending' AND c.kind='continue' AND c.expected_step=s.step_id AND c.expected_revision=s.revision
 AND s.outstanding_issue=NEW.issue_id)
BEGIN SELECT RAISE(ABORT,'invalid consumption command'); END;
CREATE TRIGGER instruction_state_issue BEFORE UPDATE ON instruction_sessions
WHEN (NEW.stage='check' AND NOT EXISTS(SELECT 1 FROM instruction_checks c
 WHERE c.learner_id=NEW.learner_id AND c.session_id=NEW.session_id AND c.issue_id=NEW.outstanding_issue
 AND c.issued_request=NEW.current_request AND c.consumed_request IS NULL))
 OR (NEW.last_consumed_sequence IS NOT OLD.last_consumed_sequence AND NOT EXISTS(SELECT 1 FROM instruction_checks c
 WHERE c.learner_id=NEW.learner_id AND c.session_id=NEW.session_id AND c.issue_id=OLD.outstanding_issue
 AND c.consumed_request=NEW.current_request AND c.attempt_sequence=NEW.last_consumed_sequence))
 OR (OLD.stage='detour' AND NEW.stage='detour' AND
 (OLD.support_objective IS NOT NEW.support_objective OR OLD.support_concept IS NOT NEW.support_concept
 OR OLD.detour_relation IS NOT NEW.detour_relation))
BEGIN SELECT RAISE(ABORT,'invalid instructional association'); END;
CREATE TRIGGER instruction_target_start BEFORE INSERT ON instruction_sessions
WHEN NEW.stage IN ('check','complete') OR NOT EXISTS(SELECT 1 FROM learning_sessions s
 WHERE s.session_id=NEW.session_id AND s.learner_id=NEW.learner_id AND (s.objective_id IS NULL OR s.objective_id=NEW.target_objective))
BEGIN SELECT RAISE(ABORT,'invalid instructional target'); END;`;
