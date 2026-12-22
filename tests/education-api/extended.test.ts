import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createStudentServer, type StudentServer } from '../../education/studentServer';
import { openStudentDatabase, type StudentDatabase } from '../../education/storage/sqlite';
import { SyntheticIdentityResolver } from '../../education/storage/identity';
import { getOwnedProgress } from '../../education/storage/progressRepo';
import { syntheticApiCatalog } from '../../fixtures/education/api.synthetic';
import { syntheticAssetManifests, syntheticActivityDefinitions } from '../../fixtures/education/extended-api.synthetic';
import { AssetCatalog } from '../../education/assets/catalog';
import { selectAsset } from '../../education/assets/select';
import { EducationalActivityCatalog } from '../../education/activities/catalog';

const capability = 'e'.repeat(64);
const auth = { 'x-myra-student-launch': capability };
const identitySecret = new TextEncoder().encode('fictional-extended-identity-secret-1234');
const ledgerSecret = new TextEncoder().encode('fictional-extended-ledger-secret-12345');
const bindingKey = 'fictional-extended-learner';
let directory: string;
let dataDir: string;
let server: StudentServer;
let origin: string;
let otherServer: StudentServer;
let otherOrigin: string;
let db: StudentDatabase;
let now = 1_000_000;
function post(route: string, body: unknown, headers: Record<string, string> = {}) {
  return fetch(`${origin}${route}`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body) });
}
async function session(topicId = 'demo:topic:lamp-globe-model') {
  const response = await post('/api/education/v1/sessions', { topicId, requestedLanguage: 'en' });
  assert.equal(response.status, 201);
  return (await response.json()).sessionId as string;
}
async function start(sessionId: string, activityId = 'demo:activity:lamp-practice') {
  return post('/api/education/v1/activities/start', { sessionId, activityId });
}
const answers = [
  { questionId: 'demo:question:lamp-a', answer: { kind: 'choice', optionId: 'marked-side' } },
  { questionId: 'demo:question:lamp-text', answer: { kind: 'text', text: 'marked side' } },
  { questionId: 'demo:question:lamp-order', answer: { kind: 'arrangement', itemIds: ['look', 'name'] } },
];
before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'myra-extended-'));
  dataDir = path.join(directory, 'Learn with MYRA Student');
  server = createStudentServer({ port: 0, capability, syntheticApi: { studentDataDir: dataDir,
    bindingKey, identitySecret, ledgerSecret, provisionSyntheticLearner: true, clock: () => now } });
  origin = await server.listen();
  otherServer = createStudentServer({ port: 0, capability, syntheticApi: { studentDataDir: dataDir,
    bindingKey: 'fictional-extended-other', identitySecret, ledgerSecret,
    provisionSyntheticLearner: true, clock: () => now } });
  otherOrigin = await otherServer.listen();
  db = openStudentDatabase({ studentDataDir: dataDir });
});
after(async () => {
  db?.close();
  if (server?.server.listening) await server.close();
  if (otherServer?.server.listening) await otherServer.close();
  if (directory) await rm(directory, { recursive: true, force: true });
});

test('synthetic assets validate strictly and selection is deterministic with honest fallback', () => {
  const index = syntheticApiCatalog().index;
  const fixtures = syntheticAssetManifests();
  const catalog = new AssetCatalog(index, fixtures);
  assert.equal(selectAsset(catalog, { topicId: 'demo:topic:lamp-globe-model', requestedLanguage: 'mr',
    purpose: 'explain', conceptId: 'demo:concept:lit-side' }).reason, 'matched');
  assert.deepEqual(selectAsset(catalog, { topicId: 'demo:topic:event-cards-order', requestedLanguage: 'mr',
    purpose: 'review' }), { assetId: 'demo:asset:cards-image', selectedLanguage: 'en',
    languageFallback: true, reason: 'fallback' });
  assert.equal(selectAsset(catalog, { topicId: 'demo:topic:lamp-globe-model', requestedLanguage: 'en',
    purpose: 'hint', conceptId: 'demo:concept:turning-model' }).reason, 'none');
  assert.throws(() => new AssetCatalog(index, [...fixtures, fixtures[0]]), /INVALID_ASSET/);
  for (const changed of [
    { ...fixtures[0], topicIds: ['demo:topic:event-cards-order'] },
    { ...fixtures[0], renditions: [{ ...fixtures[0].renditions[0], registryKey: 'https://example.invalid/a' }] },
    { ...fixtures[0], renditions: [{ ...fixtures[0].renditions[0], mediaType: 'text/html' }] },
    { ...fixtures[0], staticFallbackAssetId: 'demo:asset:draft-image' },
    { ...fixtures[0], license: { ...fixtures[0].license, evidenceKind: 'documented_rights' } },
  ]) assert.throws(() => new AssetCatalog(index, [changed as typeof fixtures[0]]), /INVALID_ASSET/);
});

test('asset endpoint returns only selected metadata and enforces launch and validation', async () => {
  const route = '/api/education/v1/assets/select';
  const body = { topicId: 'demo:topic:event-cards-order', requestedLanguage: 'mr', purpose: 'review' };
  const result = await post(route, body);
  assert.equal(result.status, 200);
  assert.ok(db.prepare("SELECT 1 FROM instruction_exposures WHERE objective_key='*' AND family_key='unknown'").get());
  assert.deepEqual(await result.json(), { assetId: 'demo:asset:cards-image', selectedLanguage: 'en',
    languageFallback: true, reason: 'fallback' });
  assert.equal((await fetch(`${origin}${route}`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body) })).status, 401);
  assert.equal((await post(route, { ...body, registryKey: 'synthetic.cards.en' })).status, 400);
  assert.equal((await post(route, body, { origin: 'http://127.0.0.1:9' })).status, 403);
  assert.equal((await fetch(`${origin}${route}`, { headers: auth })).status, 404);
  assert.equal((await fetch(`${origin}/api/education/v1/ASSETS/select`, { method: 'POST', headers: auth })).status, 404);
});

test('activity catalog binds protected scoring definitions and rejects invalid composition', () => {
  const source = syntheticApiCatalog();
  const definitions = syntheticActivityDefinitions(source.index, source.assessment);
  const catalog = new EducationalActivityCatalog(source.index, source.assessment, definitions);
  const publicQuestion = catalog.forLanguage('en').get('demo:activity:lamp-practice').questions[0];
  assert.equal('protectedAnswer' in publicQuestion, false);
  for (const changed of [
    { ...definitions[0], questionIds: [] },
    { ...definitions[0], questionIds: ['demo:question:lamp-a', 'demo:question:lamp-a'] },
    { ...definitions[0], curriculum: { ...definitions[0].curriculum, digest: 'a'.repeat(64) } },
    { ...definitions[0], game: { ...definitions[0].game, serverRuleId: 'wrong' } },
  ]) assert.throws(() => new EducationalActivityCatalog(source.index, source.assessment,
    [changed as typeof definitions[0]]), /INVALID_ACTIVITY/);
});

test('repeated activity start recovers one active run without changing lifecycle', async () => {
  const id = await session();
  const first = await start(id);
  assert.equal(first.status, 200);
  const run = await first.json();
  assert.equal(run.questions.length, 3);
  assert.ok(db.prepare("SELECT 1 FROM instruction_exposures WHERE objective_key='demo:objective:describe-light' AND family_key='demo:exposure:facing'").get());
  assert.equal(db.prepare('SELECT count(*) n FROM assessment_attempts WHERE session_id=?').get(id)?.n,0);
  assert.equal(JSON.stringify(run).includes('protectedAnswer'), false);
  assert.equal(JSON.stringify(run).includes('v1:'), false);
  const initial = db.prepare('SELECT started_at_ms, updated_at_ms FROM activity_runs WHERE run_id = ?').get(run.activityRunId);
  now += 1_000;
  const repeated = await start(id);
  assert.deepEqual(await repeated.json(), run);
  assert.deepEqual(db.prepare('SELECT started_at_ms, updated_at_ms FROM activity_runs WHERE run_id = ?')
    .get(run.activityRunId), initial);
  assert.equal(db.prepare("SELECT count(*) AS n FROM activity_runs WHERE session_id = ? AND state = 'active'").get(id)?.n, 1);
  assert.equal((await start(id, 'demo:activity:cards-practice')).status, 503);
  assert.equal((await start(`session:${randomUUID()}`)).status, 400);
});

test('complete scores deterministically, replays exactly, and never advances mastery', async () => {
  now += 1_000;
  const id = await session();
  const run = await (await start(id)).json();
  const route = `/api/education/v1/activities/${run.activityRunId}/complete`;
  const request = { clientRequestId: randomUUID(), completion: 'complete', responses: answers };
  const first = await post(route, request);
  assert.equal(first.status, 200);
  const result = await first.json();
  assert.deepEqual(result.score, { earned: 3, possible: 3 });
  assert.equal(result.progressRevision, 0);
  assert.deepEqual(await (await post(route, request)).json(), result);
  assert.equal((await post(route, { ...request, responses: [...answers].reverse() })).status, 409);
  assert.equal((await post(route, { ...request, clientRequestId: randomUUID() })).status, 409);
  assert.equal(db.prepare('SELECT count(*) AS n FROM activity_completions WHERE run_id = ?').get(run.activityRunId)?.n, 1);
  assert.equal(db.prepare('SELECT revision FROM learner_revisions LIMIT 1').get()?.revision, 0);
  const next = await start(id);
  assert.notEqual((await next.json()).activityRunId, run.activityRunId);
});

test('uncertain and invalid completion roll back; incomplete run has no score or unlock', async () => {
  now += 1_000;
  const id = await session();
  const run = await (await start(id)).json();
  const route = `/api/education/v1/activities/${run.activityRunId}/complete`;
  const uncertain = { clientRequestId: randomUUID(), completion: 'complete', responses: [
    answers[0], { questionId: 'demo:question:lamp-text', answer: { kind: 'text', text: 'unrelated wording' } }, answers[2]] };
  assert.equal((await post(route, uncertain)).status, 422);
  assert.equal((await post(route, { ...uncertain, responses: [answers[0], answers[0]] })).status, 400);
  assert.equal((await post(route, { ...uncertain, score: { earned: 3, possible: 3 } })).status, 400);
  assert.equal(db.prepare('SELECT state FROM activity_runs WHERE run_id = ?').get(run.activityRunId)?.state, 'active');
  assert.equal(db.prepare('SELECT count(*) AS n FROM activity_completions WHERE run_id = ?').get(run.activityRunId)?.n, 0);
  const incomplete = await post(route, { clientRequestId: randomUUID(), completion: 'incomplete',
    responses: [answers[0]] });
  assert.equal(incomplete.status, 200);
  const result = await incomplete.json();
  assert.equal(result.state, 'incomplete');
  assert.equal('score' in result, false);
  assert.deepEqual(result.remainingQuestionIds, ['demo:question:lamp-text', 'demo:question:lamp-order']);
  assert.equal(db.prepare('SELECT count(*) AS n FROM activity_completions WHERE run_id = ?').get(run.activityRunId)?.n, 0);
});

test('progress is read only, subject scoped, and excludes other curriculum rows', async () => {
  const beforeCount = db.prepare('SELECT count(*) AS n FROM objective_progress').get()?.n;
  const response = await fetch(`${origin}/api/education/v1/progress`, { headers: auth });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const value = await response.json();
  assert.deepEqual(value.unlockedActivityIds, []);
  assert.deepEqual(value.objectives, []);
  assert.equal(db.prepare('SELECT count(*) AS n FROM objective_progress').get()?.n, beforeCount);
  assert.equal((await fetch(`${origin}/api/education/v1/progress?subjectId=demo:subject:unknown`,
    { headers: auth })).status, 404);
  assert.equal((await fetch(`${origin}/api/education/v1/progress?learnerId=fictional`,
    { headers: auth })).status, 400);
  assert.equal((await fetch(`${origin}/api/education/v1/progress`, { method: 'HEAD', headers: auth })).status, 404);
});

test('progress reflects one committed assessment in the current curriculum and stays read only', async () => {
  now += 1_000;
  const id = await session();
  const question = await (await fetch(`${origin}/api/education/v1/sessions/${id}/questions`,
    { headers: auth })).json();
  const graded = await post(`/api/education/v1/sessions/${id}/answers`, {
    questionId: question.questionId, questionIssueId: question.questionIssueId,
    answer: { kind: 'choice', optionId: 'marked-side' }, clientRequestId: randomUUID(),
  });
  assert.equal(graded.status, 200);
  const revision = (await graded.json()).progressRevision;
  const science = await fetch(`${origin}/api/education/v1/progress?subjectId=demo:subject:science`, { headers: auth });
  assert.equal(science.status, 200);
  const scienceBody = await science.json();
  assert.equal(scienceBody.revision, revision);
  assert.deepEqual(scienceBody.objectives, [
    { objectiveId: 'demo:objective:describe-light', state: 'practiced' },
  ]);
  assert.deepEqual(scienceBody.unlockedActivityIds, []);
  const historyBody = await (await fetch(`${origin}/api/education/v1/progress?subjectId=demo:subject:history`,
    { headers: auth })).json();
  assert.equal(historyBody.revision, revision);
  assert.deepEqual(historyBody.objectives, []);
  assert.equal(db.prepare('SELECT count(*) AS n FROM objective_progress').get()?.n, 1);
  const other = await (await fetch(`${otherOrigin}/api/education/v1/progress`, { headers: auth })).json();
  assert.deepEqual(other.objectives, []);
  assert.equal(other.revision, 0);
});

test('a progress read snapshot cannot mix revision and rows from a concurrent assessment', async () => {
  now += 1_000;
  const id = await session('demo:topic:event-cards-order');
  const question = await (await fetch(`${origin}/api/education/v1/sessions/${id}/questions`,
    { headers: auth })).json();
  const context = new SyntheticIdentityResolver(db, { bindingKey, secret: identitySecret }).resolve();
  const digest = syntheticApiCatalog().index.digest;
  db.execTrusted('BEGIN');
  let previous: ReturnType<typeof getOwnedProgress>;
  try {
    previous = getOwnedProgress(db, context, digest);
    const graded = await post(`/api/education/v1/sessions/${id}/answers`, {
      questionId: question.questionId, questionIssueId: question.questionIssueId,
      answer: { kind: 'arrangement', itemIds: ['before', 'after'] }, clientRequestId: randomUUID(),
    });
    assert.equal(graded.status, 200);
    assert.deepEqual(getOwnedProgress(db, context, digest), previous);
  } finally { db.execTrusted('COMMIT'); }
  const current = getOwnedProgress(db, context, digest);
  assert.equal(current.revision, previous.revision + 1);
  assert.equal(current.objectives.length, previous.objectives.length + 1);
});

test('activity completion rejects wrong learner, malformed answers, and client authority fields', async () => {
  now += 1_000;
  const id = await session();
  const run = await (await start(id)).json();
  const route = `/api/education/v1/activities/${run.activityRunId}/complete`;
  const request = { clientRequestId: randomUUID(), completion: 'complete', responses: answers };
  assert.equal((await fetch(`${otherOrigin}${route}`, { method: 'POST',
    headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify(request) })).status, 404);
  for (const altered of [
    { ...request, responses: answers.slice(0, 2) },
    { ...request, responses: [...answers, answers[0]] },
    { ...request, responses: [{ questionId: 'demo:question:lamp-b', answer: answers[0].answer },
      ...answers.slice(1)] },
    { ...request, responses: [{ questionId: answers[0].questionId,
      answer: { kind: 'text', text: 'marked side' } }, ...answers.slice(1)] },
    { ...request, responses: [{ questionId: answers[0].questionId,
      answer: { kind: 'choice', optionId: 'marked-side' }, correct: true }, ...answers.slice(1)] },
    { ...request, score: { earned: 3, possible: 3 } },
  ]) assert.equal((await post(route, altered)).status, 400);
  assert.equal(db.prepare('SELECT state FROM activity_runs WHERE run_id = ?').get(run.activityRunId)?.state, 'active');
  assert.equal(db.prepare('SELECT count(*) AS n FROM activity_completions WHERE run_id = ?').get(run.activityRunId)?.n, 0);
});

test('mixed results use backend score and forced ledger failure rolls back completion', async () => {
  now += 1_000;
  const id = await session();
  const run = await (await start(id)).json();
  const route = `/api/education/v1/activities/${run.activityRunId}/complete`;
  const request = { clientRequestId: randomUUID(), completion: 'complete', responses: [
    { questionId: answers[0].questionId, answer: { kind: 'choice', optionId: 'far-side' } },
    answers[1], answers[2]] };
  db.execTrusted(`CREATE TRIGGER synthetic_extended_fail BEFORE UPDATE OF state ON idempotency_ledger
    WHEN NEW.state = 'completed' BEGIN SELECT RAISE(ABORT, 'synthetic terminal failure'); END`);
  try {
    assert.equal((await post(route, request)).status, 503);
    assert.equal(db.prepare('SELECT state FROM activity_runs WHERE run_id = ?').get(run.activityRunId)?.state, 'active');
    assert.equal(db.prepare('SELECT count(*) AS n FROM activity_completions WHERE run_id = ?').get(run.activityRunId)?.n, 0);
  } finally { db.execTrusted('DROP TRIGGER synthetic_extended_fail'); }
  const response = await post(route, request);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).score, { earned: 2, possible: 3 });
  const columns = Object.keys(db.prepare('SELECT * FROM activity_completions WHERE run_id = ?').get(run.activityRunId) ?? {});
  assert.equal(columns.some((name) => /answer|response|text/i.test(name)), false);
});

test('a run with a changed curriculum or rule binding cannot be recovered or completed', async () => {
  now += 1_000;
  const id = await session();
  const run = await (await start(id)).json();
  const route = `/api/education/v1/activities/${run.activityRunId}/complete`;
  const request = { clientRequestId: randomUUID(), completion: 'complete', responses: answers };
  for (const [column, replacement] of [
    ['curriculum_digest', 'a'.repeat(64)], ['activity_rule_version', 'incompatible-rule'],
  ] as const) {
    const original = db.prepare(`SELECT ${column} AS value FROM activity_runs WHERE run_id = ?`)
      .get(run.activityRunId)?.value as string;
    db.prepare(`UPDATE activity_runs SET ${column} = ? WHERE run_id = ?`).run(replacement, run.activityRunId);
    assert.notEqual((await start(id)).status, 200);
    assert.notEqual((await post(route, request)).status, 200);
    assert.equal(db.prepare('SELECT count(*) AS n FROM activity_completions WHERE run_id = ?')
      .get(run.activityRunId)?.n, 0);
    db.prepare(`UPDATE activity_runs SET ${column} = ? WHERE run_id = ?`).run(original, run.activityRunId);
  }
});

test('all extended routes keep exact launch, method, origin, content and path restrictions', async () => {
  const paths: Array<[string, string]> = [
    ['POST', '/api/education/v1/assets/select'], ['POST', '/api/education/v1/activities/start'],
    ['POST', '/api/education/v1/activities/run:00000000-0000-4000-8000-000000000222/complete'],
    ['GET', '/api/education/v1/progress'],
  ];
  for (const [method, route] of paths) {
    assert.equal((await fetch(`${origin}${route}`, { method })).status, 401);
    assert.equal((await fetch(`${origin}${route}`, { method: 'HEAD', headers: auth })).status, 404);
    assert.equal((await fetch(`${origin}${route}/`, { method, headers: auth })).status, 404);
    assert.equal((await fetch(`${origin}${route}`, { method, headers: { ...auth,
      origin: 'http://127.0.0.1:9' } })).status, 403);
  }
  assert.equal((await post('/api/education/v1/assets/select', { topicId: 'demo:topic:lamp-globe-model',
    requestedLanguage: 'en', purpose: 'review' }, { 'x-myra-student-launch': '0'.repeat(64) })).status, 401);
  assert.equal((await fetch(`${origin}/api/education/v1/assets/select`, { method: 'POST', headers: auth,
    body: '{}' })).status, 415);
  assert.equal((await fetch(`${origin}/api/education/v1/assets/select`, { method: 'POST',
    headers: { ...auth, 'content-type': 'application/json' }, body: '{' })).status, 400);
  assert.equal((await post('/api/education/v1/assets/select', { filler: 'x'.repeat(10_000) })).status, 413);
  assert.equal((await fetch(`${origin}/api/education/v1/progress`, { headers: auth })).headers.get('cache-control'), 'no-store');
  assert.equal((await fetch(`${origin}/api/python/health`, { headers: auth })).status, 404);
});
