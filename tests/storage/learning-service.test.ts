import assert from 'node:assert/strict';
import test from 'node:test';
import type { TeachingResponse } from '../../shared/education/contracts.v1';
import type { BackendTeachingContext } from '../../education/curriculum/types';
import type { TeachingRequest } from '../../education/teaching/types';
import { SyntheticIdentityResolver } from '../../education/storage/identity';
import { deleteAuthorizedLearner } from '../../education/storage/learnerRepo';
import { LearningService } from '../../education/storage/learningService';
import { assessmentProtectionSnapshot } from '../../education/storage/assessmentProtection';
import { getOwnedProgress } from '../../education/storage/progressRepo';
import { openStudentDatabase } from '../../education/storage/sqlite';
import { REQUEST_IDS, SYNTHETIC_LEDGER, syntheticActivityCatalog, syntheticQuestionCatalog,
  withSyntheticLearningDatabase } from '../../fixtures/education/learning-services.synthetic';
import { SYNTHETIC_STORAGE_SECRET } from '../../fixtures/education/storage.synthetic';

const request: TeachingRequest = { purpose: 'explain', studentMessage: 'What does the fictional lamp light?',
  objectiveId: 'demo:objective:describe-light', scope: 'in_scope' };
const policy: Pick<BackendTeachingContext,
  'subjectId' | 'learning' | 'assessment' | 'assetCandidates' | 'activityCandidates'> = {
  subjectId: 'demo:subject:science',
  learning: { lastAnswer: 'unknown', hintsUsed: 0, difficulty: 1 },
  assessment: { protected: false }, assetCandidates: [], activityCandidates: [],
};

function response(backend: BackendTeachingContext): TeachingResponse {
  return { schemaVersion: 1, sessionId: backend.session.sessionId, turnId: backend.turnId,
    topicId: backend.session.topicId, requestedLanguage: backend.session.requestedLanguage,
    responseLanguage: backend.session.requestedLanguage, languageFallback: false,
    intent: 'explain', state: 'uncertain', explanation: 'This is a fictional classroom model.',
    explanationReview: 'system_fallback', verifiedRefs: [] };
}

test('mocked inference runs outside SQLite transaction and replays exactly without assessment protection', async () =>
  withSyntheticLearningDatabase(async ({ db, learners, index, dir }) => {
    let calls = 0;
    const teacher = { async teach(input: { backend: BackendTeachingContext; request: TeachingRequest }) {
      calls++;
      assert.equal(db.isTransaction, false);
      assert.equal(input.backend.assessment.protected, false);
      assert.equal(input.backend.session.topicId, 'demo:topic:lamp-globe-model');
      assert.equal(input.request.studentMessage, request.studentMessage);
      return { response: response(input.backend) };
    } };
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    const first = await service.handleTeachingMessage(learners[0].context, index, teacher,
      learners[0].sessionId, REQUEST_IDS.first, request, policy);
    assert.equal(first.verifiedRefs.length, 0);
    assert.deepEqual(await service.handleTeachingMessage(learners[0].context, index, teacher,
      learners[0].sessionId, REQUEST_IDS.first, request, policy), first);
    assert.equal(calls, 1);
    assert.equal(getOwnedProgress(db, learners[0].context, index.digest).revision, 0);
    assert.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM idempotency_ledger').get()),
      /fictional lamp light|studentMessage/);
    db.close();
    const reopened = openStudentDatabase({ studentDataDir: dir });
    try {
      const context = new SyntheticIdentityResolver(reopened,
        { bindingKey: learners[0].bindingKey, secret: SYNTHETIC_STORAGE_SECRET }).resolve();
      const restarted = new LearningService(reopened, SYNTHETIC_LEDGER, () => 1_600);
      assert.deepEqual(await restarted.handleTeachingMessage(context, index, teacher,
        learners[0].sessionId, REQUEST_IDS.first, request, policy), first);
      assert.equal(calls, 1);
    } finally { reopened.close(); }
  }));

test('concurrent same-key request is busy and cannot create another active lease', async () =>
  withSyntheticLearningDatabase(async ({ db, learners, index }) => {
    let release: ((value: { response: TeachingResponse }) => void) | undefined;
    let calls = 0;
    const teacher = { teach(input: { backend: BackendTeachingContext }) {
      calls++;
      return new Promise<{ response: TeachingResponse }>((resolve) => {
        release = () => resolve({ response: response(input.backend) });
      });
    } };
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    const pending = service.handleTeachingMessage(learners[0].context, index, teacher,
      learners[0].sessionId, REQUEST_IDS.second, request, policy);
    await assert.rejects(() => service.handleTeachingMessage(learners[0].context, index, teacher,
      learners[0].sessionId, REQUEST_IDS.second, request, policy), /BUSY/);
    assert.equal(calls, 1);
    assert.equal(db.prepare('SELECT count(*) AS n FROM idempotency_ledger').get()?.n, 1);
    assert.equal(db.prepare('SELECT state FROM idempotency_ledger').get()?.state, 'pending');
    release?.({ response: {} as TeachingResponse });
    await pending;
    assert.equal(db.prepare('SELECT state FROM idempotency_ledger').get()?.state, 'completed');
  }));

test('an active issued question forces protected teaching even if the caller flag is false', async () =>
  withSyntheticLearningDatabase(async ({ db, learners, index }) => {
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    service.issueAuthorizedQuestion(learners[0].context, syntheticQuestionCatalog(index),
      learners[0].sessionId, 'demo:question:lamp-choice', 5_000);
    const teacher = { async teach(input: { backend: BackendTeachingContext }) {
      assert.equal(input.backend.assessment.protected, true);
      assert.equal(db.isTransaction, false);
      return { response: response(input.backend) };
    } };
    const relaxed = { ...policy, assessment: { protected: false } };
    await service.handleTeachingMessage(learners[0].context, index, teacher,
      learners[0].sessionId, REQUEST_IDS.first, request, relaxed);
  }));

test('an active activity protects teaching in another owned session but not another learner', async () =>
  withSyntheticLearningDatabase(async ({ db, learners, index }) => {
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    const catalog = syntheticActivityCatalog(index);
    const run = service.startAuthorizedActivity(learners[0].context, catalog,
      learners[0].sessionId, 'demo:activity:lamp-marks');
    assert.equal(assessmentProtectionSnapshot(db, learners[0].context, 1_500).activeIds.length, 1);
    assert.equal(assessmentProtectionSnapshot(db, learners[1].context, 1_500).activeIds.length, 0);
    const teacher = { async teach(input: { backend: BackendTeachingContext }) {
      assert.equal(input.backend.assessment.protected, true);
      assert.equal(db.isTransaction, false);
      return { response: response(input.backend) };
    } };
    await service.handleTeachingMessage(learners[0].context, index, teacher,
      learners[0].topicWideSessionId, REQUEST_IDS.first, request, policy);
    await service.handleExplicitTeachingAction(learners[0].context, index, teacher,
      learners[0].topicWideSessionId, request, policy);
    db.prepare("UPDATE activity_runs SET state = 'incomplete', updated_at_ms = ? WHERE run_id = ?")
      .run(1_600, run.activityRunId);
    assert.equal(assessmentProtectionSnapshot(db, learners[0].context, 1_600).activeIds.length, 0);
  }));

test('an active activity withholds a previously committed unrestricted teaching replay', async () =>
  withSyntheticLearningDatabase(async ({ db, learners, index }) => {
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    const teacher = { async teach(input: { backend: BackendTeachingContext }) {
      return { response: response(input.backend) };
    } };
    await service.handleTeachingMessage(learners[0].context, index, teacher,
      learners[0].topicWideSessionId, REQUEST_IDS.first, request, policy);
    service.startAuthorizedActivity(learners[0].context, syntheticActivityCatalog(index),
      learners[0].sessionId, 'demo:activity:lamp-marks');
    await assert.rejects(() => service.handleTeachingMessage(learners[0].context, index, teacher,
      learners[0].topicWideSessionId, REQUEST_IDS.first, request, policy), /INVALID_TEACHING_RESPONSE/);
    assert.equal(db.prepare("SELECT state FROM idempotency_ledger WHERE operation = 'teaching_message'")
      .get()?.state, 'completed');
  }));

test('an activity that starts and ends during inference still invalidates the unrestricted response', async () =>
  withSyntheticLearningDatabase(async ({ db, learners, index }) => {
    let release: (() => void) | undefined;
    const teacher = { teach(input: { backend: BackendTeachingContext }) {
      assert.equal(input.backend.assessment.protected, false);
      return new Promise<{ response: TeachingResponse }>((resolve) => {
        release = () => resolve({ response: response(input.backend) });
      });
    } };
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    const pending = service.handleTeachingMessage(learners[0].context, index, teacher,
      learners[0].topicWideSessionId, REQUEST_IDS.first, request, policy);
    const run = service.startAuthorizedActivity(learners[0].context, syntheticActivityCatalog(index),
      learners[0].sessionId, 'demo:activity:lamp-marks');
    db.prepare("UPDATE activity_runs SET state = 'incomplete', updated_at_ms = ? WHERE run_id = ?")
      .run(1_600, run.activityRunId);
    assert.equal(assessmentProtectionSnapshot(db, learners[0].context, 1_600).activeIds.length, 0);
    release?.();
    await assert.rejects(pending, /INVALID_TEACHING_RESPONSE/);
    assert.equal(db.prepare('SELECT state FROM idempotency_ledger').get()?.state, 'failed');
  }));

test('a second SQLite connection cannot hide a start-and-finish activity transition from inference', async () =>
  withSyntheticLearningDatabase(async ({ db, dir, learners, index }) => {
    let release: (() => void) | undefined;
    const teacher = { teach(input: { backend: BackendTeachingContext }) {
      assert.equal(input.backend.assessment.protected, false);
      return new Promise<{ response: TeachingResponse }>((resolve) => {
        release = () => resolve({ response: response(input.backend) });
      });
    } };
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    const before = assessmentProtectionSnapshot(db, learners[0].context, 1_500);
    const pending = service.handleTeachingMessage(learners[0].context, index, teacher,
      learners[0].topicWideSessionId, REQUEST_IDS.first, request, policy);
    const other = openStudentDatabase({ studentDataDir: dir });
    try {
      const context = new SyntheticIdentityResolver(other,
        { bindingKey: learners[0].bindingKey, secret: SYNTHETIC_STORAGE_SECRET }).resolve();
      const run = new LearningService(other, SYNTHETIC_LEDGER, () => 1_500)
        .startAuthorizedActivity(context, syntheticActivityCatalog(index),
          learners[0].sessionId, 'demo:activity:lamp-marks');
      other.prepare("UPDATE activity_runs SET state = 'incomplete', updated_at_ms = 1600 WHERE run_id = ?")
        .run(run.activityRunId);
    } finally { other.close(); }
    const after = assessmentProtectionSnapshot(db, learners[0].context, 1_500);
    assert.deepEqual(after.activeIds, before.activeIds);
    assert.ok(after.epoch > before.epoch);
    release?.();
    await assert.rejects(pending, /INVALID_TEACHING_RESPONSE/);
    assert.equal(db.prepare('SELECT state FROM idempotency_ledger').get()?.state, 'failed');
  }));

test('one terminal activity cannot clear another active run; expired sessions cease protection', async () =>
  withSyntheticLearningDatabase(({ db, learners, index }) => {
    const owner = learners[0];
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    const catalog = syntheticActivityCatalog(index);
    const first = service.startAuthorizedActivity(owner.context, catalog,
      owner.sessionId, 'demo:activity:lamp-marks');
    const second = service.startAuthorizedActivity(owner.context, catalog,
      owner.topicWideSessionId, 'demo:activity:lamp-marks');
    assert.equal(assessmentProtectionSnapshot(db, owner.context, 1_500).activeIds.length, 2);
    db.prepare("UPDATE activity_runs SET state = 'incomplete', updated_at_ms = 1600 WHERE run_id = ?")
      .run(first.activityRunId);
    assert.equal(assessmentProtectionSnapshot(db, owner.context, 1_600).activeIds.length, 1);
    assert.equal(assessmentProtectionSnapshot(db, owner.context, 100_000).activeIds.length, 0);
    assert.equal(db.prepare('SELECT state FROM activity_runs WHERE run_id = ?').get(second.activityRunId)?.state,
      'active');
  }));

test('a question issued during unrestricted inference withholds the generated response', async () =>
  withSyntheticLearningDatabase(async ({ db, learners, index }) => {
    let release: ((value: { response: TeachingResponse }) => void) | undefined;
    const teacher = { teach(input: { backend: BackendTeachingContext }) {
      assert.equal(input.backend.assessment.protected, false);
      assert.equal(db.isTransaction, false);
      return new Promise<{ response: TeachingResponse }>((resolve) => {
        release = () => resolve({ response: { ...response(input.backend), explanation: 'synthetic-answer-marker' } });
      });
    } };
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    const pending = service.handleTeachingMessage(learners[0].context, index, teacher,
      learners[0].sessionId, REQUEST_IDS.first, request, policy);
    service.issueAuthorizedQuestion(learners[0].context, syntheticQuestionCatalog(index),
      learners[0].sessionId, 'demo:question:lamp-choice', 5_000);
    release?.({ response: {} as TeachingResponse });
    await assert.rejects(pending, /INVALID_TEACHING_RESPONSE/);
    const stored = db.prepare('SELECT state, response_json FROM idempotency_ledger').get();
    assert.equal(stored?.state, 'failed');
    assert.doesNotMatch(String(stored?.response_json), /synthetic-answer-marker|marked-side/);
  }));

test('a backend protection policy change during inference withholds the earlier response', async () =>
  withSyntheticLearningDatabase(async ({ db, learners, index }) => {
    let release: ((value: { response: TeachingResponse }) => void) | undefined;
    const mutablePolicy = { ...policy, assessment: { protected: false } };
    const teacher = { teach(input: { backend: BackendTeachingContext }) {
      assert.equal(input.backend.assessment.protected, false);
      return new Promise<{ response: TeachingResponse }>((resolve) => {
        release = () => resolve({ response: response(input.backend) });
      });
    } };
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    const pending = service.handleTeachingMessage(learners[0].context, index, teacher,
      learners[0].sessionId, REQUEST_IDS.first, request, mutablePolicy);
    mutablePolicy.assessment.protected = true;
    release?.({ response: {} as TeachingResponse });
    await assert.rejects(pending, /INVALID_TEACHING_RESPONSE/);
    assert.equal(db.prepare('SELECT state FROM idempotency_ledger').get()?.state, 'failed');
  }));

test('a newly active assessment withholds earlier unrestricted replay and preserves its ledger result', async () =>
  withSyntheticLearningDatabase(async ({ db, learners, index }) => {
    let calls = 0;
    const teacher = { async teach(input: { backend: BackendTeachingContext }) {
      calls++;
      return { response: response(input.backend) };
    } };
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    const first = await service.handleTeachingMessage(learners[0].context, index, teacher,
      learners[0].sessionId, REQUEST_IDS.first, request, policy);
    service.issueAuthorizedQuestion(learners[0].context, syntheticQuestionCatalog(index),
      learners[0].sessionId, 'demo:question:lamp-choice', 5_000);
    await assert.rejects(() => service.handleTeachingMessage(learners[0].context, index, teacher,
      learners[0].sessionId, REQUEST_IDS.first, request, policy), /INVALID_TEACHING_RESPONSE/);
    await assert.rejects(() => service.handleTeachingMessage(learners[0].context, index, teacher,
      learners[0].sessionId, REQUEST_IDS.first, { ...request, studentMessage: 'different fictional question' }, policy),
    /CONFLICT/);
    assert.equal(calls, 1);
    assert.equal(db.prepare('SELECT state FROM idempotency_ledger').get()?.state, 'completed');
    assert.equal(JSON.parse(String(db.prepare('SELECT response_json FROM idempotency_ledger').get()?.response_json)).turnId,
      first.turnId);
  }));

test('a different active issue cannot inherit replay of an earlier protected response', async () =>
  withSyntheticLearningDatabase(async ({ db, learners, index }) => {
    let now = 1_500;
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => now);
    const catalog = syntheticQuestionCatalog(index);
    service.issueAuthorizedQuestion(learners[0].context, catalog,
      learners[0].sessionId, 'demo:question:lamp-choice', 500);
    const teacher = { async teach(input: { backend: BackendTeachingContext }) {
      assert.equal(input.backend.assessment.protected, true);
      return { response: { ...response(input.backend), explanation: 'Use the steps, without an answer key.' } };
    } };
    await service.handleTeachingMessage(learners[0].context, index, teacher,
      learners[0].sessionId, REQUEST_IDS.first, request, policy);
    now = 2_000;
    service.issueAuthorizedQuestion(learners[0].context, catalog,
      learners[0].sessionId, 'demo:question:lamp-text', 5_000);
    await assert.rejects(() => service.handleTeachingMessage(learners[0].context, index, teacher,
      learners[0].sessionId, REQUEST_IDS.first, request, policy), /INVALID_TEACHING_RESPONSE/);
    assert.equal(db.prepare('SELECT state FROM idempotency_ledger').get()?.state, 'completed');
  }));

test('expired lease can recover; stale inference cannot overwrite the current result', async () =>
  withSyntheticLearningDatabase(async ({ db, learners, index }) => {
    let now = 1_500;
    let releaseFirst: (() => void) | undefined;
    let calls = 0;
    const teacher = { teach(input: { backend: BackendTeachingContext }) {
      calls++;
      if (calls === 1) return new Promise<{ response: TeachingResponse }>((resolve) => {
        releaseFirst = () => resolve({ response: response(input.backend) });
      });
      return Promise.resolve({ response: response(input.backend) });
    } };
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => now);
    const first = service.handleTeachingMessage(learners[0].context, index, teacher,
      learners[0].sessionId, REQUEST_IDS.third, request, policy);
    now = 6_500;
    const recovered = await service.handleTeachingMessage(learners[0].context, index, teacher,
      learners[0].sessionId, REQUEST_IDS.third, request, policy);
    assert.equal(calls, 2);
    releaseFirst?.();
    await assert.rejects(first, /INFERENCE_FAILED/);
    const replay = await service.handleTeachingMessage(learners[0].context, index, teacher,
      learners[0].sessionId, REQUEST_IDS.third, request, policy);
    assert.deepEqual(replay, recovered);
    assert.equal(calls, 2);
  }));

test('inference failure and cancellation create bounded terminal failures without progress writes', async () =>
  withSyntheticLearningDatabase(async ({ db, learners, index }) => {
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    const failing = { async teach() { assert.equal(db.isTransaction, false); throw new Error('synthetic failure'); } };
    await assert.rejects(() => service.handleTeachingMessage(learners[0].context, index, failing,
      learners[0].sessionId, REQUEST_IDS.first, request, policy), /INFERENCE_FAILED/);
    assert.equal(db.prepare('SELECT state FROM idempotency_ledger WHERE client_request_id = ?')
      .get(REQUEST_IDS.first)?.state, 'failed');
    await assert.rejects(() => service.handleTeachingMessage(learners[0].context, index, failing,
      learners[0].sessionId, REQUEST_IDS.first, request, policy), /INFERENCE_FAILED/);
    const controller = new AbortController(); controller.abort();
    await assert.rejects(() => service.handleTeachingMessage(learners[0].context, index, failing,
      learners[0].sessionId, REQUEST_IDS.second, request, policy, controller.signal), /INFERENCE_FAILED/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM idempotency_ledger WHERE teaching_epoch IS NOT NULL').get()?.n, 0);
    assert.equal(db.prepare('SELECT response_status FROM idempotency_ledger WHERE client_request_id = ?')
      .get(REQUEST_IDS.second)?.response_status, 504);
    assert.equal(getOwnedProgress(db, learners[0].context, index.digest).revision, 0);
  }));

test('synthetic curriculum cannot promote verified references or store malformed teaching output', async () =>
  withSyntheticLearningDatabase(async ({ db, learners, index }) => {
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    const promoted = { async teach(input: { backend: BackendTeachingContext }) {
      return { response: { ...response(input.backend), verifiedRefs: [{ verificationStatus: 'verified',
        reviewedAt: '2026-01-01', reviewedByRole: 'curriculum_reviewer' }] } as TeachingResponse };
    } };
    await assert.rejects(() => service.handleTeachingMessage(learners[0].context, index, promoted,
      learners[0].sessionId, REQUEST_IDS.first, request, policy), /INVALID_TEACHING_RESPONSE/);
    const extraField = { async teach(input: { backend: BackendTeachingContext }) {
      return { response: { ...response(input.backend), privateToken: 'synthetic-private-marker' } as TeachingResponse };
    } };
    await assert.rejects(() => service.handleTeachingMessage(learners[0].context, index, extraField,
      learners[0].sessionId, REQUEST_IDS.second, request, policy), /INVALID_TEACHING_RESPONSE/);
    assert.equal(db.prepare('SELECT state FROM idempotency_ledger').get()?.state, 'failed');
    assert.doesNotMatch(JSON.stringify(db.prepare('SELECT response_json FROM idempotency_ledger').all()),
      /synthetic-private-marker/);
    assert.equal(getOwnedProgress(db, learners[0].context, index.digest).revision, 0);
  }));

test('authorization write failure rolls back success; the committed authorization is immutable and owner-deleted', async () =>
  withSyntheticLearningDatabase(async ({ db, learners, index }) => {
    const owner = learners[0];
    const teacher = { async teach({ backend }: { backend: BackendTeachingContext }) { return { response: response(backend) }; } };
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    const teach = (id: string) => service.handleTeachingMessage(owner.context, index, teacher, owner.sessionId, id, request, policy);
    db.execTrusted(`CREATE TEMP TRIGGER reject_authorization BEFORE UPDATE ON idempotency_ledger
      WHEN NEW.teaching_epoch IS NOT NULL BEGIN SELECT RAISE(ABORT, 'fixture write failure'); END;`);
    await assert.rejects(teach(REQUEST_IDS.first), /INFERENCE_FAILED/);
    const failed = db.prepare('SELECT * FROM idempotency_ledger').get()!;
    assert.equal(failed.state, 'failed');
    assert.equal(failed.teaching_epoch, null);
    assert.equal(failed.teaching_unrestricted, null);
    assert.equal(failed.response_status, 503);
    db.execTrusted('DROP TRIGGER reject_authorization');
    await teach(REQUEST_IDS.second);
    const row = db.prepare('SELECT * FROM idempotency_ledger WHERE client_request_id = ?');
    const committed = row.get(REQUEST_IDS.second)!;
    assert.equal(committed.teaching_epoch, 0);
    assert.equal(committed.teaching_unrestricted, 1);
    assert.throws(() => db.prepare('UPDATE idempotency_ledger SET teaching_epoch = 1 WHERE client_request_id = ?')
      .run(REQUEST_IDS.second), /immutable/);
    assert.deepEqual(row.get(REQUEST_IDS.second), committed);
    const restricted = { ...policy, assessment: { protected: true } };
    await service.handleTeachingMessage(owner.context, index, teacher, owner.sessionId, REQUEST_IDS.third, request, restricted);
    assert.equal(row.get(REQUEST_IDS.third)?.teaching_unrestricted, 0);
    await assert.rejects(teach(REQUEST_IDS.third), /INVALID_TEACHING_RESPONSE/);
    deleteAuthorizedLearner(db, owner.context);
    assert.equal(row.get(REQUEST_IDS.second), undefined);
    assert.equal(db.prepare('PRAGMA foreign_key_check').get(), undefined);
  }));
