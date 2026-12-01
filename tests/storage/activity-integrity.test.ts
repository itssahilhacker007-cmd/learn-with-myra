import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { EducationalActivityCatalog } from '../../education/activities/catalog';
import { EducationalActivityService } from '../../education/activities/service';
import { AssessmentCatalog } from '../../education/assessment/catalog';
import type { AssessmentDefinition } from '../../education/assessment/types';
import { getOrStartActivity } from '../../education/storage/activityRepo';
import { assessmentProtectionSnapshot } from '../../education/storage/assessmentProtection';
import { LearningService } from '../../education/storage/learningService';
import { deleteAuthorizedLearner, exportAuthorizedLearner } from '../../education/storage/learnerRepo';
import { syntheticAssessmentDefinitions } from '../../fixtures/education/assessment.synthetic';
import { syntheticActivityDefinitions } from '../../fixtures/education/extended-api.synthetic';
import { SYNTHETIC_LEDGER, withSyntheticLearningDatabase } from '../../fixtures/education/learning-services.synthetic';
import type { CurriculumIndex } from '../../education/curriculum/index';

const activityId = 'demo:activity:lamp-practice';
const request = { clientRequestId: randomUUID(), completion: 'complete' as const, responses: [
  { questionId: 'demo:question:lamp-a' as const, answer: { kind: 'choice' as const, optionId: 'marked-side' } },
  { questionId: 'demo:question:lamp-text' as const, answer: { kind: 'text' as const, text: 'marked side' } },
  { questionId: 'demo:question:lamp-order' as const,
    answer: { kind: 'arrangement' as const, itemIds: ['look', 'name'] } },
] };

function catalog(index: CurriculumIndex, mutate?: (items: AssessmentDefinition[]) => void,
  reorder = false): EducationalActivityCatalog {
  const items = syntheticAssessmentDefinitions(index);
  mutate?.(items);
  const assessment = AssessmentCatalog.synthetic(index, items);
  const activities = syntheticActivityDefinitions(index, assessment);
  if (reorder) activities[0].questionIds.reverse();
  return new EducationalActivityCatalog(index, assessment, activities);
}

test('definition identity covers ordering, both languages, public options, protected answers and scoring policy',
  async () => withSyntheticLearningDatabase(({ index }) => {
    const original = catalog(index).forLanguage('en').fingerprint(activityId);
    assert.match(original, /^v1:[0-9a-f]{64}$/);
    assert.equal(catalog(index).forLanguage('en').fingerprint(activityId), original);
    assert.notEqual(catalog(index, undefined, true).forLanguage('en').fingerprint(activityId), original);
    const change = (mutate: (item: AssessmentDefinition) => void) => catalog(index, (items) => {
      mutate(items.find((item) => item.questionId === 'demo:question:lamp-a')!);
    }).forLanguage('en').fingerprint(activityId);
    assert.notEqual(change((item) => { item.publicByLanguage.en!.prompt += ' Fictional change.'; }), original);
    assert.notEqual(change((item) => { item.publicByLanguage.mr!.prompt += ' बदल.'; }), original);
    assert.notEqual(change((item) => {
      const question = item.publicByLanguage.en!;
      if (question.answerKind === 'choice') question.options.reverse();
      const marathi = item.publicByLanguage.mr!;
      if (marathi.answerKind === 'choice') marathi.options.reverse();
    }), original);
    assert.notEqual(catalog(index, (items) => {
      const item = items.find((entry) => entry.questionId === 'demo:question:lamp-text')!;
      if (item.protectedAnswer.kind === 'text') item.protectedAnswer.acceptedVariants.en!.push('alternate fictional answer');
    }).forLanguage('en').fingerprint(activityId), original);
    assert.notEqual(change((item) => { item.feedback.incorrect.en += ' Fictional feedback change.'; }), original);
  }));

test('binding is atomic, mismatched definitions fail closed, and committed replay survives catalog change',
  async () => withSyntheticLearningDatabase(({ db, index, learners }) => {
    const owner = learners[0];
    const original = catalog(index);
    const changed = catalog(index, (items) => {
      const item = items.find((entry) => entry.questionId === 'demo:question:lamp-text')!;
      if (item.protectedAnswer.kind === 'text') item.protectedAnswer.acceptedVariants.en!.push('alternate fictional answer');
    });
    const learning = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    const service = new EducationalActivityService(db, learning, original);
    const run = service.start(owner.context, owner.sessionId, activityId, 1_500);
    assert.equal(db.prepare('SELECT count(*) AS n FROM activity_run_definitions WHERE run_id = ?')
      .get(run.activityRunId)?.n, 1);
    assert.throws(() => db.prepare(`INSERT INTO historical_activity_runs(learner_id, run_id)
      VALUES (?, ?)`).run(owner.learnerId, run.activityRunId), /immutable activity binding/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM historical_activity_runs WHERE run_id = ?')
      .get(run.activityRunId)?.n, 0);
    const recovered = service.start(owner.context, owner.sessionId, activityId, 1_500);
    assert.deepEqual(recovered, run);
    assert.throws(() => new EducationalActivityService(db, learning, changed)
      .start(owner.context, owner.sessionId, activityId, 1_500), /INCONSISTENT_RUNS/);
    assert.throws(() => new EducationalActivityService(db, learning, changed)
      .complete(owner.context, run.activityRunId, request), /DEFINITION_UNAVAILABLE/);
    assert.equal(db.prepare('SELECT state FROM activity_runs WHERE run_id = ?').get(run.activityRunId)?.state, 'active');
    assert.equal(db.prepare('SELECT count(*) AS n FROM activity_completions WHERE run_id = ?')
      .get(run.activityRunId)?.n, 0);
    const result = service.complete(owner.context, run.activityRunId, request);
    assert.deepEqual(new EducationalActivityService(db, learning, changed)
      .complete(owner.context, run.activityRunId, request), result);
    assert.equal(db.prepare('SELECT count(*) AS n FROM activity_completions WHERE run_id = ?')
      .get(run.activityRunId)?.n, 1);
    assert.throws(() => new EducationalActivityService(db, learning, original)
      .complete(owner.context, run.activityRunId, { ...request, clientRequestId: randomUUID() }),
    /ACTIVITY_ALREADY_COMPLETED/);
  }));

test('legacy unbound active run remains protected and cannot be recovered',
  async () => withSyntheticLearningDatabase(({ db, index, learners }) => {
    const owner = learners[0]; const original = catalog(index).forLanguage('en');
    const entry = original.get(activityId);
    const legacyRunId = `run:${randomUUID()}`;
    db.prepare(`INSERT INTO activity_runs(run_id, learner_id, session_id, activity_id, game_id,
      curriculum_digest, activity_rule_version, state, started_at_ms, updated_at_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`).run(legacyRunId,
      owner.learnerId, owner.sessionId, activityId, entry.game.gameId, index.digest,
      entry.activityRuleVersion, 1_500, 1_500);
    const terminalRunId = `run:${randomUUID()}`;
    db.prepare(`INSERT INTO activity_runs(run_id, learner_id, session_id, activity_id, game_id,
      curriculum_digest, activity_rule_version, state, started_at_ms, updated_at_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'incomplete', ?, ?)`).run(terminalRunId,
      owner.learnerId, owner.sessionId, activityId, entry.game.gameId, index.digest,
      entry.activityRuleVersion, 1_500, 1_500);
    assert.equal(db.prepare('SELECT count(*) AS n FROM historical_activity_runs WHERE learner_id = ?')
      .get(owner.learnerId)?.n, 2);
    for (const runId of [legacyRunId, terminalRunId]) {
      assert.throws(() => db.prepare(`INSERT INTO activity_run_definitions(learner_id, run_id, fingerprint)
        VALUES (?, ?, ?)`).run(owner.learnerId, runId, original.fingerprint(activityId)), /historical activity run/);
      assert.equal(db.prepare('SELECT fingerprint FROM activity_run_definitions WHERE run_id = ?')
        .get(runId), undefined);
    }
    assert.throws(() => db.prepare('UPDATE historical_activity_runs SET run_id = ? WHERE run_id = ?')
      .run(`run:${randomUUID()}`, legacyRunId), /historical activity run/);
    assert.throws(() => db.prepare('DELETE FROM historical_activity_runs WHERE run_id = ?')
      .run(legacyRunId), /historical activity run/);
    assert.throws(() => db.prepare(`INSERT OR REPLACE INTO historical_activity_runs(learner_id, run_id)
      VALUES (?, ?)`).run(owner.learnerId, legacyRunId), /historical activity run/);
    assert.throws(() => db.prepare(`INSERT INTO historical_activity_runs(learner_id, run_id)
      VALUES (?, ?) ON CONFLICT(learner_id, run_id) DO UPDATE SET run_id = excluded.run_id`)
      .run(owner.learnerId, legacyRunId), /historical activity run/);
    assert.throws(() => db.prepare('DELETE FROM activity_runs WHERE run_id = ?')
      .run(legacyRunId), /historical activity run/);
    assert.throws(() => db.prepare(`INSERT OR REPLACE INTO activity_runs
      SELECT * FROM activity_runs WHERE run_id = ?`).run(legacyRunId), /historical activity run/);
    assert.equal(assessmentProtectionSnapshot(db, owner.context, 1_500).activeIds.length, 1);
    assert.throws(() => getOrStartActivity(db, owner.context, original,
      owner.sessionId, activityId, 1_500), /INCONSISTENT_RUNS/);
    const learning = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    assert.throws(() => new EducationalActivityService(db, learning, catalog(index))
      .complete(owner.context, legacyRunId, request), /DEFINITION_UNAVAILABLE/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM activity_runs WHERE session_id = ?')
      .get(owner.sessionId)?.n, 2);
    deleteAuthorizedLearner(db, owner.context);
    assert.equal(db.prepare('SELECT count(*) AS n FROM historical_activity_runs WHERE learner_id = ?')
      .get(owner.learnerId)?.n, 0);
  }));

test('binding insertion failure rolls back the new run', async () => withSyntheticLearningDatabase(({ db, index, learners }) => {
  const owner = learners[0];
  db.execTrusted(`CREATE TRIGGER synthetic_binding_failure BEFORE INSERT ON activity_run_definitions
    BEGIN SELECT RAISE(ABORT, 'synthetic binding failure'); END`);
  assert.throws(() => getOrStartActivity(db, owner.context, catalog(index).forLanguage('en'),
    owner.sessionId, activityId, 1_500));
  assert.equal(db.prepare('SELECT count(*) AS n FROM activity_runs WHERE session_id = ?')
    .get(owner.sessionId)?.n, 0);
  db.execTrusted('DROP TRIGGER synthetic_binding_failure');
}));

test('a failed run insertion rolls back its preceding authorized binding',
  async () => withSyntheticLearningDatabase(({ db, index, learners }) => {
    const owner = learners[0];
    db.execTrusted(`CREATE TRIGGER synthetic_run_failure BEFORE INSERT ON activity_runs
      BEGIN SELECT RAISE(ABORT, 'synthetic run failure'); END`);
    assert.throws(() => getOrStartActivity(db, owner.context, catalog(index).forLanguage('en'),
      owner.sessionId, activityId, 1_500), /synthetic run failure/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM activity_runs WHERE session_id = ?')
      .get(owner.sessionId)?.n, 0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM activity_run_definitions WHERE learner_id = ?')
      .get(owner.learnerId)?.n, 0);
    db.execTrusted('DROP TRIGGER synthetic_run_failure');
  }));

test('SQLite rejects binding update, upsert, replace, and delete while preserving the original definition',
  async () => withSyntheticLearningDatabase(({ db, index, learners }) => {
    const owner = learners[0];
    const original = catalog(index).forLanguage('en');
    const changed = catalog(index, (items) => {
      const item = items.find((entry) => entry.questionId === 'demo:question:lamp-text')!;
      if (item.protectedAnswer.kind === 'text') item.protectedAnswer.acceptedVariants.en!.push('alternate fictional answer');
    }).forLanguage('en');
    const run = getOrStartActivity(db, owner.context, original, owner.sessionId, activityId, 1_500);
    const fingerprint = original.fingerprint(activityId);
    const replacement = changed.fingerprint(activityId);
    assert.notEqual(replacement, fingerprint);
    const binding = () => db.prepare('SELECT fingerprint FROM activity_run_definitions WHERE run_id = ?')
      .get(run.activityRunId)?.fingerprint;
    assert.equal(binding(), fingerprint);
    for (const mutation of [
      () => db.prepare('UPDATE activity_run_definitions SET fingerprint = ? WHERE run_id = ?')
        .run(replacement, run.activityRunId),
      () => db.prepare('UPDATE activity_run_definitions SET learner_id = ? WHERE run_id = ?')
        .run(learners[1].learnerId, run.activityRunId),
      () => db.prepare('UPDATE activity_run_definitions SET run_id = ? WHERE run_id = ?')
        .run(`run:${randomUUID()}`, run.activityRunId),
      () => db.prepare(`INSERT INTO activity_run_definitions(learner_id, run_id, fingerprint)
        VALUES (?, ?, ?) ON CONFLICT(learner_id, run_id) DO UPDATE SET fingerprint = excluded.fingerprint`)
        .run(owner.learnerId, run.activityRunId, replacement),
      () => db.prepare(`INSERT OR REPLACE INTO activity_run_definitions(learner_id, run_id, fingerprint)
        VALUES (?, ?, ?)`).run(owner.learnerId, run.activityRunId, replacement),
      () => db.prepare('DELETE FROM activity_run_definitions WHERE run_id = ?').run(run.activityRunId),
      () => db.prepare('DELETE FROM activity_runs WHERE run_id = ?').run(run.activityRunId),
      () => db.prepare(`INSERT OR REPLACE INTO activity_runs
        SELECT * FROM activity_runs WHERE run_id = ?`).run(run.activityRunId),
    ]) {
      assert.throws(mutation, /immutable activity binding/);
      assert.equal(binding(), fingerprint);
    }
    db.execTrusted('BEGIN IMMEDIATE');
    try {
      assert.throws(() => db.prepare('DELETE FROM activity_run_definitions WHERE run_id = ?')
        .run(run.activityRunId), /immutable activity binding/);
      assert.throws(() => db.prepare(`INSERT INTO activity_run_definitions(learner_id, run_id, fingerprint)
        VALUES (?, ?, ?)`).run(owner.learnerId, run.activityRunId, replacement), /immutable activity binding/);
    } finally { db.execTrusted('ROLLBACK'); }
    assert.equal(binding(), fingerprint);
    assert.deepEqual(getOrStartActivity(db, owner.context, original, owner.sessionId, activityId, 1_500), run);
    assert.throws(() => getOrStartActivity(db, owner.context, changed,
      owner.sessionId, activityId, 1_500), /INCONSISTENT_RUNS/);
    const learning = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    assert.throws(() => new EducationalActivityService(db, learning,
      catalog(index, (items) => {
        const item = items.find((entry) => entry.questionId === 'demo:question:lamp-text')!;
        if (item.protectedAnswer.kind === 'text') item.protectedAnswer.acceptedVariants.en!.push('alternate fictional answer');
      })).complete(owner.context, run.activityRunId, request), /DEFINITION_UNAVAILABLE/);
    assert.equal(db.prepare('SELECT state FROM activity_runs WHERE run_id = ?').get(run.activityRunId)?.state, 'active');
    assert.deepEqual(new EducationalActivityService(db, learning, catalog(index))
      .complete(owner.context, run.activityRunId, request).score, { earned: 3, possible: 3 });
  }));

test('binding and lifecycle marker cascade on learner deletion without entering the learner export',
  async () => withSyntheticLearningDatabase(({ db, index, learners }) => {
    const owner = learners[0];
    const run = getOrStartActivity(db, owner.context, catalog(index).forLanguage('en'),
      owner.sessionId, activityId, 1_500);
    const exported = exportAuthorizedLearner(db, owner.context);
    assert.equal(JSON.stringify(exported).includes('v1:'), false);
    assert.equal(db.prepare('SELECT count(*) AS n FROM activity_run_definitions WHERE learner_id = ?')
      .get(owner.learnerId)?.n, 1);
    deleteAuthorizedLearner(db, owner.context);
    assert.equal(db.prepare('SELECT count(*) AS n FROM activity_run_definitions WHERE learner_id = ?')
      .get(owner.learnerId)?.n, 0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM learner_protection_epochs WHERE learner_id = ?')
      .get(owner.learnerId)?.n, 0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM activity_runs WHERE run_id = ?')
      .get(run.activityRunId)?.n, 0);
    assert.equal(db.prepare('PRAGMA foreign_key_check').get(), undefined);
  }));
