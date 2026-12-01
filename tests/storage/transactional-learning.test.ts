import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { authorizeSyntheticAssessmentOutcome as authorizeExactAssessmentOutcome,
  type SyntheticAssessmentResult } from '../../education/storage/assessmentRepo';
import type { QuestionId, QuestionIssueId, StudentAnswer } from '../../shared/education/contracts.v1';
import type { AuthorizedLearnerContext } from '../../education/storage/identity';
import type { StudentDatabase } from '../../education/storage/sqlite';
import { ActivityCatalog, authorizeSyntheticActivityOutcome, getOwnedRun } from '../../education/storage/activityRepo';
import { authorizeSyntheticProgressEvent, getOwnedProgress } from '../../education/storage/progressRepo';
import { QuestionCatalog, getCurrentOwnedIssue } from '../../education/storage/questionRepo';
import { LearningService } from '../../education/storage/learningService';
import { deleteAuthorizedLearner, exportAuthorizedLearner, readAuthorizedLearner } from '../../education/storage/learnerRepo';
import { SyntheticIdentityResolver } from '../../education/storage/identity';
import { openStudentDatabase } from '../../education/storage/sqlite';
import { SYNTHETIC_STORAGE_SECRET } from '../../fixtures/education/storage.synthetic';
import { ANSWER_REQUEST, ACTIVITY_REQUEST, CHOICE_ANSWER, REQUEST_IDS, SYNTHETIC_LEDGER,
  alternateSyntheticIndex, syntheticActivityCatalog, syntheticQuestionCatalog,
  withSyntheticLearningDatabase } from '../../fixtures/education/learning-services.synthetic';

function authorizeSyntheticAssessmentOutcome(db: StudentDatabase, context: AuthorizedLearnerContext,
  catalog: QuestionCatalog, sessionId: string, questionId: QuestionId, answer: StudentAnswer,
  result: SyntheticAssessmentResult, nowMs: number) {
  const issueId = getCurrentOwnedIssue(db, context, sessionId, questionId, nowMs).issueId as QuestionIssueId;
  return authorizeExactAssessmentOutcome(db, context, catalog, sessionId, questionId, answer,
    result, nowMs, issueId);
}

test('question issuance is owned, objective-bound, unique while outstanding, and expiry-aware', async () =>
  withSyntheticLearningDatabase(({ db, learners, index }) => {
    let now = 1_500;
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => now);
    const catalog = syntheticQuestionCatalog(index);
    const one = learners[0]; const two = learners[1];
    const delivery = service.issueAuthorizedQuestion(one.context, catalog,
      one.sessionId, 'demo:question:lamp-choice', 2_000);
    assert.equal(delivery.answerKind, 'choice');
    assert.equal('issueId' in delivery, false);
    assert.equal('answerKey' in delivery, false);
    assert.equal(getCurrentOwnedIssue(db, one.context, one.sessionId, delivery.questionId, now).state, 'issued');
    assert.throws(() => service.issueAuthorizedQuestion(one.context, catalog,
      one.sessionId, delivery.questionId, 2_000), /ISSUE_OUTSTANDING/);
    assert.throws(() => getCurrentOwnedIssue(db, two.context, one.sessionId, delivery.questionId, now), /ISSUE_NOT_FOUND/);
    assert.throws(() => service.issueAuthorizedQuestion(two.context, catalog,
      one.sessionId, delivery.questionId, 2_000));
    const sameTopicOtherObjective = new QuestionCatalog(index, [{
      subjectId: 'demo:subject:science', assessmentRuleVersion: 'synthetic-1',
      delivery: { questionId: 'demo:question:other-objective', objectiveId: 'demo:objective:describe-turning',
        prompt: 'Describe the other fictional objective.', answerKind: 'text' },
    }]);
    assert.throws(() => service.issueAuthorizedQuestion(one.context, sameTopicOtherObjective,
      one.sessionId, 'demo:question:other-objective', 2_000), /INVALID_QUESTION/);
    assert.equal(service.issueAuthorizedQuestion(one.context, sameTopicOtherObjective,
      one.topicWideSessionId, 'demo:question:other-objective', 2_000).objectiveId,
      'demo:objective:describe-turning');
    assert.throws(() => service.issueAuthorizedQuestion(one.context, catalog,
      one.sessionId, 'demo:question:card-order', 2_000));
    now = 3_500;
    assert.throws(() => getCurrentOwnedIssue(db, one.context, one.sessionId, delivery.questionId, now), /ISSUE_NOT_FOUND/);
    assert.equal(service.issueAuthorizedQuestion(one.context, catalog,
      one.sessionId, delivery.questionId, 2_000).questionId, delivery.questionId);
    assert.throws(() => service.issueAuthorizedQuestion(one.context,
      syntheticQuestionCatalog(alternateSyntheticIndex()), one.sessionId, 'demo:question:lamp-text', 2_000),
    /INVALID_QUESTION/);
    now = 21_000;
    assert.throws(() => service.issueAuthorizedQuestion(one.context, catalog,
      one.sessionId, 'demo:question:lamp-text', 2_000), /SESSION_NOT_ACTIVE/);
  }));

test('question delivery rejects extra scoring material and unsupported answer shapes', async () =>
  withSyntheticLearningDatabase(({ db, learners, index }) => {
    const source = syntheticQuestionCatalog(index).get('demo:question:lamp-choice');
    assert.throws(() => new QuestionCatalog(index, [{ ...source,
      delivery: { ...source.delivery, answerKey: 'marked-side' } as unknown as typeof source.delivery }]), /INVALID_QUESTION/);
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    const catalog = syntheticQuestionCatalog(index);
    service.issueAuthorizedQuestion(learners[0].context, catalog,
      learners[0].sessionId, 'demo:question:lamp-choice', 5_000);
    const answer = { kind: 'choice' as const, optionId: 'unknown-option' };
    assert.throws(() => authorizeSyntheticAssessmentOutcome(db, learners[0].context,
      catalog, learners[0].sessionId, 'demo:question:lamp-choice', answer,
      { correct: false, feedbackCode: 'synthetic', feedback: 'Try again.' }, 1_500), /INVALID_OUTCOME/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM assessment_attempts').get()?.n, 0);
  }));

test('backend-authorized assessment persists only outcome metadata and replays without another revision', async () =>
  withSyntheticLearningDatabase(({ db, learners, index }) => {
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    const one = learners[0]; const catalog = syntheticQuestionCatalog(index);
    service.issueAuthorizedQuestion(one.context, catalog, one.sessionId, ANSWER_REQUEST.questionId, 5_000);
    const progress = authorizeSyntheticProgressEvent(db, one.context, {
      sessionId: one.sessionId, subjectId: 'demo:subject:science',
      objectiveId: 'demo:objective:describe-light', nextState: 'practiced',
      expectedRevision: 0, occurredAtMs: 1_500 });
    const outcome = authorizeSyntheticAssessmentOutcome(db, one.context, catalog, one.sessionId, ANSWER_REQUEST.questionId,
      CHOICE_ANSWER, { correct: true, feedbackCode: 'synthetic-correct',
        feedback: 'Good work in the fictional model.', progressEvent: progress }, 1_500);
    const first = service.recordValidatedAnswer(one.context, catalog, one.sessionId, ANSWER_REQUEST, outcome);
    assert.equal(first.correct, true);
    assert.equal(first.progressRevision, 1);
    assert.deepEqual(service.recordValidatedAnswer(one.context, catalog, one.sessionId,
      ANSWER_REQUEST, outcome), first);
    assert.equal(getOwnedProgress(db, one.context, index.digest).revision, 1);
    assert.equal(db.prepare('SELECT count(*) AS n FROM assessment_attempts').get()?.n, 1);
    assert.equal(db.prepare('SELECT state FROM question_issues').get()?.state, 'answered');
    assert.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM assessment_attempts').get()),
      /marked-side|fictional observation|optionId/);
    assert.throws(() => service.recordValidatedAnswer(one.context, catalog, one.sessionId,
      { ...ANSWER_REQUEST, clientRequestId: REQUEST_IDS.second }, outcome), /INVALID_OUTCOME/);
    assert.throws(() => service.recordValidatedAnswer(one.context, catalog, one.sessionId,
      { ...ANSWER_REQUEST, answer: { kind: 'choice', optionId: 'far-side' } }, outcome), /CONFLICT/);
  }));

test('answer kind, rule version, issue lifetime and unissued outcomes fail closed', async () =>
  withSyntheticLearningDatabase(({ db, learners, index }) => {
    let now = 1_500;
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => now);
    const one = learners[0]; const catalog = syntheticQuestionCatalog(index);
    service.issueAuthorizedQuestion(one.context, catalog, one.sessionId, ANSWER_REQUEST.questionId, 500);
    const wrongKind = { kind: 'text' as const, text: 'fictional observation' };
    assert.throws(() => authorizeSyntheticAssessmentOutcome(db, one.context, catalog, one.sessionId,
      ANSWER_REQUEST.questionId, wrongKind,
      { correct: false, feedbackCode: 'synthetic-incorrect', feedback: 'Try again.' }, 1_500), /INVALID_OUTCOME/);
    const fakeOutcome = { correct: true, feedbackCode: 'synthetic', feedback: 'fake' } as ReturnType<typeof authorizeSyntheticAssessmentOutcome>;
    assert.throws(() => service.recordValidatedAnswer(one.context, catalog, one.sessionId,
      ANSWER_REQUEST, fakeOutcome), /INVALID_OUTCOME/);
    const validOutcome = authorizeSyntheticAssessmentOutcome(db, one.context, catalog, one.sessionId,
      ANSWER_REQUEST.questionId, CHOICE_ANSWER, { correct: true, feedbackCode: 'synthetic', feedback: 'Good.' }, 1_500);
    const changedRule = new QuestionCatalog(index, [{ subjectId: 'demo:subject:science',
      assessmentRuleVersion: 'synthetic-2', delivery: catalog.get(ANSWER_REQUEST.questionId).delivery }]);
    assert.throws(() => service.recordValidatedAnswer(one.context, changedRule,
      one.sessionId, ANSWER_REQUEST, validOutcome), /ANSWER_KIND_MISMATCH/);
    now = 2_000;
    assert.throws(() => service.recordValidatedAnswer(one.context, catalog,
      one.sessionId, ANSWER_REQUEST, validOutcome), /INVALID_OUTCOME/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM assessment_attempts').get()?.n, 0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM idempotency_ledger').get()?.n, 0);
  }));

test('text and arrangement answer kinds use the same protected attempt path', async () =>
  withSyntheticLearningDatabase(({ db, learners, index }) => {
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    const catalog = syntheticQuestionCatalog(index);
    const inputs = [
      { learner: learners[0], questionId: 'demo:question:lamp-text' as const,
        answer: { kind: 'text' as const, text: 'fictional observation' },
        sessionId: learners[0].topicWideSessionId },
      { learner: learners[1], questionId: 'demo:question:card-order' as const,
        answer: { kind: 'arrangement' as const, itemIds: ['card-a', 'card-b'] },
        sessionId: learners[1].sessionId },
    ];
    for (const input of inputs) {
      service.issueAuthorizedQuestion(input.learner.context, catalog, input.sessionId, input.questionId, 5_000);
      const outcome = authorizeSyntheticAssessmentOutcome(db, input.learner.context,
        catalog, input.sessionId, input.questionId, input.answer,
        { correct: false, feedbackCode: 'synthetic-attempt', feedback: 'Keep practicing.' }, 1_500);
      const response = service.recordValidatedAnswer(input.learner.context, catalog, input.sessionId,
        { questionId: input.questionId, answer: input.answer, clientRequestId: REQUEST_IDS.third }, outcome);
      assert.equal(response.correct, false);
      assert.equal(response.progressRevision, 0);
    }
    assert.equal(db.prepare('SELECT count(*) AS n FROM assessment_attempts').get()?.n, 2);
  }));

test('an outcome cannot credit another owned session in the same curriculum', async () =>
  withSyntheticLearningDatabase(({ db, learners, index }) => {
    const one = learners[0]; const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    const questions = syntheticQuestionCatalog(index);
    service.issueAuthorizedQuestion(one.context, questions, one.sessionId, ANSWER_REQUEST.questionId, 5_000);
    const foreignSessionProgress = authorizeSyntheticProgressEvent(db, one.context, {
      sessionId: one.topicWideSessionId, subjectId: 'demo:subject:science',
      objectiveId: 'demo:objective:describe-light', nextState: 'practiced',
      expectedRevision: 0, occurredAtMs: 1_500 });
    const assessment = authorizeSyntheticAssessmentOutcome(db, one.context, questions, one.sessionId, ANSWER_REQUEST.questionId,
      CHOICE_ANSWER, { correct: true, feedbackCode: 'synthetic', feedback: 'Good.',
        progressEvent: foreignSessionProgress }, 1_500);
    assert.throws(() => service.recordValidatedAnswer(one.context, questions,
      one.sessionId, ANSWER_REQUEST, assessment), /INVALID_OUTCOME/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM assessment_attempts').get()?.n, 0);
    assert.equal(db.prepare('SELECT state FROM question_issues').get()?.state, 'issued');
    const activities = syntheticActivityCatalog(index);
    const run = service.startAuthorizedActivity(one.context, activities, one.sessionId, 'demo:activity:lamp-marks');
    const completion = authorizeSyntheticActivityOutcome(db, one.context, activities, run.activityRunId, ACTIVITY_REQUEST,
      { completion: 'complete', feedback: 'Done.', remainingQuestionIds: [],
        score: { earned: 1, possible: 1 }, progressEvent: foreignSessionProgress }, 1_500);
    assert.throws(() => service.recordActivityCompletion(one.context, activities,
      run.activityRunId, ACTIVITY_REQUEST, completion), /INVALID_OUTCOME/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM activity_completions').get()?.n, 0);
    assert.equal(getOwnedProgress(db, one.context, index.digest).revision, 0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM idempotency_ledger').get()?.n, 0);
  }));

test('assessment outcome binds one issue; a later issue needs a fresh policy decision', async () =>
  withSyntheticLearningDatabase(({ db, learners, index }) => {
    let now = 1_500;
    const one = learners[0]; const catalog = syntheticQuestionCatalog(index);
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => now);
    service.issueAuthorizedQuestion(one.context, catalog, one.sessionId, ANSWER_REQUEST.questionId, 500);
    const firstIssue = getCurrentOwnedIssue(db, one.context, one.sessionId, ANSWER_REQUEST.questionId, now).issueId;
    const oldOutcome = authorizeSyntheticAssessmentOutcome(db, one.context, catalog, one.sessionId,
      ANSWER_REQUEST.questionId, CHOICE_ANSWER, { correct: true, feedbackCode: 'synthetic', feedback: 'Old.' }, now);
    now = 2_000;
    service.issueAuthorizedQuestion(one.context, catalog, one.sessionId, ANSWER_REQUEST.questionId, 5_000);
    assert.notEqual(getCurrentOwnedIssue(db, one.context, one.sessionId, ANSWER_REQUEST.questionId, now).issueId, firstIssue);
    assert.throws(() => service.recordValidatedAnswer(one.context, catalog, one.sessionId,
      ANSWER_REQUEST, oldOutcome), /INVALID_OUTCOME/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM assessment_attempts').get()?.n, 0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM idempotency_ledger').get()?.n, 0);
    assert.equal(getOwnedProgress(db, one.context, index.digest).revision, 0);
    const fresh = authorizeSyntheticAssessmentOutcome(db, one.context, catalog, one.sessionId,
      ANSWER_REQUEST.questionId, CHOICE_ANSWER, { correct: true, feedbackCode: 'synthetic', feedback: 'Fresh.' }, now);
    const accepted = service.recordValidatedAnswer(one.context, catalog, one.sessionId, ANSWER_REQUEST, fresh);
    assert.throws(() => service.recordValidatedAnswer(one.context, catalog, one.sessionId,
      ANSWER_REQUEST, oldOutcome), /CONFLICT/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM assessment_attempts').get()?.n, 1);
  }));

test('assessment outcome rejects cross-session, changed rule, changed curriculum and mutated answer', async () =>
  withSyntheticLearningDatabase(({ db, learners, index }) => {
    const one = learners[0]; const catalog = syntheticQuestionCatalog(index);
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    service.issueAuthorizedQuestion(one.context, catalog, one.sessionId, ANSWER_REQUEST.questionId, 5_000);
    service.issueAuthorizedQuestion(one.context, catalog, one.topicWideSessionId, ANSWER_REQUEST.questionId, 5_000);
    const outcome = authorizeSyntheticAssessmentOutcome(db, one.context, catalog, one.sessionId,
      ANSWER_REQUEST.questionId, CHOICE_ANSWER, { correct: true, feedbackCode: 'synthetic', feedback: 'Good.' }, 1_500);
    assert.throws(() => service.recordValidatedAnswer(one.context, catalog, one.topicWideSessionId,
      ANSWER_REQUEST, outcome), /INVALID_OUTCOME/);
    const changedRule = new QuestionCatalog(index, [{ ...catalog.get(ANSWER_REQUEST.questionId),
      assessmentRuleVersion: 'synthetic-2' }]);
    assert.throws(() => authorizeSyntheticAssessmentOutcome(db, one.context, changedRule, one.sessionId,
      ANSWER_REQUEST.questionId, CHOICE_ANSWER, { correct: true, feedbackCode: 'synthetic', feedback: 'Good.' }, 1_500),
    /INVALID_OUTCOME/);
    assert.throws(() => authorizeSyntheticAssessmentOutcome(db, one.context,
      syntheticQuestionCatalog(alternateSyntheticIndex()), one.sessionId,
      ANSWER_REQUEST.questionId, CHOICE_ANSWER,
      { correct: true, feedbackCode: 'synthetic', feedback: 'Good.' }, 1_500));
    const arrangement = syntheticQuestionCatalog(index); const two = learners[1];
    service.issueAuthorizedQuestion(two.context, arrangement, two.sessionId, 'demo:question:card-order', 5_000);
    const answer = { kind: 'arrangement' as const, itemIds: ['card-a', 'card-b'] };
    const arrangementOutcome = authorizeSyntheticAssessmentOutcome(db, two.context, arrangement, two.sessionId,
      'demo:question:card-order', answer,
      { correct: true, feedbackCode: 'synthetic', feedback: 'Good.' }, 1_500);
    answer.itemIds.reverse();
    assert.throws(() => service.recordValidatedAnswer(two.context, arrangement, two.sessionId,
      { questionId: 'demo:question:card-order', answer, clientRequestId: REQUEST_IDS.third }, arrangementOutcome),
    /INVALID_OUTCOME/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM assessment_attempts').get()?.n, 0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM idempotency_ledger').get()?.n, 0);
    assert.equal(getOwnedProgress(db, one.context, index.digest).revision, 0);
  }));

test('assessment outcome cannot move to another learner or reopened database instance', async () =>
  withSyntheticLearningDatabase(({ db, dir, learners, index }) => {
    const one = learners[0]; const catalog = syntheticQuestionCatalog(index);
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    service.issueAuthorizedQuestion(one.context, catalog, one.sessionId, ANSWER_REQUEST.questionId, 5_000);
    const outcome = authorizeSyntheticAssessmentOutcome(db, one.context, catalog, one.sessionId,
      ANSWER_REQUEST.questionId, CHOICE_ANSWER, { correct: true, feedbackCode: 'synthetic', feedback: 'Good.' }, 1_500);
    assert.throws(() => service.recordValidatedAnswer(learners[1].context, catalog, one.sessionId,
      ANSWER_REQUEST, outcome), /INVALID_OUTCOME/);
    db.close();
    const reopened = openStudentDatabase({ studentDataDir: dir });
    try {
      const context = new SyntheticIdentityResolver(reopened,
        { bindingKey: one.bindingKey, secret: SYNTHETIC_STORAGE_SECRET }).resolve();
      assert.throws(() => new LearningService(reopened, SYNTHETIC_LEDGER, () => 1_500)
        .recordValidatedAnswer(context, catalog, one.sessionId, ANSWER_REQUEST, outcome), /INVALID_OUTCOME/);
      assert.equal(reopened.prepare('SELECT count(*) AS n FROM assessment_attempts').get()?.n, 0);
    } finally { reopened.close(); }
  }));

test('activity completion is backend-scored, one-time and learner-owned; incomplete stays unscored', async () =>
  withSyntheticLearningDatabase(({ db, learners, index }) => {
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    const catalog = syntheticActivityCatalog(index); const one = learners[0]; const two = learners[1];
    const started = service.startAuthorizedActivity(one.context, catalog,
      one.sessionId, 'demo:activity:lamp-marks');
    assert.equal(started.state, 'active');
    assert.equal('serverRuleId' in started, false);
    assert.throws(() => getOwnedRun(db, two.context, started.activityRunId), /RUN_NOT_FOUND/);
    const progress = authorizeSyntheticProgressEvent(db, one.context, {
      sessionId: one.sessionId, subjectId: 'demo:subject:science',
      objectiveId: 'demo:objective:describe-light', nextState: 'practiced',
      expectedRevision: 0, occurredAtMs: 1_500 });
    const outcome = authorizeSyntheticActivityOutcome(db, one.context, catalog, started.activityRunId, ACTIVITY_REQUEST,
      { completion: 'complete', feedback: 'Fictional activity complete.', remainingQuestionIds: [],
        score: { earned: 1, possible: 1 }, progressEvent: progress }, 1_500);
    const completed = service.recordActivityCompletion(one.context, catalog,
      started.activityRunId, ACTIVITY_REQUEST, outcome);
    assert.equal(completed.state, 'completed');
    assert.deepEqual(completed.score, { earned: 1, possible: 1 });
    assert.deepEqual(service.recordActivityCompletion(one.context, catalog,
      started.activityRunId, ACTIVITY_REQUEST, outcome), completed);
    assert.equal(getOwnedProgress(db, one.context, index.digest).revision, 1);
    assert.equal(db.prepare('SELECT count(*) AS n FROM activity_completions').get()?.n, 1);
    assert.throws(() => service.recordActivityCompletion(one.context, catalog,
      started.activityRunId, { ...ACTIVITY_REQUEST, clientRequestId: REQUEST_IDS.third }, outcome),
    /ACTIVITY_ALREADY_COMPLETED/);
    assert.throws(() => service.recordActivityCompletion(two.context, catalog,
      started.activityRunId, ACTIVITY_REQUEST, outcome), /RESOURCE_NOT_FOUND/);
    const incompleteRun = service.startAuthorizedActivity(one.context, catalog,
      one.sessionId, 'demo:activity:lamp-marks');
    const incompleteRequest = { ...ACTIVITY_REQUEST, clientRequestId: randomUUID(),
      completion: 'incomplete' as const, responses: [] };
    assert.throws(() => authorizeSyntheticActivityOutcome(db, one.context, catalog, incompleteRun.activityRunId,
      incompleteRequest, { completion: 'incomplete', feedback: 'Pause.', remainingQuestionIds: [],
        score: { earned: 0, possible: 1 } }, 1_500), /INVALID_OUTCOME/);
    assert.throws(() => authorizeSyntheticActivityOutcome(db, one.context, catalog, incompleteRun.activityRunId,
      ACTIVITY_REQUEST, { completion: 'complete', feedback: 'Invalid.', remainingQuestionIds: [],
        score: { earned: 2, possible: 1 } }, 1_500), /INVALID_OUTCOME/);
    const incompleteOutcome = authorizeSyntheticActivityOutcome(db, one.context,
      catalog, incompleteRun.activityRunId, incompleteRequest,
      { completion: 'incomplete', feedback: 'Pause and resume later.',
        remainingQuestionIds: ['demo:question:lamp-choice'] }, 1_500);
    const incomplete = service.recordActivityCompletion(one.context, catalog,
      incompleteRun.activityRunId, incompleteRequest, incompleteOutcome);
    assert.equal(incomplete.state, 'incomplete');
    assert.equal('score' in incomplete, false);
    assert.equal(incomplete.progressRevision, 1);
    assert.equal(db.prepare('SELECT count(*) AS n FROM activity_completions').get()?.n, 1);
    const laterRequest = { ...ACTIVITY_REQUEST, clientRequestId: randomUUID() };
    assert.throws(() => authorizeSyntheticActivityOutcome(db, one.context,
      catalog, incompleteRun.activityRunId, laterRequest,
      { completion: 'complete', feedback: 'Too late.', remainingQuestionIds: [], score: { earned: 1, possible: 1 } }, 1_500),
    /RUN_NOT_ACTIVE/);
    assert.throws(() => service.recordActivityCompletion(one.context, catalog,
      incompleteRun.activityRunId, { ...ACTIVITY_REQUEST, clientRequestId: randomUUID() }, outcome), /RUN_NOT_ACTIVE|INVALID_OUTCOME/);
  }));

test('activity outcome is bound to its run and rule version', async () =>
  withSyntheticLearningDatabase(({ db, learners, index }) => {
    const one = learners[0]; const catalog = syntheticActivityCatalog(index);
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    const first = service.startAuthorizedActivity(one.context, catalog, one.sessionId, 'demo:activity:lamp-marks');
    const second = service.startAuthorizedActivity(one.context, catalog, one.topicWideSessionId, 'demo:activity:lamp-marks');
    const outcome = authorizeSyntheticActivityOutcome(db, one.context, catalog, first.activityRunId,
      ACTIVITY_REQUEST, { completion: 'complete', feedback: 'Done.', remainingQuestionIds: [],
        score: { earned: 1, possible: 1 } }, 1_500);
    assert.throws(() => service.recordActivityCompletion(one.context, catalog, second.activityRunId,
      ACTIVITY_REQUEST, outcome), /INVALID_OUTCOME/);
    const changedRule = new ActivityCatalog(index, [{ ...catalog.get('demo:activity:lamp-marks'),
      activityRuleVersion: 'synthetic-2' }], 'synthetic-test-public-only');
    assert.throws(() => authorizeSyntheticActivityOutcome(db, one.context, changedRule,
      first.activityRunId, ACTIVITY_REQUEST,
      { completion: 'complete', feedback: 'Done.', remainingQuestionIds: [], score: { earned: 1, possible: 1 } },
      1_500), /INVALID_ACTIVITY/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM activity_completions').get()?.n, 0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM idempotency_ledger').get()?.n, 0);
  }));

test('expired sessions cannot authorize assessment or activity outcomes', async () =>
  withSyntheticLearningDatabase(({ db, learners, index }) => {
    let now = 1_500;
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => now);
    const one = learners[0]; const questions = syntheticQuestionCatalog(index);
    service.issueAuthorizedQuestion(one.context, questions, one.sessionId, ANSWER_REQUEST.questionId, 20_000);
    const assessment = authorizeSyntheticAssessmentOutcome(db, one.context, questions, one.sessionId,
      ANSWER_REQUEST.questionId, CHOICE_ANSWER, { correct: true, feedbackCode: 'synthetic', feedback: 'Good.' }, 1_500);
    const activities = syntheticActivityCatalog(index);
    const run = service.startAuthorizedActivity(one.context, activities, one.sessionId, 'demo:activity:lamp-marks');
    const completion = authorizeSyntheticActivityOutcome(db, one.context, activities, run.activityRunId, ACTIVITY_REQUEST,
      { completion: 'complete', feedback: 'Done.', remainingQuestionIds: [], score: { earned: 1, possible: 1 } }, 1_500);
    now = 21_000;
    assert.throws(() => service.recordValidatedAnswer(one.context, questions,
      one.sessionId, ANSWER_REQUEST, assessment), /SESSION_NOT_ACTIVE/);
    assert.throws(() => service.recordActivityCompletion(one.context, activities,
      run.activityRunId, ACTIVITY_REQUEST, completion), /SESSION_NOT_ACTIVE/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM assessment_attempts').get()?.n, 0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM activity_completions').get()?.n, 0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM idempotency_ledger').get()?.n, 0);
  }));

test('injected failures roll back attempts, progress, issue state and ledger together', async () => {
  for (const trigger of [
    `CREATE TRIGGER synthetic_fail_attempt AFTER INSERT ON assessment_attempts
      BEGIN SELECT RAISE(ABORT, 'injected attempt failure'); END`,
    `CREATE TRIGGER synthetic_fail_progress AFTER INSERT ON objective_progress
      BEGIN SELECT RAISE(ABORT, 'injected progress failure'); END`,
    `CREATE TRIGGER synthetic_fail_ledger BEFORE UPDATE OF state ON idempotency_ledger
      WHEN NEW.state = 'completed' BEGIN SELECT RAISE(ABORT, 'injected ledger failure'); END`,
  ]) {
    await withSyntheticLearningDatabase(({ db, learners, index }) => {
      const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
      const one = learners[0]; const catalog = syntheticQuestionCatalog(index);
      service.issueAuthorizedQuestion(one.context, catalog, one.sessionId, ANSWER_REQUEST.questionId, 5_000);
      const progress = authorizeSyntheticProgressEvent(db, one.context, {
        sessionId: one.sessionId, subjectId: 'demo:subject:science',
        objectiveId: 'demo:objective:describe-light', nextState: 'in_progress',
        expectedRevision: 0, occurredAtMs: 1_500 });
      const outcome = authorizeSyntheticAssessmentOutcome(db, one.context, catalog, one.sessionId,
        ANSWER_REQUEST.questionId, CHOICE_ANSWER,
        { correct: true, feedbackCode: 'synthetic', feedback: 'Good.', progressEvent: progress }, 1_500);
      db.execTrusted(trigger);
      assert.throws(() => service.recordValidatedAnswer(one.context, catalog,
        one.sessionId, ANSWER_REQUEST, outcome));
      assert.equal(db.prepare('SELECT count(*) AS n FROM assessment_attempts').get()?.n, 0);
      assert.equal(db.prepare('SELECT count(*) AS n FROM idempotency_ledger').get()?.n, 0);
      assert.equal(db.prepare('SELECT state FROM question_issues').get()?.state, 'issued');
      assert.equal(getOwnedProgress(db, one.context, index.digest).revision, 0);
      assert.equal(getOwnedProgress(db, one.context, index.digest).objectives.length, 0);
    });
  }
});

test('activity completion and progress roll back if terminal retry recording fails', async () =>
  withSyntheticLearningDatabase(({ db, learners, index }) => {
    const one = learners[0]; const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    const catalog = syntheticActivityCatalog(index);
    const run = service.startAuthorizedActivity(one.context, catalog,
      one.sessionId, 'demo:activity:lamp-marks');
    const progress = authorizeSyntheticProgressEvent(db, one.context, {
      sessionId: one.sessionId, subjectId: 'demo:subject:science',
      objectiveId: 'demo:objective:describe-light', nextState: 'in_progress',
      expectedRevision: 0, occurredAtMs: 1_500 });
    const outcome = authorizeSyntheticActivityOutcome(db, one.context, catalog, run.activityRunId, ACTIVITY_REQUEST,
      { completion: 'complete', feedback: 'Done.', remainingQuestionIds: [],
        score: { earned: 1, possible: 1 }, progressEvent: progress }, 1_500);
    db.execTrusted(`CREATE TRIGGER fail_activity_terminal BEFORE UPDATE OF state ON idempotency_ledger
      WHEN NEW.state = 'completed' BEGIN SELECT RAISE(ABORT, 'synthetic terminal failure'); END`);
    assert.throws(() => service.recordActivityCompletion(one.context, catalog,
      run.activityRunId, ACTIVITY_REQUEST, outcome), /synthetic terminal failure/);
    assert.equal(getOwnedRun(db, one.context, run.activityRunId).state, 'active');
    assert.equal(db.prepare('SELECT count(*) AS n FROM activity_completions').get()?.n, 0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM idempotency_ledger').get()?.n, 0);
    assert.equal(getOwnedProgress(db, one.context, index.digest).revision, 0);
  }));

test('authorized export covers new records and learner deletion cascades without affecting another learner', async () =>
  withSyntheticLearningDatabase(({ db, learners, index }) => {
    const service = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    const one = learners[0]; const two = learners[1];
    const questions = syntheticQuestionCatalog(index); const activities = syntheticActivityCatalog(index);
    service.issueAuthorizedQuestion(one.context, questions, one.sessionId, ANSWER_REQUEST.questionId, 5_000);
    const assessment = authorizeSyntheticAssessmentOutcome(db, one.context, questions, one.sessionId,
      ANSWER_REQUEST.questionId, CHOICE_ANSWER, { correct: true, feedbackCode: 'synthetic', feedback: 'Good.' }, 1_500);
    service.recordValidatedAnswer(one.context, questions, one.sessionId, ANSWER_REQUEST, assessment);
    const run = service.startAuthorizedActivity(one.context, activities, one.sessionId, 'demo:activity:lamp-marks');
    const completion = authorizeSyntheticActivityOutcome(db, one.context, activities, run.activityRunId, ACTIVITY_REQUEST,
      { completion: 'complete', feedback: 'Done.', remainingQuestionIds: [], score: { earned: 1, possible: 1 } }, 1_500);
    service.recordActivityCompletion(one.context, activities, run.activityRunId, ACTIVITY_REQUEST, completion);
    const exported = exportAuthorizedLearner(db, one.context);
    assert.equal(exported.questionIssues.length, 1);
    assert.equal(exported.assessmentAttempts.length, 1);
    assert.equal(exported.activityRuns.length, 1);
    assert.equal(exported.activityCompletions.length, 1);
    assert.equal(exported.retryResults.length, 2);
    assert.doesNotMatch(JSON.stringify(exported), /principal_digest|lease_token|payload_mac|marked-side/);
    deleteAuthorizedLearner(db, one.context);
    for (const table of ['question_issues', 'assessment_attempts', 'activity_runs',
      'activity_completions', 'idempotency_ledger']) {
      assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table} WHERE learner_id = ?`)
        .get(one.learnerId)?.n, 0);
    }
    assert.equal(readAuthorizedLearner(db, two.context).learnerId, two.learnerId);
  }));
