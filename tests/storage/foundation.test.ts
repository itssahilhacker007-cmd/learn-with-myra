import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import type { CompleteActivityResponse } from '../../shared/education/contracts.v1';
import { SYNTHETIC_LEARNERS, SYNTHETIC_STORAGE_SECRET, syntheticCurriculumIndex } from '../../fixtures/education/storage.synthetic';
import { SyntheticIdentityResolver, requireAuthorizedLearner, type AuthorizedLearnerContext } from '../../education/storage/identity';
import { createSyntheticBinding, createSyntheticLearner, deleteAuthorizedLearner, disableLearner,
  exportAuthorizedLearner, readAuthorizedLearner, revokeSyntheticBinding, updatePreferredLanguage } from '../../education/storage/learnerRepo';
import { applyMigrations, STORAGE_MIGRATIONS } from '../../education/storage/migrations';
import { reserve, finish } from '../../education/storage/idempotencyRepo';
import { isCompleteActivityResponse } from '../../education/storage/activityRepo';
import { LearningService } from '../../education/storage/learningService';
import { applySyntheticProgressEvent, authorizeSyntheticProgressEvent, getOwnedProgress } from '../../education/storage/progressRepo';
import { createLearningSession, expireOverdueSessions, getOwnedSession, transitionSession } from '../../education/storage/sessionRepo';
import { openStudentDatabase, StudentDatabase } from '../../education/storage/sqlite';
import { writeTransaction } from '../../education/storage/transaction';
import { SYNTHETIC_LEDGER, syntheticActivityCatalog } from '../../fixtures/education/learning-services.synthetic';

async function withDatabase(work: (db: StudentDatabase, dir: string) => void | Promise<void>): Promise<void> {
  const root = await mkdtemp(path.join(tmpdir(), 'myra-storage-test-'));
  const dir = path.join(root, 'Learn with MYRA Student');
  await mkdir(dir);
  let db: StudentDatabase | undefined;
  try {
    db = openStudentDatabase({ studentDataDir: dir });
    await work(db, dir);
  } finally {
    db?.close();
    // A test may remove only the exact temp directory it created under the OS temp root.
    if (path.resolve(path.dirname(root)) !== path.resolve(tmpdir()) || !path.basename(root).startsWith('myra-storage-test-')) {
      throw new Error('Unsafe synthetic fixture cleanup target.');
    }
    await rm(root, { recursive: true, force: true });
  }
}

function people(db: StudentDatabase) {
  return SYNTHETIC_LEARNERS.map((fixture) => {
    const binding = { bindingKey: fixture.bindingKey, secret: SYNTHETIC_STORAGE_SECRET };
    const created = createSyntheticLearner(db, fixture.preferredLanguage, binding, 1_000);
    const context = new SyntheticIdentityResolver(db, binding).resolve();
    return { fixture, created, context };
  });
}

function rebuildTable(db: StudentDatabase, name: string, change: (sql: string) => string): void {
  const original = db.prepare("SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = ?").get(name)?.sql;
  assert.equal(typeof original, 'string');
  const indexes = db.prepare("SELECT sql FROM sqlite_schema WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL")
    .all(name).map((row) => row.sql as string);
  const altered = change(original as string);
  assert.notEqual(altered, original);
  db.execTrusted(`DROP TABLE ${name}`);
  db.execTrusted(altered);
  for (const sql of indexes) db.execTrusted(sql);
}

test('fresh schema, migration metadata, SQLite settings and closure', async () => withDatabase((db) => {
  assert.equal(db.prepare('PRAGMA user_version').get()?.user_version, 6);
  assert.equal(db.prepare('SELECT count(*) AS n FROM schema_migrations').get()?.n, 6);
  assert.equal(db.prepare('PRAGMA foreign_keys').get()?.foreign_keys, 1);
  assert.equal(db.prepare('PRAGMA journal_mode').get()?.journal_mode, 'wal');
  assert.equal(db.prepare('PRAGMA synchronous').get()?.synchronous, 2);
  for (const name of ['learners', 'access_bindings', 'learning_sessions', 'learner_revisions', 'objective_progress',
    'question_issues', 'assessment_attempts', 'assessment_attempt_order',
    'activity_runs', 'activity_run_definitions', 'historical_activity_runs', 'learner_protection_epochs',
    'activity_completions', 'idempotency_ledger']) {
    assert.equal(db.prepare("SELECT 1 AS present FROM sqlite_master WHERE type='table' AND name=?").get(name)?.present, 1);
  }
  db.close();
  assert.throws(() => db.prepare('SELECT 1'), /DATABASE_CLOSED/);
}));

test('v1 learner data survives the v2 attempt-order migration', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'myra-storage-test-'));
  const dir = path.join(root, 'Learn with MYRA Student');
  const learningDir = path.join(dir, 'learning');
  await mkdir(learningDir, { recursive: true });
  const filename = path.join(learningDir, 'student-learning.sqlite');
  try {
    const v1 = new StudentDatabase(new DatabaseSync(filename, { enableForeignKeyConstraints: true }), filename);
    try {
      applyMigrations(v1, [STORAGE_MIGRATIONS[0]]);
      people(v1);
      assert.equal(v1.prepare('PRAGMA user_version').get()?.user_version, 1);
    } finally { v1.close(); }
    const migrated = openStudentDatabase({ studentDataDir: dir });
    try {
      assert.equal(migrated.prepare('PRAGMA user_version').get()?.user_version, 6);
      assert.equal(migrated.prepare('SELECT count(*) AS n FROM learners').get()?.n, SYNTHETIC_LEARNERS.length);
      assert.equal(migrated.prepare('SELECT count(*) AS n FROM assessment_attempt_order').get()?.n, 0);
    } finally { migrated.close(); }
  } finally {
    if (path.resolve(path.dirname(root)) !== path.resolve(tmpdir())
      || !path.basename(root).startsWith('myra-storage-test-')) throw new Error('Unsafe fixture cleanup target.');
    await rm(root, { recursive: true, force: true });
  }
});

test('v2 historical activity data survives v3 without invented definition bindings', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'myra-storage-test-'));
  const dir = path.join(root, 'Learn with MYRA Student');
  const learningDir = path.join(dir, 'learning');
  await mkdir(learningDir, { recursive: true });
  const filename = path.join(learningDir, 'student-learning.sqlite');
  const old = new StudentDatabase(new DatabaseSync(filename, { enableForeignKeyConstraints: true }), filename);
  let learnerId = ''; let sessionId = '';
  const index = syntheticCurriculumIndex();
  const completedRunId = `run:${randomUUID()}`;
  const retryId = randomUUID();
  const historicalResponse: CompleteActivityResponse = {
    activityRunId: completedRunId as CompleteActivityResponse['activityRunId'], state: 'completed',
    feedback: 'Fictional historical completion.', remainingQuestionIds: [], progressRevision: 0 };
  try {
    applyMigrations(old, STORAGE_MIGRATIONS.slice(0, 2));
    const [owner] = people(old); learnerId = owner.created.learnerId;
    sessionId = createLearningSession(old, owner.context, index, owner.fixture.session, 1_000, 2_000).sessionId;
    old.prepare(`INSERT INTO activity_runs(run_id, learner_id, session_id, activity_id, game_id,
      curriculum_digest, activity_rule_version, state, started_at_ms, updated_at_ms)
      VALUES ('run:legacy', ?, ?, 'demo:activity:legacy', 'demo:game:legacy', ?, 'synthetic-1', 'active', 1000, 1000)`)
      .run(learnerId, sessionId, index.digest);
    old.prepare(`INSERT INTO activity_runs(run_id, learner_id, session_id, activity_id, game_id,
      curriculum_digest, activity_rule_version, state, started_at_ms, updated_at_ms)
      VALUES (?, ?, ?, 'demo:activity:legacy', 'demo:game:legacy', ?, 'synthetic-1', 'completed', 1000, 1500)`)
      .run(completedRunId, learnerId, sessionId, index.digest);
    old.prepare(`INSERT INTO activity_completions(learner_id, run_id, completed_at_ms,
      activity_rule_version, score_earned, score_possible, progress_revision)
      VALUES (?, ?, 1500, 'synthetic-1', NULL, NULL, 0)`).run(learnerId, completedRunId);
    const key = { operation: 'activity_complete' as const, resourceId: completedRunId, clientRequestId: retryId };
    const payload = { completion: 'complete', responses: [] };
    const reservation = reserve(old, owner.context, SYNTHETIC_LEDGER, key, payload,
      1_500, isCompleteActivityResponse);
    assert.equal(reservation.kind, 'reserved');
    if (reservation.kind === 'reserved') finish(old, owner.context, SYNTHETIC_LEDGER, key,
      reservation.leaseToken, 1_501, 200, historicalResponse, isCompleteActivityResponse);
  } finally { old.close(); }
  try {
    const migrated = openStudentDatabase({ studentDataDir: dir });
    try {
      assert.equal(migrated.prepare('PRAGMA user_version').get()?.user_version, 6);
      assert.equal(migrated.prepare('SELECT state FROM activity_runs WHERE run_id = ?').get('run:legacy')?.state,
        'active');
      assert.equal(migrated.prepare('SELECT state FROM activity_runs WHERE run_id = ?')
        .get(completedRunId)?.state, 'completed');
      assert.equal(migrated.prepare('SELECT fingerprint FROM activity_run_definitions WHERE run_id = ?')
        .get('run:legacy'), undefined);
      assert.equal(migrated.prepare('SELECT count(*) AS n FROM historical_activity_runs WHERE learner_id = ?')
        .get(learnerId)?.n, 2);
      for (const runId of ['run:legacy', completedRunId]) assert.throws(() => migrated.prepare(
        'INSERT INTO activity_run_definitions(learner_id, run_id, fingerprint) VALUES (?, ?, ?)')
        .run(learnerId, runId, `v1:${'a'.repeat(64)}`), /historical activity run/);
      const context = new SyntheticIdentityResolver(migrated,
        { bindingKey: SYNTHETIC_LEARNERS[0].bindingKey, secret: SYNTHETIC_STORAGE_SECRET }).resolve();
      const replay = new LearningService(migrated, SYNTHETIC_LEDGER, () => 1_600)
        .recordEvaluatedActivity(context, syntheticActivityCatalog(index), completedRunId,
          { clientRequestId: retryId, completion: 'complete', responses: [] },
          () => { throw new Error('Historical replay must not regrade.'); });
      assert.deepEqual(replay, historicalResponse);
      assert.equal(migrated.prepare('PRAGMA foreign_key_check').get(), undefined);
      for (const version of [1, 2]) assert.equal(migrated.prepare(
        'SELECT checksum FROM schema_migrations WHERE version = ?').get(version)?.checksum,
      createHash('sha256').update(`${version}\n${STORAGE_MIGRATIONS[version - 1].sql}`).digest('hex'));
    } finally { migrated.close(); }
  } finally {
    if (path.resolve(path.dirname(root)) !== path.resolve(tmpdir())
      || !path.basename(root).startsWith('myra-storage-test-')) throw new Error('Unsafe fixture cleanup target.');
    await rm(root, { recursive: true, force: true });
  }
});

test('the earlier draft-v3 checksum fails closed without replacing its database', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'myra-storage-test-'));
  const dir = path.join(root, 'Learn with MYRA Student');
  const learningDir = path.join(dir, 'learning');
  await mkdir(learningDir, { recursive: true });
  const filename = path.join(learningDir, 'student-learning.sqlite');
  const current = STORAGE_MIGRATIONS[2].sql;
  const start = current.indexOf('CREATE TRIGGER activity_binding_no_duplicate');
  const end = current.indexOf('CREATE TABLE learner_protection_epochs');
  assert.ok(start > 0 && end > start);
  const draft = current.slice(0, start) + current.slice(end);
  const old = new StudentDatabase(new DatabaseSync(filename, { enableForeignKeyConstraints: true }), filename);
  try {
    applyMigrations(old, [...STORAGE_MIGRATIONS.slice(0, 2), { version: 3, sql: draft }]);
    people(old);
    assert.equal(old.prepare('PRAGMA user_version').get()?.user_version, 3);
  } finally { old.close(); }
  try {
    assert.throws(() => openStudentDatabase({ studentDataDir: dir }), /SCHEMA_MISMATCH/);
    const raw = new DatabaseSync(filename);
    try {
      assert.equal(raw.prepare('SELECT count(*) AS n FROM learners').get()?.n, SYNTHETIC_LEARNERS.length);
      assert.equal(raw.prepare('PRAGMA user_version').get()?.user_version, 3);
      assert.equal(raw.prepare('SELECT checksum FROM schema_migrations WHERE version = 3').get()?.checksum,
        createHash('sha256').update(`3\n${draft}`).digest('hex'));
    } finally { raw.close(); }
  } finally {
    if (path.resolve(path.dirname(root)) !== path.resolve(tmpdir())
      || !path.basename(root).startsWith('myra-storage-test-')) throw new Error('Unsafe fixture cleanup target.');
    await rm(root, { recursive: true, force: true });
  }
});

test('schema ownership foreign keys reject invalid question, attempt, activity and ledger records', async () => withDatabase((db) => {
  const [one, two] = people(db);
  const index = syntheticCurriculumIndex();
  const session = createLearningSession(db, one.context, index, one.fixture.session, 1_000, 2_000);
  assert.throws(() => db.prepare(`INSERT INTO question_issues VALUES
    (?, ?, ?, ?, ?, ?, ?, ?, 'issued', ?, ?, NULL)`).run('issue:fake', two.created.learnerId, session.sessionId,
    'demo:question:fake', one.fixture.objectiveId, 'choice', index.digest, 'synthetic-1', 1_000, 2_000));
  assert.throws(() => db.prepare(`INSERT INTO activity_runs VALUES
    (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`).run('run:fake', two.created.learnerId, session.sessionId,
    'demo:activity:fake', 'demo:game:fake', index.digest, 'synthetic-1', 1_000, 1_000));
  assert.throws(() => db.prepare(`INSERT INTO assessment_attempts VALUES
    (?, ?, ?, ?, 'choice', 1, 'synthetic', 'synthetic-1', ?, ?)`).run('attempt:fake', one.created.learnerId,
    session.sessionId, 'issue:missing', 1_000, 0));
  assert.throws(() => db.prepare(`INSERT INTO activity_completions VALUES
    (?, ?, ?, 'synthetic-1', NULL, NULL, ?)`).run(one.created.learnerId, 'run:missing', 1_000, 0));
  assert.throws(() => db.prepare(`INSERT INTO idempotency_ledger VALUES
    (?, 'teaching_message', ?, ?, ?, 'pending', NULL, NULL, NULL, NULL, ?, ?, ?)`).run(
    'learner:missing', session.sessionId, 'request:fake', 'a'.repeat(64), 1_000, 1_000, 2_000));
  assert.equal(db.prepare('PRAGMA foreign_key_check').get(), undefined);
}));

test('nullable CHECK constraints reject missing terminal timestamps and half-present activity scores', async () => withDatabase((db) => {
  const [one] = people(db); const index = syntheticCurriculumIndex();
  const session = createLearningSession(db, one.context, index, one.fixture.session, 1_000, 2_000);
  assert.throws(() => db.prepare("UPDATE access_bindings SET state = 'revoked', revoked_at_ms = NULL WHERE binding_id = ?")
    .run(one.created.bindingId));
  assert.throws(() => db.prepare("UPDATE learning_sessions SET state = 'completed', ended_at_ms = NULL WHERE session_id = ?")
    .run(session.sessionId));
  db.prepare(`INSERT INTO activity_runs VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`)
    .run('run:synthetic-null-check', one.created.learnerId, session.sessionId,
      'demo:activity:synthetic', 'demo:game:synthetic', index.digest, 'synthetic-1', 1_000, 1_000);
  assert.throws(() => db.prepare('INSERT INTO activity_completions VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(one.created.learnerId, 'run:synthetic-null-check', 1_500, 'synthetic-1', null, 5, 0));
  db.prepare('INSERT INTO activity_completions VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(one.created.learnerId, 'run:synthetic-null-check', 1_500, 'synthetic-1', null, null, 0);
  assert.equal(db.prepare('PRAGMA foreign_key_check').get(), undefined);
}));

test('migration checksum, history and future version fail closed; failed migration rolls back', async () => withDatabase((db, dir) => {
  applyMigrations(db);
  assert.throws(() => applyMigrations(db, [...STORAGE_MIGRATIONS,
    { version: STORAGE_MIGRATIONS.length + 1, sql: 'CREATE TABLE should_rollback (id INTEGER) STRICT; INVALID SQL;' }]), /MIGRATION_FAILED/);
  assert.equal(db.prepare('PRAGMA user_version').get()?.user_version, 6);
  assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name='should_rollback'").get(), undefined);
  db.prepare('UPDATE schema_migrations SET checksum = ? WHERE version = 1').run('0'.repeat(64));
  db.close();
  assert.throws(() => openStudentDatabase({ studentDataDir: dir }), /SCHEMA_MISMATCH/);
  const raw = new DatabaseSync(path.join(dir, 'learning', 'student-learning.sqlite'));
  raw.prepare('UPDATE schema_migrations SET checksum = ? WHERE version = 1').run(
    createHash('sha256').update(`1\n${STORAGE_MIGRATIONS[0].sql}`).digest('hex'));
  raw.close();
  const reopened = openStudentDatabase({ studentDataDir: dir });
  reopened.execTrusted('PRAGMA user_version = 99');
  reopened.close();
  assert.throws(() => openStudentDatabase({ studentDataDir: dir }), /FUTURE_SCHEMA/);
}));

test('missing migration history on an existing schema is rejected without reset', async () => withDatabase((db, dir) => {
  db.execTrusted('DROP TABLE schema_migrations');
  db.close();
  assert.throws(() => openStudentDatabase({ studentDataDir: dir }), /SCHEMA_MISMATCH/);
  const raw = new DatabaseSync(path.join(dir, 'learning', 'student-learning.sqlite'));
  try { assert.equal(raw.prepare("SELECT 1 AS present FROM sqlite_master WHERE name='learners'").get()?.present, 1); }
  finally { raw.close(); }
}));

test('missing table is a safe schema mismatch; records survive and failed open releases the file', async () => withDatabase(async (db, dir) => {
  const [one] = people(db);
  db.execTrusted('DROP TABLE objective_progress');
  db.close();
  assert.throws(() => openStudentDatabase({ studentDataDir: dir }), /SCHEMA_MISMATCH/);
  const filename = path.join(dir, 'learning', 'student-learning.sqlite');
  const moved = `${filename}.review-check`;
  await rename(filename, moved);
  await rename(moved, filename);
  const raw = new DatabaseSync(filename);
  try {
    assert.equal(raw.prepare('SELECT count(*) AS n FROM learners WHERE learner_id = ?')
      .get(one.created.learnerId)?.n, 1);
  } finally { raw.close(); }
}));

test('missing required index and unexpected trigger are safe schema mismatches', async () => {
  for (const change of [
    (db: StudentDatabase) => db.execTrusted('DROP INDEX objective_progress_owner_digest_idx'),
    (db: StudentDatabase) => db.execTrusted('DROP TRIGGER activity_binding_no_update'),
    (db: StudentDatabase) => db.execTrusted('DROP TRIGGER activity_binding_no_historical'),
    (db: StudentDatabase) => db.execTrusted('DROP TRIGGER historical_run_no_bound_insert'),
    (db: StudentDatabase) => db.execTrusted('DROP TRIGGER historical_run_classify'),
    (db: StudentDatabase) => {
      db.execTrusted('DROP TRIGGER activity_binding_no_direct_delete');
      db.execTrusted(`CREATE TRIGGER activity_binding_no_direct_delete BEFORE DELETE ON activity_run_definitions
        BEGIN SELECT 1; END`);
    },
    (db: StudentDatabase) => {
      db.execTrusted('DROP INDEX question_issues_outstanding_idx');
      db.execTrusted(`CREATE UNIQUE INDEX question_issues_outstanding_idx
        ON question_issues(learner_id, session_id, question_id) WHERE state = 'answered'`);
    },
    (db: StudentDatabase) => db.execTrusted(`CREATE TRIGGER unauthorized_schema_object
      AFTER INSERT ON learners BEGIN SELECT 1; END`),
  ]) {
    await withDatabase((db, dir) => {
      change(db);
      assert.throws(() => applyMigrations(db, [...STORAGE_MIGRATIONS,
        { version: STORAGE_MIGRATIONS.length + 1, sql: 'CREATE TABLE future_test (id INTEGER) STRICT;' }]), /SCHEMA_MISMATCH/);
      assert.equal(db.prepare('PRAGMA user_version').get()?.user_version, 6);
      assert.equal(db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'future_test'").get(), undefined);
      db.close();
      assert.throws(() => openStudentDatabase({ studentDataDir: dir }), /SCHEMA_MISMATCH/);
    });
  }
});

test('altered column, foreign key, uniqueness, CHECK and STRICT declarations fail schema verification', async () => {
  const variants: ReadonlyArray<{ table: string; before: string; after: string }> = [
    { table: 'objective_progress', before: 'curriculum_content_version TEXT NOT NULL',
      after: 'curriculum_content_version INTEGER NOT NULL' },
    { table: 'objective_progress', before: 'learner_id TEXT NOT NULL REFERENCES learners(learner_id) ON DELETE CASCADE',
      after: 'learner_id TEXT NOT NULL' },
    { table: 'access_bindings', before: 'UNIQUE (issuer, principal_digest)',
      after: 'CHECK (length(principal_digest) = 64)' },
    { table: 'objective_progress', before: "CHECK (state IN ('not_started','in_progress','practiced','mastered'))",
      after: 'CHECK (length(state) > 0)' },
    { table: 'objective_progress', before: ') STRICT', after: ')' },
  ];
  for (const variant of variants) {
    await withDatabase((db, dir) => {
      rebuildTable(db, variant.table, (sql) => sql.replace(variant.before, variant.after));
      db.close();
      assert.throws(() => openStudentDatabase({ studentDataDir: dir }), /SCHEMA_MISMATCH/);
    });
  }
});

test('invalid or missing student data directory is rejected', async () => {
  assert.throws(() => openStudentDatabase({ studentDataDir: '' }), /INVALID_DATA_DIR/);
  assert.throws(() => openStudentDatabase({ studentDataDir: 'relative' }), /INVALID_DATA_DIR/);
  assert.throws(() => openStudentDatabase({ studentDataDir: path.join(tmpdir(), 'MYRAA') }), /INVALID_DATA_DIR/);
  assert.throws(() => openStudentDatabase({ studentDataDir: `${tmpdir()}${path.sep}..${path.sep}Learn with MYRA Student` }),
    /INVALID_DATA_DIR/);
});

test('two synthetic bindings are distinct; forged, unknown, revoked and disabled identities fail', async () => withDatabase((db) => {
  const [one, two] = people(db);
  assert.notEqual(one.created.learnerId, two.created.learnerId);
  assert.equal(readAuthorizedLearner(db, one.context).preferredLanguage, 'en');
  assert.equal(readAuthorizedLearner(db, two.context).preferredLanguage, 'mr');
  const storedDigest = db.prepare('SELECT principal_digest FROM access_bindings WHERE binding_id = ?')
    .get(one.created.bindingId)?.principal_digest;
  assert.equal(typeof storedDigest, 'string');
  assert.notEqual(storedDigest, one.fixture.bindingKey);
  assert.throws(() => requireAuthorizedLearner(db, { learnerId: one.created.learnerId,
    bindingId: one.created.bindingId } as AuthorizedLearnerContext), /UNAUTHORIZED/);
  assert.throws(() => new SyntheticIdentityResolver(db, { bindingKey: 'unknown', secret: SYNTHETIC_STORAGE_SECRET }).resolve(), /UNAUTHORIZED/);
  updatePreferredLanguage(db, one.context, 'mixed', 1_100);
  assert.equal(readAuthorizedLearner(db, one.context).preferredLanguage, 'mixed');
  const alternate = { bindingKey: 'fictional-extra-binding', secret: SYNTHETIC_STORAGE_SECRET };
  const bindingId = createSyntheticBinding(db, one.context, alternate, 1_200);
  const alternateResolver = new SyntheticIdentityResolver(db, alternate);
  const alternateContext = alternateResolver.resolve();
  assert.equal(alternateContext.learnerId, one.created.learnerId);
  revokeSyntheticBinding(db, one.context, bindingId, 1_300);
  assert.throws(() => alternateResolver.resolve(), /UNAUTHORIZED/);
  assert.throws(() => readAuthorizedLearner(db, alternateContext), /UNAUTHORIZED/);
  disableLearner(db, one.context, 1_400);
  assert.throws(() => readAuthorizedLearner(db, one.context), /UNAUTHORIZED/);
  assert.throws(() => new SyntheticIdentityResolver(db, { bindingKey: one.fixture.bindingKey,
    secret: SYNTHETIC_STORAGE_SECRET }).resolve(), /UNAUTHORIZED/);
}));

test('owned sessions persist, reject cross-owner reads and invalid transitions', async () => withDatabase((db, dir) => {
  const [one, two] = people(db); const index = syntheticCurriculumIndex();
  const session = createLearningSession(db, one.context, index, one.fixture.session, 1_000, 2_000);
  assert.match(session.sessionId, /^session:[0-9a-f-]{36}$/);
  assert.equal(session.curriculumDigest, index.digest);
  assert.equal(session.curriculumContentVersion, index.contentVersion);
  assert.throws(() => getOwnedSession(db, two.context, session.sessionId), /NOT_FOUND/);
  assert.throws(() => createLearningSession(db, one.context, index,
    { ...one.fixture.session, topicId: two.fixture.session.topicId }, 1_000, 2_000), /authorized chain/);
  assert.throws(() => createLearningSession(db, one.context, index,
    { ...one.fixture.session, lessonId: 'demo:lesson:unapproved' }, 1_000, 2_000), /INVALID_SESSION/);
  const approvedLesson = createLearningSession(db, one.context, index,
    { ...one.fixture.session, lessonId: 'demo:lesson:approved' }, 1_000, 2_000,
    (lessonId, topicId) => lessonId === 'demo:lesson:approved' && topicId === one.fixture.session.topicId);
  assert.equal(approvedLesson.lessonId, 'demo:lesson:approved');
  assert.throws(() => transitionSession(db, one.context, approvedLesson.sessionId, 'expired', 1_500), /SESSION_NOT_ACTIVE/);
  db.close();
  const reopened = openStudentDatabase({ studentDataDir: dir });
  try {
    const authorized = new SyntheticIdentityResolver(reopened,
      { bindingKey: one.fixture.bindingKey, secret: SYNTHETIC_STORAGE_SECRET }).resolve();
    assert.equal(getOwnedSession(reopened, authorized, session.sessionId).state, 'active');
    assert.equal(transitionSession(reopened, authorized, session.sessionId, 'completed', 1_500).state, 'completed');
    assert.throws(() => transitionSession(reopened, authorized, session.sessionId, 'cancelled', 1_600), /SESSION_NOT_ACTIVE/);
    assert.throws(() => transitionSession(reopened, authorized, session.sessionId, 'expired', 3_000), /SESSION_NOT_ACTIVE/);
  } finally { reopened.close(); }
}));

test('overdue sessions recover as expired after reopening', async () => withDatabase((db, dir) => {
  const [one] = people(db); const index = syntheticCurriculumIndex();
  const session = createLearningSession(db, one.context, index, one.fixture.session, 1_000, 1_000);
  db.close();
  const reopened = openStudentDatabase({ studentDataDir: dir });
  try {
    assert.equal(expireOverdueSessions(reopened, 2_000), 1);
    const authorized = new SyntheticIdentityResolver(reopened,
      { bindingKey: one.fixture.bindingKey, secret: SYNTHETIC_STORAGE_SECRET }).resolve();
    assert.equal(getOwnedSession(reopened, authorized, session.sessionId).state, 'expired');
    assert.throws(() => transitionSession(reopened, authorized, session.sessionId, 'completed', 2_100), /SESSION_NOT_ACTIVE/);
  } finally { reopened.close(); }
}));

test('objective progress is owned, version-bound, persistent and monotonically revised', async () => withDatabase((db, dir) => {
  const [one, two] = people(db); const index = syntheticCurriculumIndex();
  const first = createLearningSession(db, one.context, index, one.fixture.session, 1_000, 5_000);
  const second = createLearningSession(db, two.context, index, two.fixture.session, 1_000, 5_000);
  const event = authorizeSyntheticProgressEvent(db, one.context, { sessionId: first.sessionId,
    subjectId: one.fixture.session.subjectId, objectiveId: one.fixture.session.objectiveId!,
    nextState: 'in_progress', expectedRevision: 0, occurredAtMs: 1_500 });
  assert.equal(applySyntheticProgressEvent(db, one.context, index, event), 1);
  assert.throws(() => applySyntheticProgressEvent(db, one.context, index, event), /STALE_REVISION/);
  const later = authorizeSyntheticProgressEvent(db, one.context, { ...event,
    nextState: 'practiced', expectedRevision: 1, occurredAtMs: 1_600 });
  assert.equal(applySyntheticProgressEvent(db, one.context, index, later), 2);
  assert.throws(() => applySyntheticProgressEvent(db, two.context, index,
    event), /INVALID_EVENT/);
  const secondEvent = authorizeSyntheticProgressEvent(db, two.context, {
    sessionId: second.sessionId, subjectId: two.fixture.session.subjectId,
    objectiveId: two.fixture.session.objectiveId!, nextState: 'in_progress', expectedRevision: 0, occurredAtMs: 1_500 });
  assert.equal(applySyntheticProgressEvent(db, two.context, index, secondEvent), 1);
  assert.throws(() => applySyntheticProgressEvent(db, one.context, index,
    { ...event, expectedRevision: 1 } as typeof event), /INVALID_EVENT/);
  assert.equal(getOwnedProgress(db, one.context, index.digest).objectives.length, 1);
  assert.equal(getOwnedProgress(db, two.context, index.digest).objectives.length, 1);
  db.close();
  const reopened = openStudentDatabase({ studentDataDir: dir });
  try {
    const authorized = new SyntheticIdentityResolver(reopened,
      { bindingKey: one.fixture.bindingKey, secret: SYNTHETIC_STORAGE_SECRET }).resolve();
    const saved = getOwnedProgress(reopened, authorized, index.digest);
    assert.equal(saved.revision, 2);
    assert.equal(saved.objectives[0].state, 'practiced');
    assert.equal(saved.objectives[0].curriculum_content_version, index.contentVersion);
  } finally { reopened.close(); }
}));

test('selected session objective rejects a different same-topic objective without writing', async () => withDatabase((db) => {
  const [one, two] = people(db); const index = syntheticCurriculumIndex();
  const selected = createLearningSession(db, one.context, index, one.fixture.session, 1_000, 2_000);
  const wrong = authorizeSyntheticProgressEvent(db, one.context, {
    sessionId: selected.sessionId, subjectId: one.fixture.session.subjectId,
    objectiveId: 'demo:objective:describe-turning', nextState: 'in_progress',
    expectedRevision: 0, occurredAtMs: 1_500 });
  assert.throws(() => applySyntheticProgressEvent(db, one.context, index, wrong), /INVALID_EVENT/);
  assert.equal(getOwnedProgress(db, one.context, index.digest).revision, 0);
  assert.equal(getOwnedProgress(db, one.context, index.digest).objectives.length, 0);
  const matching = authorizeSyntheticProgressEvent(db, one.context, {
    ...wrong, objectiveId: one.fixture.session.objectiveId! });
  assert.equal(applySyntheticProgressEvent(db, one.context, index, matching), 1);
  const topicWide = createLearningSession(db, one.context, index,
    { subjectId: one.fixture.session.subjectId, chapterId: one.fixture.session.chapterId,
      topicId: one.fixture.session.topicId, requestedLanguage: 'en' }, 1_000, 2_000);
  const otherInTopic = authorizeSyntheticProgressEvent(db, one.context, {
    ...wrong, sessionId: topicWide.sessionId, expectedRevision: 1 });
  assert.equal(applySyntheticProgressEvent(db, one.context, index, otherInTopic), 2);
  assert.equal(getOwnedProgress(db, one.context, index.digest).objectives.length, 2);
  const crossTopic = authorizeSyntheticProgressEvent(db, one.context, {
    ...wrong, sessionId: topicWide.sessionId, objectiveId: two.fixture.session.objectiveId!, expectedRevision: 2 });
  assert.throws(() => applySyntheticProgressEvent(db, one.context, index, crossTopic), /outside the authorized topic/);
  const wrongCurriculum = authorizeSyntheticProgressEvent(db, one.context, {
    ...wrong, sessionId: topicWide.sessionId, expectedRevision: 2 });
  db.prepare('UPDATE learning_sessions SET curriculum_content_version = ? WHERE session_id = ?')
    .run('different-version', topicWide.sessionId);
  assert.throws(() => applySyntheticProgressEvent(db, one.context, index, wrongCurriculum), /INVALID_EVENT/);
  assert.equal(getOwnedProgress(db, one.context, index.digest).revision, 2);
}));

test('write transaction rolls back revision on failure and rejects nested or async callbacks', async () => withDatabase((db) => {
  const [one] = people(db);
  assert.throws(() => writeTransaction(db, () => {
    db.prepare('UPDATE learner_revisions SET revision = 1 WHERE learner_id = ?').run(one.created.learnerId);
    db.prepare('INSERT INTO objective_progress VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(one.created.learnerId, 'demo:objective:bad', 'demo:package:bad', '1.0.0', 'a'.repeat(64),
        'invalid_state', 1, 1_000);
  }));
  assert.equal(db.prepare('SELECT revision FROM learner_revisions WHERE learner_id = ?').get(one.created.learnerId)?.revision, 0);
  assert.throws(() => writeTransaction(db, () => writeTransaction(db, () => 1)), /NESTED_TRANSACTION/);
  assert.throws(() => writeTransaction(db, () => Promise.resolve(1)), /ASYNC_TRANSACTION/);
  assert.equal(db.isTransaction, false);
}));

test('progress write failure rolls back the learner revision', async () => withDatabase((db) => {
  const [one] = people(db); const index = syntheticCurriculumIndex();
  const session = createLearningSession(db, one.context, index, one.fixture.session, 1_000, 2_000);
  db.execTrusted(`CREATE TRIGGER reject_synthetic_progress BEFORE INSERT ON objective_progress
    BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END`);
  const event = authorizeSyntheticProgressEvent(db, one.context, {
    sessionId: session.sessionId, subjectId: one.fixture.session.subjectId,
    objectiveId: one.fixture.session.objectiveId!, nextState: one.fixture.progressState,
    expectedRevision: 0, occurredAtMs: 1_500 });
  assert.throws(() => applySyntheticProgressEvent(db, one.context, index, event), /synthetic failure/);
  assert.equal(getOwnedProgress(db, one.context, index.digest).revision, 0);
  assert.equal(getOwnedProgress(db, one.context, index.digest).objectives.length, 0);
}));

test('safe revision overflow is rejected without a progress write', async () => withDatabase((db) => {
  const [one] = people(db); const index = syntheticCurriculumIndex();
  const session = createLearningSession(db, one.context, index, one.fixture.session, 1_000, 2_000);
  db.prepare('UPDATE learner_revisions SET revision = ? WHERE learner_id = ?')
    .run(Number.MAX_SAFE_INTEGER, one.created.learnerId);
  const event = authorizeSyntheticProgressEvent(db, one.context, {
    sessionId: session.sessionId, subjectId: one.fixture.session.subjectId,
    objectiveId: one.fixture.session.objectiveId!, nextState: 'in_progress',
    expectedRevision: Number.MAX_SAFE_INTEGER, occurredAtMs: 1_500 });
  assert.throws(() => applySyntheticProgressEvent(db, one.context, index, event), /REVISION_OVERFLOW/);
  assert.equal(getOwnedProgress(db, one.context, index.digest).objectives.length, 0);
}));

test('authorized export is minimal; physical deletion cascades and invalidates identity', async () => withDatabase((db) => {
  const [one, two] = people(db); const index = syntheticCurriculumIndex();
  const session = createLearningSession(db, one.context, index, one.fixture.session, 1_000, 2_000);
  const event = authorizeSyntheticProgressEvent(db, one.context, {
    sessionId: session.sessionId, subjectId: one.fixture.session.subjectId,
    objectiveId: one.fixture.session.objectiveId!, nextState: 'in_progress', expectedRevision: 0, occurredAtMs: 1_500 });
  applySyntheticProgressEvent(db, one.context, index, event);
  const exported = exportAuthorizedLearner(db, one.context);
  assert.equal(exported.sessions.length, 1);
  assert.equal(exported.progress.length, 1);
  assert.doesNotMatch(JSON.stringify(exported), /principal_digest|bindingKey|secret/);
  deleteAuthorizedLearner(db, one.context);
  assert.throws(() => exportAuthorizedLearner(db, one.context), /UNAUTHORIZED/);
  for (const table of ['learners', 'access_bindings', 'learning_sessions', 'learner_revisions', 'objective_progress']) {
    assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table} WHERE learner_id = ?`).get(one.created.learnerId)?.n, 0);
  }
  assert.equal(readAuthorizedLearner(db, two.context).learnerId, two.created.learnerId);
}));

test('v3 teaching history survives failed and successful v4 migration without inferred replay authority', async () => {
  const db = new StudentDatabase(new DatabaseSync(':memory:', { enableForeignKeyConstraints: true }), ':memory:');
  try {
    const old = STORAGE_MIGRATIONS.slice(0, 3);
    applyMigrations(db, old);
    const [owner] = people(db);
    const index = syntheticCurriculumIndex();
    const session = createLearningSession(db, owner.context, index, owner.fixture.session, 1000, 5000);
    const key = { operation: 'teaching_message' as const, resourceId: session.sessionId, clientRequestId: randomUUID() };
    const request = { studentMessage: 'Explain the synthetic lamp.', purpose: 'explain' as const, scope: 'in_scope' as const };
    const payload = { message: request.studentMessage, purpose: request.purpose, scope: request.scope, conceptId: null, objectiveId: null };
    const result = { schemaVersion: 1, sessionId: session.sessionId, turnId: 'turn:' + randomUUID(),
      topicId: session.topicId, requestedLanguage: 'en', responseLanguage: 'en', languageFallback: false,
      intent: 'explain', state: 'uncertain', explanation: 'Synthetic lamp model.', explanationReview: 'system_fallback', verifiedRefs: [] };
    const valid = (v: unknown): v is typeof result => JSON.stringify(v) === JSON.stringify(result);
    const reservation = reserve(db, owner.context, SYNTHETIC_LEDGER, key, payload, 1200, valid);
    assert.equal(reservation.kind, 'reserved');
    finish(db, owner.context, SYNTHETIC_LEDGER, key, reservation.leaseToken, 1201, 200, result, valid);
    const read = () => db.prepare('SELECT * FROM idempotency_ledger').get()!;
    const prior = read();
    assert.throws(() => applyMigrations(db, [...old, { version: 4, sql: STORAGE_MIGRATIONS[3].sql + ' INVALID SQL;' }]), /MIGRATION_FAILED/);
    assert.deepEqual(read(), prior);
    assert.equal(db.prepare('PRAGMA user_version').get()?.user_version, 3);
    applyMigrations(db);
    const history = db.prepare('SELECT checksum FROM schema_migrations WHERE version <= 3 ORDER BY version').all();
    assert.deepEqual(history.map(row => row.checksum), [
      '0b57114660c4ea5566902476ac047dce30aa687494c5bb3c319310e14a5c5ff6',
      '6010a2f44033b06832eb950a067cfc7cd5d1f166e2533a2ac0c8ab7ec36ec713',
      'ba5570e5cccafeeba0e32404622d33b3ed60330764b6e9c60230d363eea551f3',
    ]);
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1300);
    const teacher = { async teach(): Promise<never> { assert.fail('Historical retry reached inference'); } };
    await assert.rejects(service.handleTeachingMessage(owner.context, index, teacher, session.sessionId,
      key.clientRequestId, request, { subjectId: owner.fixture.session.subjectId, assessment: { protected: false },
        learning: { lastAnswer: 'unknown', hintsUsed: 0, difficulty: 1 }, assetCandidates: [], activityCandidates: [] }), /INVALID_TEACHING_RESPONSE/);
    assert.throws(() => db.execTrusted('UPDATE idempotency_ledger SET teaching_epoch = 0, teaching_unrestricted = 1'), /immutable/);
    const { teaching_epoch, teaching_unrestricted, ...legacy } = read();
    assert.equal(teaching_epoch, null);
    assert.equal(teaching_unrestricted, null);
    assert.deepEqual(legacy, { ...prior });
  } finally { db.close(); }
});

test('R2 incompatible draft-v4 history is rejected without changing its stored checksum or learner', () => {
  const db = new StudentDatabase(new DatabaseSync(':memory:', { enableForeignKeyConstraints: true }), ':memory:');
  try {
    const columns = STORAGE_MIGRATIONS[3].sql.split('CREATE TRIGGER teaching_authorization_freeze')[0];
    const previous = { version: 4, sql: columns + `CREATE TRIGGER teaching_authorization_freeze BEFORE UPDATE ON idempotency_ledger
  WHEN OLD.teaching_epoch IS NOT NULL OR (NEW.teaching_epoch IS NOT NULL AND OLD.state <> 'pending')
  BEGIN SELECT RAISE(ABORT, 'immutable teaching authorization'); END;
CREATE TRIGGER teaching_authorization_insert BEFORE INSERT ON idempotency_ledger
  WHEN NEW.teaching_epoch IS NOT NULL OR EXISTS (SELECT 1 FROM idempotency_ledger
    WHERE learner_id = NEW.learner_id AND operation = NEW.operation AND resource_id = NEW.resource_id
      AND client_request_id = NEW.client_request_id AND operation = 'teaching_message' AND state <> 'pending')
  BEGIN SELECT RAISE(ABORT, 'invalid teaching authorization insertion'); END;` };
    applyMigrations(db, [...STORAGE_MIGRATIONS.slice(0, 3), previous]);
    const [owner] = people(db);
    const snapshot = () => db.prepare('SELECT * FROM schema_migrations ORDER BY version').all();
    const before = snapshot();
    assert.equal(before[3].checksum, '8d36aa56a98ce9a42d2858adeab0600958a177cded8a791d98f3990990969a81');
    assert.throws(() => applyMigrations(db), /SCHEMA_MISMATCH/);
    assert.deepEqual(snapshot(), before);
    assert.equal(readAuthorizedLearner(db, owner.context).learnerId, owner.created.learnerId);
  } finally { db.close(); }
});

test('R2 terminal teaching records preserve all columns through migration, conflicts and owner deletion', () => {
  const db = new StudentDatabase(new DatabaseSync(':memory:', { enableForeignKeyConstraints: true }), ':memory:');
  try {
    applyMigrations(db, STORAGE_MIGRATIONS.slice(0, 3));
    const [owner, other] = people(db);
    const index = syntheticCurriculumIndex();
    const session = createLearningSession(db, owner.context, index, owner.fixture.session, 1000, 5000);
    const reserveTeaching = () => {
      const key = { operation: 'teaching_message' as const, resourceId: session.sessionId, clientRequestId: randomUUID() };
      const valid = (value: unknown): value is string => typeof value === 'string';
      const reservation = reserve(db, owner.context, SYNTHETIC_LEDGER, key, {}, 1200, valid);
      assert.equal(reservation.kind, 'reserved');
      return { key, token: reservation.leaseToken, valid };
    };
    const terminal = (status: number) => {
      const { key, token, valid } = reserveTeaching();
      finish(db, owner.context, SYNTHETIC_LEDGER, key, token, 1201, status, 'synthetic result', valid);
      return key.clientRequestId;
    };
    const historical = [terminal(200), terminal(503)];
    const snapshot = () => db.prepare('SELECT rowid, * FROM idempotency_ledger ORDER BY rowid').all();
    const legacy = snapshot();
    applyMigrations(db);
    for (const [i, row] of snapshot().entries()) {
      const { teaching_epoch, teaching_unrestricted, ...original } = row;
      assert.deepEqual(original, { ...legacy[i] });
      assert.deepEqual([teaching_epoch, teaching_unrestricted], [null, null]);
    }

    const failed = terminal(503);
    const pending = reserveTeaching().key.clientRequestId;
    const before = snapshot();
    function rejected(sql: string, ...params: (string | number)[]) {
      assert.throws(() => db.prepare(sql).run(...params), sql.includes(' learners ')
        ? /learner collision|immutable learner identity/ : /immutable teaching|invalid teaching authorization/);
      assert.deepEqual(snapshot(), before);
    }
    for (const id of [...historical, failed]) {
      for (const change of ["state='pending'", "operation='assessment_answer'", "resource_id='changed'",
        "client_request_id='changed'", "payload_mac=hex(zeroblob(32))", "response_status=202", "response_json='null'",
        'expires_at_ms=expires_at_ms+1', 'teaching_epoch=0, teaching_unrestricted=1']) {
        rejected('UPDATE idempotency_ledger SET ' + change + ' WHERE client_request_id=?', id);
      }
      rejected('UPDATE idempotency_ledger SET learner_id=? WHERE client_request_id=?', other.created.learnerId, id);
      rejected('DELETE FROM idempotency_ledger WHERE client_request_id=?', id);
      const sameRow = 'SELECT * FROM idempotency_ledger WHERE client_request_id=?';
      rejected('INSERT OR REPLACE INTO idempotency_ledger ' + sameRow, id);
      rejected('INSERT INTO idempotency_ledger ' + sameRow + " ON CONFLICT DO UPDATE SET state='pending'", id);
      rejected('UPDATE OR REPLACE idempotency_ledger SET client_request_id=? WHERE client_request_id=?', id, pending);
      const rowid = Number(before.find(row => row.client_request_id === id)!.rowid);
      rejected('UPDATE OR REPLACE idempotency_ledger SET rowid=? WHERE client_request_id=?', rowid, pending);
      const columns = Object.keys(before[0]).join(',');
      rejected('INSERT OR REPLACE INTO idempotency_ledger (' + columns + ') SELECT ?, ' +
        Object.keys(before[0]).filter(c => c !== 'rowid').map(c => c === 'client_request_id' ? '?' : c).join(',') +
        ' FROM idempotency_ledger WHERE client_request_id=?', rowid, randomUUID(), pending);
    }
    rejected('INSERT OR REPLACE INTO learners SELECT * FROM learners WHERE learner_id=?', owner.created.learnerId);
    rejected('UPDATE OR REPLACE learners SET learner_id=? WHERE learner_id=?', owner.created.learnerId, other.created.learnerId);
    deleteAuthorizedLearner(db, owner.context);
    assert.deepEqual(snapshot(), []);
    assert.equal(readAuthorizedLearner(db, other.context).learnerId, other.created.learnerId);
    assert.equal(db.prepare('PRAGMA foreign_key_check').get(), undefined);
  } finally { db.close(); }
});
