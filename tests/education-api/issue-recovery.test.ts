import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createStudentServer, type StudentServer } from '../../education/studentServer';
import { openStudentDatabase, type StudentDatabase } from '../../education/storage/sqlite';
import { SyntheticIdentityResolver } from '../../education/storage/identity';
import { QuestionCatalog, getOrIssueQuestion } from '../../education/storage/questionRepo';
import { reserveInTransaction, finishInTransaction } from '../../education/storage/idempotencyRepo';
import { writeTransaction } from '../../education/storage/transaction';
import { isSubmitAnswerResponse } from '../../education/storage/assessmentRepo';
import { syntheticApiCatalog } from '../../fixtures/education/api.synthetic';
import type { QuestionIssueId } from '../../shared/education/contracts.v1';

const capability = 'c'.repeat(64);
const identitySecret = new TextEncoder().encode('fictional-identity-secret-for-issue-tests!');
const ledgerSecret = new TextEncoder().encode('fictional-ledger-secret-for-issue-tests!!');
const bindingKey = 'fictional-issue-learner';
let now = 1_000_000;
let directory: string;
let server: StudentServer;
let origin: string;
let db: StudentDatabase;
const auth = { 'x-myra-student-launch': capability };
function post(route: string, body: unknown) {
  return fetch(`${origin}${route}`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify(body) });
}
async function session() {
  const response = await post('/api/education/v1/sessions', {
    topicId: 'demo:topic:lamp-globe-model', requestedLanguage: 'en',
  });
  assert.equal(response.status, 201);
  return (await response.json()).sessionId as string;
}
before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'myra-issue-'));
  const studentDataDir = path.join(directory, 'Learn with MYRA Student');
  server = createStudentServer({ port: 0, capability, syntheticApi: {
    studentDataDir, bindingKey, identitySecret, ledgerSecret, provisionSyntheticLearner: true, clock: () => now,
  } });
  origin = await server.listen();
  db = openStudentDatabase({ studentDataDir });
});
after(async () => {
  db?.close();
  if (server?.server.listening) await server.close();
  if (directory) await rm(directory, { recursive: true, force: true });
});

test('lost GET, refresh and objective conflict recover one unchanged issue', async () => {
  const id = await session();
  const route = `/api/education/v1/sessions/${id}/questions`;
  const first = await fetch(`${origin}${route}`, { headers: auth });
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('cache-control'), 'no-store');
  const question = await first.json();
  assert.match(question.questionIssueId, /^issue:/);
  assert.equal(JSON.stringify(question).includes('correctOptionId'), false);
  const expiry = db.prepare('SELECT expires_at_ms FROM question_issues WHERE issue_id = ?')
    .get(question.questionIssueId)?.expires_at_ms;
  const recovered = await fetch(`${origin}${route}`, { headers: auth });
  assert.equal(recovered.status, 200);
  assert.deepEqual(await recovered.json(), question);
  const conflict = await fetch(`${origin}${route}?objectiveId=demo:objective:describe-turning`, { headers: auth });
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).error.code, 'BUSY');
  const refreshed = await fetch(`${origin}${route}`, { headers: auth });
  assert.deepEqual(await refreshed.json(), question);
  assert.equal(db.prepare('SELECT count(*) AS n FROM question_issues WHERE session_id = ?').get(id)?.n, 1);
  assert.equal(db.prepare('SELECT expires_at_ms FROM question_issues WHERE issue_id = ?')
    .get(question.questionIssueId)?.expires_at_ms, expiry);
  now = Number(expiry);
  const afterExpiry = await fetch(`${origin}${route}`, { headers: auth });
  assert.equal(afterExpiry.status, 200);
  const nextQuestion = await afterExpiry.json();
  assert.notEqual(nextQuestion.questionIssueId, question.questionIssueId);
  assert.equal(db.prepare('SELECT state FROM question_issues WHERE issue_id = ?')
    .get(question.questionIssueId)?.state, 'expired');
  const stale = await post(`/api/education/v1/sessions/${id}/answers`, { questionId: question.questionId,
    questionIssueId: question.questionIssueId, answer: { kind: 'choice', optionId: 'marked-side' },
    clientRequestId: randomUUID() });
  assert.equal(stale.status, 404);
  assert.equal(db.prepare('SELECT state FROM question_issues WHERE issue_id = ?')
    .get(nextQuestion.questionIssueId)?.state, 'issued');
});

test('stale issue cannot grade a newer issue of the same question; committed replay remains exact', async () => {
  now += 1_000;
  const id = await session();
  const catalog = syntheticApiCatalog();
  const context = new SyntheticIdentityResolver(db, { bindingKey, secret: identitySecret }).resolve();
  const onlyQuestion = new QuestionCatalog(catalog.index, [{ subjectId: 'demo:subject:science',
    assessmentRuleVersion: 'synthetic-assessment-2',
    delivery: catalog.assessment.publicQuestion('demo:question:lamp-a', 'en') }]);
  const issue = () => getOrIssueQuestion(db, context, onlyQuestion, id,
    'demo:objective:describe-light', 'synthetic-assessment-2', now, 5_000);
  const a = issue();
  const route = `/api/education/v1/sessions/${id}/answers`;
  const original = { questionId: a.questionId, questionIssueId: a.questionIssueId,
    answer: { kind: 'choice', optionId: 'marked-side' }, clientRequestId: randomUUID() };
  const first = await post(route, original);
  assert.equal(first.status, 200);
  const firstResult = await first.json();
  const b = issue();
  assert.equal(b.questionId, a.questionId);
  assert.notEqual(b.questionIssueId, a.questionIssueId);
  const replay = await post(route, original);
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), firstResult);
  assert.equal((await post(route, { ...original, questionIssueId: b.questionIssueId })).status, 409);
  assert.equal((await post(route, { ...original, answer: { kind: 'choice', optionId: 'far-side' } })).status, 409);
  const stale = await post(route, { ...original, clientRequestId: randomUUID() });
  assert.equal(stale.status, 404);
  assert.equal(db.prepare('SELECT count(*) AS n FROM assessment_attempts WHERE session_id = ?').get(id)?.n, 1);
  assert.equal(db.prepare('SELECT state FROM question_issues WHERE issue_id = ?').get(b.questionIssueId)?.state, 'issued');
  const validB = await post(route, { ...original, questionIssueId: b.questionIssueId,
    clientRequestId: randomUUID() });
  assert.equal(validB.status, 200);
  assert.equal(db.prepare('SELECT count(*) AS n FROM assessment_attempts WHERE session_id = ?').get(id)?.n, 2);
});

test('missing, malformed and cross-session issue identities fail closed', async () => {
  now += 1_000;
  const id = await session();
  const otherId = await session();
  const q = await fetch(`${origin}/api/education/v1/sessions/${id}/questions`, { headers: auth });
  const question = await q.json();
  const route = `/api/education/v1/sessions/${id}/answers`;
  const request = { questionId: question.questionId, questionIssueId: question.questionIssueId,
    answer: { kind: 'choice', optionId: 'marked-side' }, clientRequestId: randomUUID() };
  assert.equal((await post(route, { ...request, questionIssueId: undefined })).status, 400);
  assert.equal((await post(route, { ...request, questionIssueId: 'issue:bad' })).status, 400);
  assert.equal((await post(`/api/education/v1/sessions/${otherId}/answers`, request)).status, 404);
  assert.equal((await post(route, { ...request, questionId: 'demo:question:lamp-b' })).status, 404);
  assert.equal(db.prepare('SELECT count(*) AS n FROM assessment_attempts WHERE session_id = ?').get(id)?.n, 0);
});

test('inconsistent stored citation to an assessment definition fails closed', async () => {
  now += 1_000;
  const id = await session();
  const route = `/api/education/v1/sessions/${id}/questions`;
  const first = await fetch(`${origin}${route}`, { headers: auth });
  const question = await first.json();
  assert.throws(() => db.prepare("UPDATE question_issues SET assessment_rule_version='bad' WHERE issue_id=?")
    .run(question.questionIssueId));
  // Simulate a pre-existing damaged row on this disposable database, then restore the guard.
  const guard = db.prepare("SELECT sql FROM sqlite_schema WHERE name='evidence_issue_update'").get()!;
  db.execTrusted('DROP TRIGGER evidence_issue_update');
  db.prepare('UPDATE question_issues SET assessment_rule_version = ? WHERE issue_id = ?')
    .run('incompatible-rule', question.questionIssueId);
  db.execTrusted(String(guard.sql));
  const recovered = await fetch(`${origin}${route}`, { headers: auth });
  assert.equal(recovered.status, 503);
  assert.equal(db.prepare('SELECT count(*) AS n FROM question_issues WHERE session_id = ?').get(id)?.n, 1);
});

test('pre-amendment synthetic ledger digest conflicts without deletion or regrading', async () => {
  now += 1_000;
  const id = await session();
  const q = await fetch(`${origin}/api/education/v1/sessions/${id}/questions`, { headers: auth });
  const question = await q.json();
  const context = new SyntheticIdentityResolver(db, { bindingKey, secret: identitySecret }).resolve();
  const requestId = randomUUID();
  const key = { operation: 'assessment_answer' as const, resourceId: id, clientRequestId: requestId };
  const legacy = { questionId: question.questionId, answer: { kind: 'choice', optionId: 'marked-side' } };
  const ledger = { secret: ledgerSecret, retryWindowMs: 60_000, leaseMs: 30_000, maxResponseBytes: 32_768 };
  writeTransaction(db, () => {
    const reserved = reserveInTransaction(db, context, ledger, key, legacy, now, isSubmitAnswerResponse);
    assert.equal(reserved.kind, 'reserved');
    if (reserved.kind !== 'reserved') return;
    finishInTransaction(db, context, ledger, key, reserved.leaseToken, now, 200,
      { questionId: question.questionId, correct: true, feedback: 'Fictional legacy result.', progressRevision: 0 },
      isSubmitAnswerResponse);
  });
  const response = await post(`/api/education/v1/sessions/${id}/answers`, {
    ...legacy, questionIssueId: question.questionIssueId as QuestionIssueId, clientRequestId: requestId,
  });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'IDEMPOTENCY_CONFLICT');
  assert.equal(db.prepare('SELECT count(*) AS n FROM assessment_attempts WHERE session_id = ?').get(id)?.n, 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM idempotency_ledger WHERE resource_id = ?').get(id)?.n, 1);
});
