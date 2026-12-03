import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { after, before, test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { createStudentServer, type StudentServer } from '../../education/studentServer';
import { openStudentDatabase, type StudentDatabase } from '../../education/storage/sqlite';

const capability = 'f'.repeat(64);
const identitySecret = 'fictional-activity-process-identity-secret';
const ledgerSecret = 'fictional-activity-process-ledger-secret!!';
let directory: string;
let dataDir: string;
let server: StudentServer;
let origin: string;
let db: StudentDatabase;
const script = `
import { openStudentDatabase } from './education/storage/sqlite.ts';
import { SyntheticIdentityResolver } from './education/storage/identity.ts';
import { syntheticApiCatalog } from './fixtures/education/api.synthetic.ts';
import { syntheticAssessmentDefinitions } from './fixtures/education/assessment.synthetic.ts';
import { AssessmentCatalog } from './education/assessment/catalog.ts';
import { syntheticActivityDefinitions } from './fixtures/education/extended-api.synthetic.ts';
import { EducationalActivityCatalog } from './education/activities/catalog.ts';
import { getOrStartActivity } from './education/storage/activityRepo.ts';
const db = openStudentDatabase({ studentDataDir: process.env.MYRA_TEST_DIR, busyTimeoutMs: 5000 });
const context = new SyntheticIdentityResolver(db, { bindingKey: 'fictional-activity-process',
 secret: new TextEncoder().encode(process.env.MYRA_TEST_SECRET) }).resolve();
process.stdout.write('READY\\n');
process.stdin.once('data', () => {
 try {
  const source = syntheticApiCatalog();
  const definitions = syntheticAssessmentDefinitions(source.index);
  if (process.env.MYRA_TEST_CHANGE === '1') {
   const question = definitions.find((item) => item.questionId === 'demo:question:lamp-text');
   question.protectedAnswer.acceptedVariants.en.push('alternate fictional answer');
  }
  const assessment = AssessmentCatalog.synthetic(source.index, definitions);
  const catalog = new EducationalActivityCatalog(source.index, assessment,
   syntheticActivityDefinitions(source.index, assessment)).forLanguage('en');
  const run = getOrStartActivity(db, context, catalog, process.env.MYRA_TEST_SESSION,
   'demo:activity:lamp-practice', 1000000);
  process.stdout.write(JSON.stringify({ kind: 'result', runId: run.activityRunId }) + '\\n');
 } catch (error) { process.stdout.write(JSON.stringify({ kind: 'error', code: error.code ?? error.message }) + '\\n'); }
 finally { db.close(); }
});`;
function worker(sessionId: string, changed = false) {
  const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script],
    { cwd: process.cwd(), env: { ...process.env, MYRA_TEST_DIR: dataDir,
      MYRA_TEST_SECRET: identitySecret, MYRA_TEST_SESSION: sessionId,
      MYRA_TEST_CHANGE: changed ? '1' : '0' } });
  const lines = createInterface({ input: child.stdout });
  let readyResolve!: () => void;
  let resultResolve!: (value: { kind: string; runId?: string; code?: string }) => void;
  let fail!: (error: Error) => void;
  const ready = new Promise<void>((resolve, reject) => { readyResolve = resolve; fail = reject; });
  const result = new Promise<{ kind: string; runId?: string; code?: string }>((resolve) => { resultResolve = resolve; });
  let stderr = '';
  child.stderr.on('data', (data: Buffer) => { stderr += data.toString(); });
  lines.on('line', (line) => { if (line === 'READY') readyResolve();
    else { try { resultResolve(JSON.parse(line)); } catch { fail(new Error(line)); } } });
  child.on('error', fail);
  child.on('exit', (code) => { if (code !== 0) fail(new Error(`worker exit ${code}: ${stderr}`)); });
  return { child, ready, result };
}
before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'myra-activity-process-'));
  dataDir = path.join(directory, 'Learn with MYRA Student');
  server = createStudentServer({ port: 0, capability, syntheticApi: { studentDataDir: dataDir,
    bindingKey: 'fictional-activity-process', identitySecret: new TextEncoder().encode(identitySecret),
    ledgerSecret: new TextEncoder().encode(ledgerSecret), provisionSyntheticLearner: true,
    clock: () => 1_000_000 } });
  origin = await server.listen();
  db = openStudentDatabase({ studentDataDir: dataDir });
});
after(async () => { db?.close(); if (server?.server.listening) await server.close();
  if (directory) await rm(directory, { recursive: true, force: true }); });
async function session() {
  const response = await fetch(`${origin}/api/education/v1/sessions`, { method: 'POST',
    headers: { 'x-myra-student-launch': capability, 'content-type': 'application/json' },
    body: JSON.stringify({ topicId: 'demo:topic:lamp-globe-model', requestedLanguage: 'en' }) });
  assert.equal(response.status, 201);
  return (await response.json()).sessionId as string;
}
test('separate processes recover one activity run under a held SQLite write lock', async () => {
  const id = await session();
  const a = worker(id); const b = worker(id);
  await Promise.all([a.ready, b.ready]);
  db.execTrusted('BEGIN IMMEDIATE');
  try {
    a.child.stdin.end('START\\n'); b.child.stdin.end('START\\n');
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(db.prepare('SELECT count(*) AS n FROM activity_runs WHERE session_id = ?').get(id)?.n, 0);
  } finally { db.execTrusted('COMMIT'); }
  const [first, second] = await Promise.all([a.result, b.result]);
  assert.equal(first.kind, 'result'); assert.equal(second.kind, 'result');
  assert.equal(first.runId, second.runId);
  assert.equal(db.prepare("SELECT count(*) AS n FROM activity_runs WHERE session_id = ? AND state = 'active'")
    .get(id)?.n, 1);
});
test('historical duplicate active runs fail closed without deleting either', async () => {
  const id = await session();
  const first = await fetch(`${origin}/api/education/v1/activities/start`, { method: 'POST',
    headers: { 'x-myra-student-launch': capability, 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId: id, activityId: 'demo:activity:lamp-practice' }) });
  assert.equal(first.status, 200);
  const run = await first.json();
  const row = db.prepare('SELECT * FROM activity_runs WHERE run_id = ?').get(run.activityRunId) as {
    learner_id: string; activity_id: string; game_id: string; curriculum_digest: string;
    activity_rule_version: string; started_at_ms: number; updated_at_ms: number;
  };
  db.prepare(`INSERT INTO activity_runs(run_id, learner_id, session_id, activity_id, game_id,
    curriculum_digest, activity_rule_version, state, started_at_ms, updated_at_ms)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`).run('run:00000000-0000-4000-8000-000000000222', row.learner_id,
      id, row.activity_id, row.game_id, row.curriculum_digest, row.activity_rule_version, row.started_at_ms, row.updated_at_ms);
  const again = await fetch(`${origin}/api/education/v1/activities/start`, { method: 'POST',
    headers: { 'x-myra-student-launch': capability, 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId: id, activityId: 'demo:activity:lamp-practice' }) });
  assert.equal(again.status, 503);
  assert.equal(db.prepare("SELECT count(*) AS n FROM activity_runs WHERE session_id = ? AND state = 'active'")
    .get(id)?.n, 2);
});

test('separate process with changed protected scoring cannot recover the original run', async () => {
  const id = await session();
  const original = worker(id); await original.ready; original.child.stdin.end('START\n');
  const first = await original.result;
  assert.equal(first.kind, 'result');
  const changed = worker(id, true); await changed.ready; changed.child.stdin.end('START\n');
  const second = await changed.result;
  assert.deepEqual(second, { kind: 'error', code: 'INCONSISTENT_RUNS' });
  assert.equal(db.prepare("SELECT count(*) AS n FROM activity_runs WHERE session_id = ? AND state = 'active'")
    .get(id)?.n, 1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM activity_run_definitions WHERE run_id = ?')
    .get(first.runId)?.n, 1);
});
