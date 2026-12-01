import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { AssessmentCatalog } from '../../education/assessment/catalog';
import { AssessmentService } from '../../education/assessment/service';
import { LearningService } from '../../education/storage/learningService';
import { getCurrentOwnedIssue } from '../../education/storage/questionRepo';
import type { QuestionId, QuestionIssueId } from '../../shared/education/contracts.v1';
import type { StudentDatabase } from '../../education/storage/sqlite';
import type { AuthorizedLearnerContext } from '../../education/storage/identity';
import { getOwnedProgress } from '../../education/storage/progressRepo';
import { syntheticAssessmentCatalog, syntheticAssessmentDefinitions,
  SYNTHETIC_MASTERY_QUESTION_IDS } from '../../fixtures/education/assessment.synthetic';
import { alternateSyntheticIndex, SYNTHETIC_LEDGER,
  withSyntheticLearningDatabase } from '../../fixtures/education/learning-services.synthetic';

function answer(questionId: string) {
  if (questionId === 'demo:question:lamp-text') return { kind: 'text' as const, text: 'the marked side' };
  if (questionId === 'demo:question:lamp-order') return { kind: 'arrangement' as const, itemIds: ['look', 'name'] };
  return { kind: 'choice' as const, optionId: 'marked-side' };
}
function issueId(db: StudentDatabase, context: AuthorizedLearnerContext, sessionId: string,
  questionId: QuestionId): QuestionIssueId {
  return getCurrentOwnedIssue(db, context, sessionId, questionId, 1_500).issueId as QuestionIssueId;
}

test('authorized correct answer persists once, replays without regrading, and contains no raw answer', async () =>
  withSyntheticLearningDatabase(({ db, learners, index }) => {
    const one = learners[0]; const catalog = syntheticAssessmentCatalog(index);
    const learning = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    const service = new AssessmentService(db, learning, catalog);
    const delivery = service.issue(one.context, one.sessionId, 'demo:question:lamp-a', 5_000);
    assert.equal('protectedAnswer' in delivery, false);
    const request = { questionId: 'demo:question:lamp-a' as const,
      questionIssueId: issueId(db, one.context, one.sessionId, 'demo:question:lamp-a'),
      answer: answer('demo:question:lamp-a'), clientRequestId: randomUUID() };
    const first = service.submit(one.context, one.sessionId, request);
    assert.equal(first.kind, 'graded');
    if (first.kind !== 'graded') throw new Error('unexpected result');
    assert.equal(first.response.correct, true);
    assert.equal(first.response.progressRevision, 1);
    assert.deepEqual(service.submit(one.context, one.sessionId, request), first);
    assert.throws(() => service.submit(one.context, one.sessionId,
      { ...request, answer: { kind: 'choice', optionId: 'far-side' } }), /CONFLICT/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM assessment_attempts').get()?.n, 1);
    assert.equal(db.prepare('SELECT state FROM question_issues').get()?.state, 'answered');
    assert.equal(getOwnedProgress(db, one.context, index.digest).revision, 1);
    assert.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM assessment_attempts').get()),
      /marked-side|the marked side/);
  }));

test('uncertain and invalid answers leave issue, progress, attempts and ledger unchanged', async () =>
  withSyntheticLearningDatabase(({ db, learners, index }) => {
    const one = learners[0]; const service = new AssessmentService(db,
      new LearningService(db, SYNTHETIC_LEDGER, () => 1_500), syntheticAssessmentCatalog(index));
    service.issue(one.context, one.sessionId, 'demo:question:lamp-text', 5_000);
    const requestId = randomUUID();
    const uncertain = service.submit(one.context, one.sessionId, {
      questionId: 'demo:question:lamp-text', questionIssueId: issueId(db, one.context, one.sessionId, 'demo:question:lamp-text'),
      answer: { kind: 'text', text: 'a different fictional idea' },
      clientRequestId: requestId });
    assert.equal(uncertain.kind, 'unscored');
    if (uncertain.kind !== 'unscored') throw new Error('unexpected result');
    assert.equal(uncertain.status, 'uncertain');
    assert.equal(uncertain.decision.action, 'request_clarification');
    assert.equal(db.prepare('SELECT count(*) AS n FROM assessment_attempts').get()?.n, 0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM idempotency_ledger').get()?.n, 0);
    assert.equal(db.prepare('SELECT state FROM question_issues').get()?.state, 'issued');
    assert.equal(getOwnedProgress(db, one.context, index.digest).revision, 0);
    const accepted = service.submit(one.context, one.sessionId, {
      questionId: 'demo:question:lamp-text', questionIssueId: issueId(db, one.context, one.sessionId, 'demo:question:lamp-text'),
      answer: { kind: 'text', text: 'marked side' },
      clientRequestId: requestId });
    assert.equal(accepted.kind, 'graded');
    service.issue(one.context, one.sessionId, 'demo:question:lamp-a', 5_000);
    const invalid = service.submit(one.context, one.sessionId, {
      questionId: 'demo:question:lamp-a', questionIssueId: issueId(db, one.context, one.sessionId, 'demo:question:lamp-a'),
      answer: { kind: 'choice', optionId: 'unknown' },
      clientRequestId: randomUUID() });
    assert.equal(invalid.kind, 'unscored');
    assert.equal(db.prepare('SELECT count(*) AS n FROM assessment_attempts').get()?.n, 1);
    assert.equal(db.prepare('SELECT count(*) AS n FROM idempotency_ledger').get()?.n, 1);
    assert.equal(db.prepare("SELECT state FROM question_issues WHERE question_id = 'demo:question:lamp-a'").get()?.state,
      'issued');
  }));

test('Marathi and topic-wide sessions retain owned curriculum scope', async () =>
  withSyntheticLearningDatabase(({ db, learners, index }) => {
    const learning = new LearningService(db, SYNTHETIC_LEDGER, () => 1_500);
    const service = new AssessmentService(db, learning, syntheticAssessmentCatalog(index));
    const historyLearner = learners[1];
    const delivery = service.issue(historyLearner.context, historyLearner.sessionId,
      'demo:question:cards-order', 5_000);
    assert.match(delivery.prompt, /काल्पनिक/);
    const result = service.submit(historyLearner.context, historyLearner.sessionId, {
      questionId: 'demo:question:cards-order',
      questionIssueId: issueId(db, historyLearner.context, historyLearner.sessionId, 'demo:question:cards-order'),
      answer: { kind: 'arrangement', itemIds: ['before', 'after'] }, clientRequestId: randomUUID(),
    });
    assert.equal(result.kind, 'graded');
    if (result.kind === 'graded') assert.match(result.response.feedback, /छान/);
    const scienceLearner = learners[0];
    service.issue(scienceLearner.context, scienceLearner.topicWideSessionId, 'demo:question:lamp-a', 5_000);
    assert.throws(() => service.issue(scienceLearner.context, scienceLearner.sessionId,
      'demo:question:cards-order', 5_000));
    const alternate = new AssessmentService(db, learning, syntheticAssessmentCatalog(alternateSyntheticIndex()));
    assert.throws(() => alternate.issue(scienceLearner.context, scienceLearner.sessionId,
      'demo:question:lamp-a', 5_000));
  }));

test('incorrect answer is authoritative but cannot establish mastery or reveal its answer key', async () =>
  withSyntheticLearningDatabase(({ db, learners, index }) => {
    const one = learners[0]; const service = new AssessmentService(db,
      new LearningService(db, SYNTHETIC_LEDGER, () => 1_500), syntheticAssessmentCatalog(index));
    service.issue(one.context, one.sessionId, 'demo:question:lamp-a', 5_000);
    const result = service.submit(one.context, one.sessionId, {
      questionId: 'demo:question:lamp-a', questionIssueId: issueId(db, one.context, one.sessionId, 'demo:question:lamp-a'),
      answer: { kind: 'choice', optionId: 'far-side' },
      clientRequestId: randomUUID() });
    assert.equal(result.kind, 'graded');
    if (result.kind !== 'graded') throw new Error('unexpected result');
    assert.equal(result.response.correct, false);
    assert.match(result.response.feedback, /Check which side/);
    assert.doesNotMatch(JSON.stringify(result), /marked-side/);
    assert.equal(getOwnedProgress(db, one.context, index.digest).objectives[0]?.state, 'in_progress');
  }));

test('graded hint fallback delivers exact approved text and replays unchanged', async () =>
  withSyntheticLearningDatabase(({ db, learners, index }) => {
    const definitions = structuredClone(syntheticAssessmentDefinitions(index));
    const cards = definitions.find((item) => item.questionId === 'demo:question:cards-order')!;
    cards.misconceptions = [];
    delete cards.hints![0].text.mr;
    const catalog = AssessmentCatalog.synthetic(index, definitions);
    const one = learners[1];
    const service = new AssessmentService(db, new LearningService(db, SYNTHETIC_LEDGER, () => 1_500), catalog);
    service.issue(one.context, one.sessionId, cards.questionId, 5_000);
    const request = { questionId: cards.questionId,
      questionIssueId: issueId(db, one.context, one.sessionId, cards.questionId),
      answer: { kind: 'arrangement' as const, itemIds: ['after', 'before'] }, clientRequestId: randomUUID() };
    const result = service.submit(one.context, one.sessionId, request);
    assert.equal(result.kind, 'graded');
    if (result.kind !== 'graded') throw new Error('unexpected result');
    assert.equal(result.response.feedback, cards.hints![0].text.en);
    assert.equal(result.response.hintLevel, 1);
    assert.deepEqual(service.submit(one.context, one.sessionId, request), result);
    assert.doesNotMatch(JSON.stringify(result), /correctOptionId|acceptedOrders/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM assessment_attempts').get()?.n, 1);
  }));

test('an unavailable level-one hint selects safe generic feedback', async () =>
  withSyntheticLearningDatabase(({ db, learners, index }) => {
    const definitions = syntheticAssessmentDefinitions(index);
    const order = definitions.find((item) => item.questionId === 'demo:question:lamp-order')!;
    order.hints = order.hints!.filter((item) => item.level !== 1);
    const catalog = AssessmentCatalog.synthetic(index, definitions);
    const one = learners[0];
    const service = new AssessmentService(db, new LearningService(db, SYNTHETIC_LEDGER, () => 1_500), catalog);
    service.issue(one.context, one.sessionId, order.questionId, 5_000);
    const result = service.submit(one.context, one.sessionId, { questionId: order.questionId,
      questionIssueId: issueId(db, one.context, one.sessionId, order.questionId),
      answer: { kind: 'arrangement', itemIds: ['name', 'look'] }, clientRequestId: randomUUID() });
    assert.equal(result.kind, 'graded');
    if (result.kind !== 'graded') throw new Error('unexpected result');
    assert.equal(result.response.feedback, order.feedback.incorrect.en);
    assert.equal(result.response.hintLevel, undefined);
  }));

test('five distinct synthetic questions can establish provisional mastery without unlocks', async () =>
  withSyntheticLearningDatabase(({ db, learners, index }) => {
    const one = learners[0]; const service = new AssessmentService(db,
      new LearningService(db, SYNTHETIC_LEDGER, () => 1_500), syntheticAssessmentCatalog(index));
    for (const questionId of SYNTHETIC_MASTERY_QUESTION_IDS) {
      service.issue(one.context, one.sessionId, questionId, 5_000);
      const result = service.submit(one.context, one.sessionId,
        { questionId, questionIssueId: issueId(db, one.context, one.sessionId, questionId),
          answer: answer(questionId), clientRequestId: randomUUID() });
      assert.equal(result.kind, 'graded');
    }
    const progress = getOwnedProgress(db, one.context, index.digest);
    assert.equal(progress.objectives.find((item) => item.objective_id === 'demo:objective:describe-light')?.state,
      'mastered');
    assert.equal(db.prepare('SELECT count(*) AS n FROM assessment_attempts').get()?.n, 5);
    assert.equal(db.prepare('SELECT count(*) AS n FROM activity_completions').get()?.n, 0);
  }));

test('equal-timestamp retries cannot inflate mastery; a later corrected question can', async () =>
  withSyntheticLearningDatabase(({ db, learners, index }) => {
    const one = learners[0]; const service = new AssessmentService(db,
      new LearningService(db, SYNTHETIC_LEDGER, () => 1_500), syntheticAssessmentCatalog(index));
    const submit = (questionId: typeof SYNTHETIC_MASTERY_QUESTION_IDS[number], correct: boolean) => {
      service.issue(one.context, one.sessionId, questionId, 5_000);
      const wrong = questionId === 'demo:question:lamp-text'
        ? { kind: 'text' as const, text: 'far side' }
        : { kind: 'arrangement' as const, itemIds: ['name', 'look'] };
      const request = { questionId, questionIssueId: issueId(db, one.context, one.sessionId, questionId),
        answer: correct ? answer(questionId) : wrong,
        clientRequestId: randomUUID() };
      const result = service.submit(one.context, one.sessionId, request);
      assert.equal(result.kind, 'graded');
      assert.deepEqual(service.submit(one.context, one.sessionId, request), result);
    };
    for (const [i, questionId] of SYNTHETIC_MASTERY_QUESTION_IDS.entries()) submit(questionId, i < 3);
    for (let i = 0; i < 5; i++) submit(SYNTHETIC_MASTERY_QUESTION_IDS[0], true);
    const current = () => getOwnedProgress(db, one.context, index.digest);
    assert.equal(current().objectives.find((item) => item.objective_id === 'demo:objective:describe-light')?.state,
      'practiced');
    assert.equal(current().revision, 1);
    assert.equal(db.prepare('SELECT count(*) AS n FROM assessment_attempts').get()?.n, 10);
    assert.equal(db.prepare('SELECT count(*) AS n FROM assessment_attempt_order').get()?.n, 10);
    assert.equal(db.prepare('SELECT count(DISTINCT submitted_at_ms) AS n FROM assessment_attempts').get()?.n, 1);
    submit('demo:question:lamp-text', true);
    assert.equal(current().objectives.find((item) => item.objective_id === 'demo:objective:describe-light')?.state,
      'mastered');
    assert.equal(current().revision, 2);
    const ordering = db.prepare('SELECT sequence FROM assessment_attempt_order ORDER BY sequence').all();
    assert.deepEqual(ordering.map((row) => row.sequence), Array.from({ length: 11 }, (_, i) => i + 1));
    assert.equal(db.prepare('SELECT count(*) AS n FROM activity_completions').get()?.n, 0);
  }));

test('forced terminal failure rolls back attempt, issue consumption, progress and ledger', async () =>
  withSyntheticLearningDatabase(({ db, learners, index }) => {
    const one = learners[0]; const service = new AssessmentService(db,
      new LearningService(db, SYNTHETIC_LEDGER, () => 1_500), syntheticAssessmentCatalog(index));
    service.issue(one.context, one.sessionId, 'demo:question:lamp-a', 5_000);
    db.execTrusted(`CREATE TRIGGER synthetic_fail_decision BEFORE UPDATE OF state ON idempotency_ledger
      WHEN NEW.state = 'completed' BEGIN SELECT RAISE(ABORT, 'synthetic decision failure'); END`);
    assert.throws(() => service.submit(one.context, one.sessionId, {
      questionId: 'demo:question:lamp-a', questionIssueId: issueId(db, one.context, one.sessionId, 'demo:question:lamp-a'),
      answer: answer('demo:question:lamp-a'),
      clientRequestId: randomUUID() }), /synthetic decision failure/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM assessment_attempts').get()?.n, 0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM idempotency_ledger').get()?.n, 0);
    assert.equal(db.prepare('SELECT state FROM question_issues').get()?.state, 'issued');
    assert.equal(getOwnedProgress(db, one.context, index.digest).revision, 0);
  }));
