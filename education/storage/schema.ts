/** Initial student-only schema. Assessment, activity and ledger behavior is deferred to 009B. */
export const SCHEMA_V1_SQL = `
CREATE TABLE schema_migrations (
  version INTEGER PRIMARY KEY CHECK (version > 0),
  checksum TEXT NOT NULL CHECK (length(checksum) = 64),
  applied_at_ms INTEGER NOT NULL CHECK (applied_at_ms >= 0)
) STRICT;

CREATE TABLE learners (
  learner_id TEXT PRIMARY KEY CHECK (length(learner_id) BETWEEN 1 AND 160),
  preferred_language TEXT NOT NULL CHECK (preferred_language IN ('en','mr','mixed')),
  state TEXT NOT NULL CHECK (state IN ('active','disabled')),
  created_at_ms INTEGER NOT NULL CHECK (created_at_ms >= 0),
  updated_at_ms INTEGER NOT NULL CHECK (updated_at_ms >= created_at_ms)
) STRICT;

CREATE TABLE access_bindings (
  binding_id TEXT PRIMARY KEY CHECK (length(binding_id) BETWEEN 1 AND 160),
  learner_id TEXT NOT NULL REFERENCES learners(learner_id) ON DELETE CASCADE,
  issuer TEXT NOT NULL CHECK (issuer = 'synthetic_dev'),
  principal_digest TEXT NOT NULL CHECK (length(principal_digest) = 64),
  state TEXT NOT NULL CHECK (state IN ('active','revoked')),
  created_at_ms INTEGER NOT NULL CHECK (created_at_ms >= 0),
  revoked_at_ms INTEGER,
  CHECK ((state = 'active' AND revoked_at_ms IS NULL) OR
         (state = 'revoked' AND revoked_at_ms IS NOT NULL AND revoked_at_ms >= created_at_ms)),
  UNIQUE (issuer, principal_digest)
) STRICT;
CREATE INDEX access_bindings_learner_idx ON access_bindings(learner_id, state);

CREATE TABLE learning_sessions (
  session_id TEXT PRIMARY KEY CHECK (length(session_id) BETWEEN 1 AND 160),
  learner_id TEXT NOT NULL REFERENCES learners(learner_id) ON DELETE CASCADE,
  chapter_id TEXT NOT NULL CHECK (length(chapter_id) BETWEEN 1 AND 160),
  topic_id TEXT NOT NULL CHECK (length(topic_id) BETWEEN 1 AND 160),
  objective_id TEXT CHECK (objective_id IS NULL OR length(objective_id) BETWEEN 1 AND 160),
  lesson_id TEXT CHECK (lesson_id IS NULL OR length(lesson_id) BETWEEN 1 AND 160),
  curriculum_package_id TEXT NOT NULL CHECK (length(curriculum_package_id) BETWEEN 1 AND 160),
  curriculum_content_version TEXT NOT NULL CHECK (length(curriculum_content_version) BETWEEN 1 AND 32),
  curriculum_digest TEXT NOT NULL CHECK (length(curriculum_digest) = 64),
  requested_language TEXT NOT NULL CHECK (requested_language IN ('en','mr','mixed')),
  state TEXT NOT NULL CHECK (state IN ('active','completed','expired','cancelled')),
  started_at_ms INTEGER NOT NULL CHECK (started_at_ms >= 0),
  expires_at_ms INTEGER NOT NULL CHECK (expires_at_ms > started_at_ms),
  ended_at_ms INTEGER,
  CHECK ((state = 'active' AND ended_at_ms IS NULL) OR
         (state <> 'active' AND ended_at_ms IS NOT NULL AND ended_at_ms >= started_at_ms)),
  UNIQUE (learner_id, session_id)
) STRICT;
CREATE INDEX learning_sessions_owner_state_idx ON learning_sessions(learner_id, state, expires_at_ms);

CREATE TABLE learner_revisions (
  learner_id TEXT PRIMARY KEY REFERENCES learners(learner_id) ON DELETE CASCADE,
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0)
) STRICT;

CREATE TABLE objective_progress (
  learner_id TEXT NOT NULL REFERENCES learners(learner_id) ON DELETE CASCADE,
  objective_id TEXT NOT NULL CHECK (length(objective_id) BETWEEN 1 AND 160),
  curriculum_package_id TEXT NOT NULL CHECK (length(curriculum_package_id) BETWEEN 1 AND 160),
  curriculum_content_version TEXT NOT NULL CHECK (length(curriculum_content_version) BETWEEN 1 AND 32),
  curriculum_digest TEXT NOT NULL CHECK (length(curriculum_digest) = 64),
  state TEXT NOT NULL CHECK (state IN ('not_started','in_progress','practiced','mastered')),
  last_revision INTEGER NOT NULL CHECK (last_revision > 0),
  updated_at_ms INTEGER NOT NULL CHECK (updated_at_ms >= 0),
  PRIMARY KEY (learner_id, objective_id, curriculum_digest)
) STRICT;
CREATE INDEX objective_progress_owner_digest_idx ON objective_progress(learner_id, curriculum_digest);

CREATE TABLE question_issues (
  issue_id TEXT PRIMARY KEY CHECK (length(issue_id) BETWEEN 1 AND 160),
  learner_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  question_id TEXT NOT NULL CHECK (length(question_id) BETWEEN 1 AND 160),
  objective_id TEXT NOT NULL CHECK (length(objective_id) BETWEEN 1 AND 160),
  answer_kind TEXT NOT NULL CHECK (answer_kind IN ('choice','text','arrangement')),
  curriculum_digest TEXT NOT NULL CHECK (length(curriculum_digest) = 64),
  assessment_rule_version TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('issued','answered','expired')),
  issued_at_ms INTEGER NOT NULL CHECK (issued_at_ms >= 0),
  expires_at_ms INTEGER NOT NULL CHECK (expires_at_ms > issued_at_ms),
  UNIQUE (learner_id, session_id, issue_id),
  FOREIGN KEY (learner_id, session_id) REFERENCES learning_sessions(learner_id, session_id) ON DELETE CASCADE
) STRICT;
CREATE UNIQUE INDEX question_issues_outstanding_idx ON question_issues(learner_id, session_id, question_id) WHERE state = 'issued';
CREATE INDEX question_issues_owner_state_idx ON question_issues(learner_id, session_id, state);

CREATE TABLE assessment_attempts (
  attempt_id TEXT PRIMARY KEY CHECK (length(attempt_id) BETWEEN 1 AND 160),
  learner_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  issue_id TEXT NOT NULL,
  answer_kind TEXT NOT NULL CHECK (answer_kind IN ('choice','text','arrangement')),
  correct INTEGER NOT NULL CHECK (correct IN (0,1)),
  feedback_code TEXT NOT NULL,
  assessment_rule_version TEXT NOT NULL,
  submitted_at_ms INTEGER NOT NULL CHECK (submitted_at_ms >= 0),
  progress_revision INTEGER NOT NULL CHECK (progress_revision >= 0),
  UNIQUE (learner_id, issue_id),
  FOREIGN KEY (learner_id, session_id, issue_id)
    REFERENCES question_issues(learner_id, session_id, issue_id) ON DELETE CASCADE
) STRICT;
CREATE INDEX assessment_attempts_owner_time_idx ON assessment_attempts(learner_id, submitted_at_ms);

CREATE TABLE activity_runs (
  run_id TEXT PRIMARY KEY CHECK (length(run_id) BETWEEN 1 AND 160),
  learner_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  activity_id TEXT NOT NULL CHECK (length(activity_id) BETWEEN 1 AND 160),
  game_id TEXT NOT NULL CHECK (length(game_id) BETWEEN 1 AND 160),
  curriculum_digest TEXT NOT NULL CHECK (length(curriculum_digest) = 64),
  activity_rule_version TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('active','incomplete','completed')),
  started_at_ms INTEGER NOT NULL CHECK (started_at_ms >= 0),
  updated_at_ms INTEGER NOT NULL CHECK (updated_at_ms >= started_at_ms),
  UNIQUE (learner_id, run_id),
  FOREIGN KEY (learner_id, session_id) REFERENCES learning_sessions(learner_id, session_id) ON DELETE CASCADE
) STRICT;
CREATE INDEX activity_runs_owner_state_idx ON activity_runs(learner_id, session_id, state);

CREATE TABLE activity_completions (
  learner_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  completed_at_ms INTEGER NOT NULL CHECK (completed_at_ms >= 0),
  activity_rule_version TEXT NOT NULL,
  score_earned INTEGER,
  score_possible INTEGER,
  progress_revision INTEGER NOT NULL CHECK (progress_revision >= 0),
  PRIMARY KEY (learner_id, run_id),
  CHECK ((score_earned IS NULL AND score_possible IS NULL) OR
         (score_earned IS NOT NULL AND score_possible IS NOT NULL
          AND score_earned >= 0 AND score_possible >= 0 AND score_earned <= score_possible)),
  FOREIGN KEY (learner_id, run_id) REFERENCES activity_runs(learner_id, run_id) ON DELETE CASCADE
) STRICT;

CREATE TABLE idempotency_ledger (
  learner_id TEXT NOT NULL REFERENCES learners(learner_id) ON DELETE CASCADE,
  operation TEXT NOT NULL CHECK (operation IN ('teaching_message','assessment_answer','activity_complete')),
  resource_id TEXT NOT NULL CHECK (length(resource_id) BETWEEN 1 AND 160),
  client_request_id TEXT NOT NULL CHECK (length(client_request_id) BETWEEN 1 AND 160),
  payload_mac TEXT NOT NULL CHECK (length(payload_mac) = 64),
  state TEXT NOT NULL CHECK (state IN ('pending','completed','failed')),
  lease_token TEXT,
  lease_until_ms INTEGER,
  response_status INTEGER,
  response_json TEXT CHECK (response_json IS NULL OR length(response_json) <= 32768),
  created_at_ms INTEGER NOT NULL CHECK (created_at_ms >= 0),
  updated_at_ms INTEGER NOT NULL CHECK (updated_at_ms >= created_at_ms),
  expires_at_ms INTEGER NOT NULL CHECK (expires_at_ms > created_at_ms),
  PRIMARY KEY (learner_id, operation, resource_id, client_request_id)
) STRICT;
CREATE INDEX idempotency_pending_idx ON idempotency_ledger(state, lease_until_ms);
CREATE INDEX idempotency_expiry_idx ON idempotency_ledger(expires_at_ms);
`;
