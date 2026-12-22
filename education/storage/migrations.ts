import { MISCONCEPTION_SCHEMA_V6 } from './misconceptionSchema';
import { INSTRUCTION_SCHEMA_V5 } from './instructionSchema';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA_V1_SQL } from './schema';
import type { StudentDatabase } from './sqlite';

export interface Migration { readonly version: number; readonly sql: string }
export const STORAGE_MIGRATIONS: readonly Migration[] = [
  { version: 1, sql: SCHEMA_V1_SQL },
  { version: 2, sql: `CREATE TABLE assessment_attempt_order (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    attempt_id TEXT NOT NULL UNIQUE REFERENCES assessment_attempts(attempt_id) ON DELETE CASCADE
  ) STRICT;` },
  { version: 3, sql: `CREATE TABLE activity_run_definitions (
    learner_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    fingerprint TEXT NOT NULL CHECK (substr(fingerprint, 1, 3) = 'v1:'
      AND length(fingerprint) = 67 AND substr(fingerprint, 4) NOT GLOB '*[^0-9a-f]*'),
    PRIMARY KEY (learner_id, run_id),
    FOREIGN KEY (learner_id, run_id) REFERENCES activity_runs(learner_id, run_id)
      ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
  ) STRICT;
CREATE TABLE historical_activity_runs (
    learner_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    PRIMARY KEY (learner_id, run_id),
    FOREIGN KEY (learner_id, run_id) REFERENCES activity_runs(learner_id, run_id) ON DELETE CASCADE
  ) STRICT;
INSERT INTO historical_activity_runs(learner_id, run_id)
  SELECT learner_id, run_id FROM activity_runs;
CREATE TRIGGER activity_binding_no_duplicate BEFORE INSERT ON activity_run_definitions
  WHEN EXISTS (SELECT 1 FROM activity_run_definitions
    WHERE learner_id = NEW.learner_id AND run_id = NEW.run_id)
  BEGIN SELECT RAISE(ABORT, 'immutable activity binding'); END;
CREATE TRIGGER activity_binding_no_update BEFORE UPDATE ON activity_run_definitions
  BEGIN SELECT RAISE(ABORT, 'immutable activity binding'); END;
CREATE TRIGGER activity_binding_no_direct_delete BEFORE DELETE ON activity_run_definitions
  WHEN EXISTS (SELECT 1 FROM activity_runs
    WHERE learner_id = OLD.learner_id AND run_id = OLD.run_id)
  BEGIN SELECT RAISE(ABORT, 'immutable activity binding'); END;
CREATE TRIGGER activity_binding_no_historical BEFORE INSERT ON activity_run_definitions
  WHEN EXISTS (SELECT 1 FROM historical_activity_runs
    WHERE learner_id = NEW.learner_id AND run_id = NEW.run_id)
  BEGIN SELECT RAISE(ABORT, 'historical activity run'); END;
CREATE TRIGGER historical_run_no_duplicate BEFORE INSERT ON historical_activity_runs
  WHEN EXISTS (SELECT 1 FROM historical_activity_runs
    WHERE learner_id = NEW.learner_id AND run_id = NEW.run_id)
  BEGIN SELECT RAISE(ABORT, 'historical activity run'); END;
CREATE TRIGGER historical_run_no_bound_insert BEFORE INSERT ON historical_activity_runs
  WHEN EXISTS (SELECT 1 FROM activity_run_definitions
    WHERE learner_id = NEW.learner_id AND run_id = NEW.run_id)
  BEGIN SELECT RAISE(ABORT, 'immutable activity binding'); END;
CREATE TRIGGER historical_run_no_update BEFORE UPDATE ON historical_activity_runs
  BEGIN SELECT RAISE(ABORT, 'historical activity run'); END;
CREATE TRIGGER historical_run_no_direct_delete BEFORE DELETE ON historical_activity_runs
  WHEN EXISTS (SELECT 1 FROM activity_runs
    WHERE learner_id = OLD.learner_id AND run_id = OLD.run_id)
  BEGIN SELECT RAISE(ABORT, 'historical activity run'); END;
CREATE TRIGGER activity_bound_run_no_replace BEFORE INSERT ON activity_runs
  WHEN EXISTS (SELECT 1 FROM activity_runs WHERE run_id = NEW.run_id)
    AND EXISTS (SELECT 1 FROM activity_run_definitions WHERE run_id = NEW.run_id)
  BEGIN SELECT RAISE(ABORT, 'immutable activity binding'); END;
CREATE TRIGGER historical_run_no_replace BEFORE INSERT ON activity_runs
  WHEN EXISTS (SELECT 1 FROM historical_activity_runs WHERE run_id = NEW.run_id)
  BEGIN SELECT RAISE(ABORT, 'historical activity run'); END;
CREATE TRIGGER activity_bound_run_no_direct_delete BEFORE DELETE ON activity_runs
  WHEN EXISTS (SELECT 1 FROM activity_run_definitions
      WHERE learner_id = OLD.learner_id AND run_id = OLD.run_id)
    AND EXISTS (SELECT 1 FROM learners WHERE learner_id = OLD.learner_id)
  BEGIN SELECT RAISE(ABORT, 'immutable activity binding'); END;
CREATE TRIGGER historical_run_no_parent_delete BEFORE DELETE ON activity_runs
  WHEN EXISTS (SELECT 1 FROM historical_activity_runs
      WHERE learner_id = OLD.learner_id AND run_id = OLD.run_id)
    AND EXISTS (SELECT 1 FROM learners WHERE learner_id = OLD.learner_id)
  BEGIN SELECT RAISE(ABORT, 'historical activity run'); END;
CREATE TRIGGER historical_run_classify AFTER INSERT ON activity_runs
  WHEN NOT EXISTS (SELECT 1 FROM activity_run_definitions
    WHERE learner_id = NEW.learner_id AND run_id = NEW.run_id)
  BEGIN INSERT INTO historical_activity_runs(learner_id, run_id) VALUES (NEW.learner_id, NEW.run_id); END;
CREATE TABLE learner_protection_epochs (
    learner_id TEXT PRIMARY KEY REFERENCES learners(learner_id) ON DELETE CASCADE,
    epoch INTEGER NOT NULL DEFAULT 0 CHECK (epoch >= 0)
  ) STRICT;
CREATE TRIGGER protection_question_insert AFTER INSERT ON question_issues BEGIN
  INSERT INTO learner_protection_epochs(learner_id, epoch) VALUES (NEW.learner_id, 1)
    ON CONFLICT(learner_id) DO UPDATE SET epoch = epoch + 1;
END;
CREATE TRIGGER protection_question_update AFTER UPDATE ON question_issues BEGIN
  INSERT INTO learner_protection_epochs(learner_id, epoch) VALUES (NEW.learner_id, 1)
    ON CONFLICT(learner_id) DO UPDATE SET epoch = epoch + 1;
END;
CREATE TRIGGER protection_question_delete AFTER DELETE ON question_issues BEGIN
  UPDATE learner_protection_epochs SET epoch = epoch + 1 WHERE learner_id = OLD.learner_id;
END;
CREATE TRIGGER protection_activity_insert AFTER INSERT ON activity_runs BEGIN
  INSERT INTO learner_protection_epochs(learner_id, epoch) VALUES (NEW.learner_id, 1)
    ON CONFLICT(learner_id) DO UPDATE SET epoch = epoch + 1;
END;
CREATE TRIGGER protection_activity_update AFTER UPDATE ON activity_runs BEGIN
  INSERT INTO learner_protection_epochs(learner_id, epoch) VALUES (NEW.learner_id, 1)
    ON CONFLICT(learner_id) DO UPDATE SET epoch = epoch + 1;
END;
CREATE TRIGGER protection_activity_delete AFTER DELETE ON activity_runs BEGIN
  UPDATE learner_protection_epochs SET epoch = epoch + 1 WHERE learner_id = OLD.learner_id;
END;` },
  { version: 4, sql: `ALTER TABLE idempotency_ledger ADD COLUMN teaching_epoch INTEGER
    CHECK (teaching_epoch IS NULL OR teaching_epoch BETWEEN 0 AND 9007199254740991);
ALTER TABLE idempotency_ledger ADD COLUMN teaching_unrestricted INTEGER CHECK (
    (teaching_epoch IS NULL AND teaching_unrestricted IS NULL) OR
    (teaching_epoch IS NOT NULL AND teaching_unrestricted IS NOT NULL AND teaching_unrestricted IN (0, 1)
      AND operation = 'teaching_message' AND state = 'completed' AND response_status IS 200 AND response_json IS NOT NULL));
CREATE TRIGGER teaching_authorization_freeze BEFORE UPDATE ON idempotency_ledger
  WHEN (OLD.operation = 'teaching_message' AND OLD.state <> 'pending')
    OR (NEW.teaching_epoch IS NOT NULL AND OLD.state <> 'pending')
  BEGIN SELECT RAISE(ABORT, 'immutable teaching authorization'); END;
CREATE TRIGGER teaching_authorization_insert BEFORE INSERT ON idempotency_ledger
  WHEN NEW.teaching_epoch IS NOT NULL OR EXISTS (SELECT 1 FROM idempotency_ledger
    WHERE operation = 'teaching_message' AND state <> 'pending' AND (rowid = NEW.rowid OR
      (learner_id = NEW.learner_id AND operation = NEW.operation AND resource_id = NEW.resource_id
        AND client_request_id = NEW.client_request_id)))
  BEGIN SELECT RAISE(ABORT, 'invalid teaching authorization insertion'); END;
CREATE TRIGGER terminal_teaching_update_target BEFORE UPDATE ON idempotency_ledger
  WHEN EXISTS (SELECT 1 FROM idempotency_ledger WHERE operation = 'teaching_message' AND state <> 'pending'
    AND rowid <> OLD.rowid AND (rowid = NEW.rowid OR (learner_id = NEW.learner_id AND operation = NEW.operation
      AND resource_id = NEW.resource_id AND client_request_id = NEW.client_request_id)))
  BEGIN SELECT RAISE(ABORT, 'immutable teaching history'); END;
CREATE TRIGGER terminal_teaching_delete BEFORE DELETE ON idempotency_ledger
  WHEN OLD.operation = 'teaching_message' AND OLD.state <> 'pending'
    AND EXISTS (SELECT 1 FROM learners WHERE learner_id = OLD.learner_id)
  BEGIN SELECT RAISE(ABORT, 'immutable teaching history'); END;
CREATE TRIGGER terminal_teaching_owner_insert BEFORE INSERT ON learners
  WHEN EXISTS (SELECT 1 FROM learners l JOIN idempotency_ledger i ON i.learner_id = l.learner_id
    WHERE (l.learner_id = NEW.learner_id OR l.rowid = NEW.rowid)
      AND i.operation = 'teaching_message' AND i.state <> 'pending')
  BEGIN SELECT RAISE(ABORT, 'immutable teaching owner'); END;
CREATE TRIGGER terminal_teaching_owner_update_target BEFORE UPDATE ON learners
  WHEN EXISTS (SELECT 1 FROM learners l JOIN idempotency_ledger i ON i.learner_id = l.learner_id
    WHERE l.rowid <> OLD.rowid AND (l.learner_id = NEW.learner_id OR l.rowid = NEW.rowid)
      AND i.operation = 'teaching_message' AND i.state <> 'pending')
  BEGIN SELECT RAISE(ABORT, 'immutable teaching owner'); END;` },
  { version: 5, sql: INSTRUCTION_SCHEMA_V5 },
  { version: 6, sql: MISCONCEPTION_SCHEMA_V6 },
];

export class MigrationError extends Error {
  constructor(readonly code: 'SCHEMA_MISMATCH' | 'FUTURE_SCHEMA' | 'MIGRATION_FAILED') {
    super(code);
  }
}

function checksum(migration: Migration): string {
  return createHash('sha256').update(`${migration.version}\n${migration.sql}`).digest('hex');
}

interface SchemaObject { type: string; name: string; tbl_name: string; sql: string | null }
const APPLICATION_SCHEMA = `SELECT type, name, tbl_name, sql FROM sqlite_schema
  WHERE name NOT GLOB 'sqlite_*' ORDER BY type, name, tbl_name, sql`;

/** Exact trusted DDL comparison includes columns, constraints, STRICT, indexes and triggers. */
function verifySchema(db: StudentDatabase, version: number, migrations: readonly Migration[]): void {
  const expected = new DatabaseSync(':memory:', { allowExtension: false, enableForeignKeyConstraints: true });
  try {
    for (const migration of migrations.slice(0, version)) expected.exec(migration.sql);
    const actualRows = db.prepare(APPLICATION_SCHEMA).all() as unknown as SchemaObject[];
    const expectedRows = expected.prepare(APPLICATION_SCHEMA).all() as unknown as SchemaObject[];
    if (actualRows.length !== expectedRows.length || actualRows.some((actual, i) => {
      const wanted = expectedRows[i];
      return actual.type !== wanted.type || actual.name !== wanted.name
        || actual.tbl_name !== wanted.tbl_name || actual.sql !== wanted.sql;
    })) throw new MigrationError('SCHEMA_MISMATCH');
  } finally {
    expected.close();
  }
}

/** SQL is trusted, versioned source code; imported files and requests never become migrations. */
export function applyMigrations(db: StudentDatabase, migrations: readonly Migration[] = STORAGE_MIGRATIONS): void {
  if (migrations.some((item, i) => !Number.isSafeInteger(item.version) || item.version !== i + 1)) {
    throw new MigrationError('SCHEMA_MISMATCH');
  }
  const version = Number(db.prepare('PRAGMA user_version').get()?.user_version);
  if (!Number.isSafeInteger(version) || version < 0) throw new MigrationError('SCHEMA_MISMATCH');
  if (version > migrations.length) throw new MigrationError('FUTURE_SCHEMA');
  const hasHistory = Boolean(db.prepare("SELECT 1 AS found FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get());
  if ((version === 0 && hasHistory) || (version > 0 && !hasHistory)) throw new MigrationError('SCHEMA_MISMATCH');
  if (hasHistory) {
    const history = db.prepare('SELECT version, checksum FROM schema_migrations ORDER BY version').all();
    if (history.length !== version || history.some((row, i) => row.version !== i + 1
      || row.checksum !== checksum(migrations[i]))) throw new MigrationError('SCHEMA_MISMATCH');
  } else if (version === 0 && db.prepare("SELECT 1 AS found FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' LIMIT 1").get()) {
    throw new MigrationError('SCHEMA_MISMATCH');
  }
  verifySchema(db, version, migrations);
  for (const migration of migrations.slice(version)) {
    try {
      db.execTrusted('BEGIN IMMEDIATE');
      db.execTrusted(migration.sql);
      db.prepare('INSERT INTO schema_migrations(version, checksum, applied_at_ms) VALUES (?, ?, ?)')
        .run(migration.version, checksum(migration), Date.now());
      db.execTrusted(`PRAGMA user_version = ${migration.version}`);
      verifySchema(db, migration.version, migrations);
      db.execTrusted('COMMIT');
    } catch (error) {
      if (db.isTransaction) db.execTrusted('ROLLBACK');
      if (error instanceof MigrationError) throw error;
      throw new MigrationError('MIGRATION_FAILED');
    }
  }
}
