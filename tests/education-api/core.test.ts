import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createStudentServer, type StudentServer } from '../../education/studentServer';
import { syntheticApiCatalog } from '../../fixtures/education/api.synthetic';
import { CurriculumTeachingService } from '../../education/curriculum/teachingService';
import { TeachingEngine } from '../../education/teaching/engine';

const capability = 'a'.repeat(64);
const identitySecret = new TextEncoder().encode('fictional-identity-secret-for-api-tests!');
const ledgerSecret = new TextEncoder().encode('fictional-ledger-secret-for-api-tests!!');
let temporary: string;
let student: StudentServer;
let other: StudentServer;
let base: string;
let otherBase: string;
const auth = { 'x-myra-student-launch': capability };
const json = { ...auth, 'content-type': 'application/json' };
function post(url: string, value: unknown, origin = base) {
  return fetch(`${origin}${url}`, { method: 'POST', headers: json, body: JSON.stringify(value) });
}
before(async () => {
  temporary = await mkdtemp(path.join(tmpdir(), 'myra-api-'));
  const studentDataDir = path.join(temporary, 'Learn with MYRA Student');
  const teacher = new CurriculumTeachingService(syntheticApiCatalog().index, new TeachingEngine({
    async generate(_system, _payload, _signal, schema) {
      const required = schema?.required as string[] | undefined;
      return JSON.stringify({ explanation: 'The marked side faces the fixed lamp in this fictional model.',
        responseLanguage: 'en', ...(required?.includes('hintText') ? { hintText: 'Look at the marked side.' } : {}),
        ...(required?.includes('questionCandidateIndex') ? { questionCandidateIndex: 0 } : {}) });
    },
  }));
  student = createStudentServer({ port: 0, capability, syntheticApi: {
    studentDataDir, bindingKey: 'fictional-first', identitySecret, ledgerSecret,
    provisionSyntheticLearner: true, teacher,
  } });
  base = await student.listen();
  other = createStudentServer({ port: 0, capability, syntheticApi: {
    studentDataDir, bindingKey: 'fictional-second', identitySecret, ledgerSecret,
    provisionSyntheticLearner: true,
  } });
  otherBase = await other.listen();
});
after(async () => {
  if (student?.server.listening) await student.close();
  if (other?.server.listening) await other.close();
  if (temporary) await rm(temporary, { recursive: true, force: true });
});

test('launch, host, origin, method and path restrictions precede API handlers', async () => {
  const route = '/api/education/v1/catalog';
  assert.equal((await fetch(`${base}${route}`)).status, 401);
  assert.equal((await fetch(`${base}${route}`, { headers: { 'x-myra-student-launch': 'b'.repeat(64) } })).status, 401);
  assert.equal((await fetch(`${base}${route}`, { headers: { ...auth, origin: 'http://127.0.0.1:9' } })).status, 403);
  for (const alias of ['/API/education/v1/catalog', '/api/education/v1/catalog/',
    '/api/education/v1/%63atalog', '/api/education/v1/chapters/demo%3Achapter%3Alamp-globe']) {
    assert.equal((await fetch(`${base}${alias}`, { headers: auth })).status, 404, alias);
  }
  for (const method of ['HEAD', 'PUT', 'OPTIONS']) {
    assert.equal((await fetch(`${base}${route}`, { method, headers: auth })).status, 404, method);
  }
  assert.equal((await fetch(`${base}/api/system/shell`, { headers: auth })).status, 404);
  assert.equal((await fetch(`${base}/api/python/health`, { headers: auth })).status, 404);
});

test('every P0 method and path is launch protected and rejects implicit HEAD', async () => {
  const session = `session:${randomUUID()}`;
  const routes: Array<[string, string]> = [
    ['GET', '/api/education/v1/catalog'],
    ['GET', '/api/education/v1/chapters/demo:chapter:lamp-globe'],
    ['GET', '/api/education/v1/topics/demo:topic:lamp-globe-model'],
    ['POST', '/api/education/v1/sessions'],
    ['POST', `/api/education/v1/sessions/${session}/messages`],
    ['POST', `/api/education/v1/sessions/${session}/teaching`],
    ['GET', `/api/education/v1/sessions/${session}/questions`],
    ['POST', `/api/education/v1/sessions/${session}/answers`],
  ];
  for (const [method, route] of routes) {
    assert.equal((await fetch(`${base}${route}`, { method })).status, 401, `${method} ${route}`);
    assert.equal((await fetch(`${base}${route}`, { method: 'HEAD', headers: auth })).status, 404, `HEAD ${route}`);
  }
});

test('synthetic catalog and public projections exclude private assessment material', async () => {
  const catalog = await fetch(`${base}/api/education/v1/catalog?language=mr`, { headers: auth });
  assert.equal(catalog.status, 200);
  const data = await catalog.json();
  assert.equal(data.subjects.length, 2);
  assert.match(data.subjects[0].label, /Synthetic/);
  const chapter = await fetch(`${base}/api/education/v1/chapters/demo:chapter:lamp-globe`, { headers: auth });
  assert.equal(chapter.status, 200);
  assert.equal((await chapter.json()).topics[0].topicId, 'demo:topic:lamp-globe-model');
  const topic = await fetch(`${base}/api/education/v1/topics/demo:topic:lamp-globe-model`, { headers: auth });
  assert.equal(topic.status, 200);
  const topicBody = await topic.json();
  assert.equal(topicBody.references.length, 0);
  assert.equal(JSON.stringify(topicBody).includes('correctOptionId'), false);
  assert.equal((await fetch(`${base}/api/education/v1/catalog?language=xx`, { headers: auth })).status, 400);
  assert.equal((await fetch(`${base}/api/education/v1/catalog?language=en&language=mr`, { headers: auth })).status, 400);
});

test('owned sessions, exact issue and graded idempotent replay', async () => {
  const created = await post('/api/education/v1/sessions', {
    topicId: 'demo:topic:lamp-globe-model', requestedLanguage: 'en',
  });
  assert.equal(created.status, 201);
  const session = await created.json();
  assert.match(session.sessionId, /^session:/);
  assert.equal((await fetch(`${otherBase}/api/education/v1/sessions/${session.sessionId}/questions`, { headers: auth })).status, 404);
  const q = await fetch(`${base}/api/education/v1/sessions/${session.sessionId}/questions`, { headers: auth });
  assert.equal(q.status, 200);
  const question = await q.json();
  assert.match(question.questionIssueId, /^issue:/);
  assert.equal(JSON.stringify(question).includes('correctOptionId'), false);
  assert.equal((await post(`/api/education/v1/sessions/${session.sessionId}/answers`, {
    questionId: question.questionId, questionIssueId: question.questionIssueId,
    answer: { kind: 'choice', optionId: 'marked-side' },
    clientRequestId: randomUUID(),
  }, otherBase)).status, 404);
  const recovered = await fetch(`${base}/api/education/v1/sessions/${session.sessionId}/questions`, { headers: auth });
  assert.equal(recovered.status, 200);
  assert.deepEqual(await recovered.json(), question);
  const answer = { questionId: question.questionId, questionIssueId: question.questionIssueId,
    answer: { kind: 'choice', optionId: 'marked-side' },
    clientRequestId: randomUUID() };
  const first = await post(`/api/education/v1/sessions/${session.sessionId}/answers`, answer);
  assert.equal(first.status, 200);
  const firstBody = await first.json();
  assert.equal(firstBody.correct, true);
  const replay = await post(`/api/education/v1/sessions/${session.sessionId}/answers`, answer);
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), firstBody);
  const conflict = await post(`/api/education/v1/sessions/${session.sessionId}/answers`, {
    ...answer, answer: { kind: 'choice', optionId: 'far-side' },
  });
  assert.equal(conflict.status, 409);
  const next = await fetch(`${base}/api/education/v1/sessions/${session.sessionId}/questions`, { headers: auth });
  assert.equal(next.status, 200);
  const nextQuestion = await next.json();
  const incorrect = await post(`/api/education/v1/sessions/${session.sessionId}/answers`, {
    questionId: nextQuestion.questionId, questionIssueId: nextQuestion.questionIssueId,
    answer: { kind: 'choice', optionId: 'far-side' },
    clientRequestId: randomUUID(),
  });
  assert.equal(incorrect.status, 200);
  assert.equal((await incorrect.json()).correct, false);
});

test('invalid development configuration fails before serving requests', () => {
  assert.throws(() => createStudentServer({ port: 0, capability, syntheticApi: {
    studentDataDir: path.join(temporary, 'wrong-directory'), bindingKey: 'fictional',
    identitySecret, ledgerSecret,
  } }));
});

test('controlled shutdown cancels an in-flight teaching request', async () => {
  let entered!: () => void;
  const started = new Promise<void>((resolve) => { entered = resolve; });
  const teacher = new CurriculumTeachingService(syntheticApiCatalog().index, new TeachingEngine({
    async generate(_system, _payload, signal) {
      entered();
      return new Promise<string>((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new Error('cancelled')), { once: true });
      });
    },
  }));
  const shutdownServer = createStudentServer({ port: 0, capability, syntheticApi: {
    studentDataDir: path.join(temporary, 'Learn with MYRA Student'),
    bindingKey: 'fictional-shutdown', identitySecret, ledgerSecret,
    provisionSyntheticLearner: true, teacher,
  } });
  const shutdownBase = await shutdownServer.listen();
  let closed: Promise<void> | undefined;
  try {
    const created = await post('/api/education/v1/sessions', {
      topicId: 'demo:topic:lamp-globe-model', requestedLanguage: 'en',
    }, shutdownBase);
    const session = await created.json();
    const pending = post(`/api/education/v1/sessions/${session.sessionId}/messages`, {
      message: 'Explain the model.', clientRequestId: randomUUID(),
    }, shutdownBase);
    await started;
    closed = shutdownServer.close();
    const response = await pending;
    assert.equal(response.status, 504);
    await closed;
    assert.equal(shutdownServer.server.listening, false);
  } finally {
    if (closed) await closed;
    else if (shutdownServer.server.listening) await shutdownServer.close();
  }
});

test('malformed bodies, unknown fields and unsupported content type are rejected', async () => {
  const route = '/api/education/v1/sessions';
  assert.equal((await post(route, { topicId: 'demo:topic:lamp-globe-model', requestedLanguage: 'en', learnerId: 'other' })).status, 400);
  assert.equal((await fetch(`${base}${route}`, { method: 'POST', headers: json, body: '{' })).status, 400);
  assert.equal((await fetch(`${base}${route}`, { method: 'POST', headers: auth, body: '{}' })).status, 415);
  assert.equal((await fetch(`${base}${route}`, { method: 'POST', headers: json, body: JSON.stringify({ padding: 'x'.repeat(9000) }) })).status, 413);
});

test('teaching uses protected service and explicit hint preserves approved wording', async () => {
  const created = await post('/api/education/v1/sessions', {
    topicId: 'demo:topic:lamp-globe-model', requestedLanguage: 'en',
  });
  const session = await created.json();
  const prefix = `/api/education/v1/sessions/${session.sessionId}`;
  const explicit = await post(`${prefix}/teaching`, {
    conceptId: 'demo:concept:lit-side', intent: 'hint', hintLevel: 1,
  });
  assert.equal(explicit.status, 200);
  const hint = await explicit.json();
  assert.equal(hint.hint.text, 'Look at which marked side faces the fixed lamp.');
  assert.equal(hint.hint.level, 1);
  assert.equal(hint.verifiedRefs.length, 0);
  const unavailableHint = await post(`${prefix}/teaching`, {
    conceptId: 'demo:concept:turning-model', intent: 'hint', hintLevel: 2,
  });
  assert.equal(unavailableHint.status, 503);
  assert.equal((await unavailableHint.json()).error.code, 'CONTENT_UNAVAILABLE');
  assert.equal((await post(`${prefix}/teaching`, {
    conceptId: 'demo:concept:card-order', intent: 'explain',
  })).status, 404);
  for (const [requestedLanguage, expectedLanguage, expectedFallback, expectedText] of [
    ['mr', 'mr', false, 'स्थिर दिव्याकडे कोणती खूण आहे ते पाहा.'],
    ['mixed', 'en', true, 'Look at which marked side faces the fixed lamp.'],
  ] as const) {
    const localizedSession = await post('/api/education/v1/sessions', {
      topicId: 'demo:topic:lamp-globe-model', requestedLanguage,
    });
    const localizedId = (await localizedSession.json()).sessionId;
    const localizedHint = await post(`/api/education/v1/sessions/${localizedId}/teaching`, {
      conceptId: 'demo:concept:lit-side', intent: 'hint', hintLevel: 1,
    });
    assert.equal(localizedHint.status, 200);
    const localized = await localizedHint.json();
    assert.equal(localized.hint.text, expectedText);
    assert.equal(localized.responseLanguage, expectedLanguage);
    assert.equal(localized.languageFallback, expectedFallback);
  }
  const message = { message: 'Explain the fictional model.', clientRequestId: randomUUID() };
  const first = await post(`${prefix}/messages`, message);
  assert.equal(first.status, 200);
  const firstBody = await first.json();
  assert.equal(firstBody.sessionId, session.sessionId);
  const replay = await post(`${prefix}/messages`, message);
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), firstBody);
  const q = await fetch(`${base}${prefix}/questions`, { headers: auth });
  assert.equal(q.status, 200);
  const blockedReplay = await post(`${prefix}/messages`, message);
  assert.equal(blockedReplay.status, 409);
  const protectedHint = await post(`${prefix}/teaching`, {
    conceptId: 'demo:concept:lit-side', intent: 'hint', hintLevel: 1,
  });
  assert.equal(protectedHint.status, 200);
  const safe = await protectedHint.json();
  assert.equal(safe.state, 'uncertain');
  assert.notEqual(safe.explanation, hint.hint.text);
});

test('invalid and uncertain answers leave the issued question available', async () => {
  const created = await post('/api/education/v1/sessions', {
    topicId: 'demo:topic:lamp-globe-model', requestedLanguage: 'en',
  });
  const session = await created.json();
  const prefix = `/api/education/v1/sessions/${session.sessionId}`;
  for (let index = 0; index < 4; index++) {
    const issued = await fetch(`${base}${prefix}/questions`, { headers: auth });
    assert.equal(issued.status, 200);
    const question = await issued.json();
    const response = question.answerKind === 'arrangement'
      ? { kind: 'arrangement', itemIds: question.arrangementItems.map((item: { itemId: string }) => item.itemId) }
      : { kind: 'choice', optionId: 'marked-side' };
    const graded = await post(`${prefix}/answers`, { questionId: question.questionId,
      questionIssueId: question.questionIssueId, answer: response, clientRequestId: randomUUID() });
    assert.equal(graded.status, 200);
  }
  const issued = await fetch(`${base}${prefix}/questions`, { headers: auth });
  assert.equal(issued.status, 200);
  const question = await issued.json();
  assert.equal(question.answerKind, 'text');
  const uncertain = await post(`${prefix}/answers`, { questionId: question.questionId,
    questionIssueId: question.questionIssueId,
    answer: { kind: 'text', text: 'fictional unrelated wording' }, clientRequestId: randomUUID() });
  assert.equal(uncertain.status, 422);
  assert.equal((await uncertain.json()).error.code, 'CONTENT_UNAVAILABLE');
  const afterUncertain = await fetch(`${base}${prefix}/questions`, { headers: auth });
  assert.equal(afterUncertain.status, 200);
  assert.deepEqual(await afterUncertain.json(), question);
  const invalid = await post(`${prefix}/answers`, { questionId: question.questionId,
    questionIssueId: question.questionIssueId,
    answer: { kind: 'choice', optionId: 'marked-side' }, clientRequestId: randomUUID() });
  assert.equal(invalid.status, 400);
  const afterInvalid = await fetch(`${base}${prefix}/questions`, { headers: auth });
  assert.equal(afterInvalid.status, 200);
  assert.deepEqual(await afterInvalid.json(), question);
});
