import assert from 'node:assert/strict';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { after, before, test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { createStudentServer, type StudentServer } from '../../education/studentServer';
import { openStudentDatabase, type StudentDatabase } from '../../education/storage/sqlite';

const capability = 'd'.repeat(64);
const identitySecret = 'fictional-identity-secret-for-process-test!';
const ledgerSecret = 'fictional-ledger-secret-for-process-test!!';
const bindingKey = 'fictional-process-learner';
const now = 1_000_000;
let directory: string;
let dataDir: string;
let server: StudentServer;
let origin: string;
let db: StudentDatabase;

const worker = `
import { openStudentDatabase } from './education/storage/sqlite.ts';
import { SyntheticIdentityResolver } from './education/storage/identity.ts';
import { getOrIssueQuestion, QuestionCatalog } from './education/storage/questionRepo.ts';
import { syntheticApiCatalog } from './fixtures/education/api.synthetic.ts';
const db = openStudentDatabase({ studentDataDir: process.env.MYRA_TEST_DATA_DIR, busyTimeoutMs: 5000 });
const context = new SyntheticIdentityResolver(db, { bindingKey: process.env.MYRA_TEST_BINDING,
  secret: new TextEncoder().encode(process.env.MYRA_TEST_SECRET) }).resolve();
process.stdout.write('READY\\n');
process.stdin.once('data', () => {
  try {
    const catalog = syntheticApiCatalog();
    const base = catalog.assessment.questionCatalog('en');
    const turning = { subjectId: 'demo:subject:science', assessmentRuleVersion: 'synthetic-assessment-2',
      delivery: { questionId: 'demo:question:turning-process', objectiveId: 'demo:objective:describe-turning',
        prompt: 'Which fictional model side turns toward the lamp?', answerKind: 'choice',
        options: [{ optionId: 'side-a', label: 'Side A' }, { optionId: 'side-b', label: 'Side B' }] } };
    const questions = new QuestionCatalog(catalog.index, [...base.list(), turning]);
    const result = getOrIssueQuestion(db, context, questions,
      process.env.MYRA_TEST_SESSION, process.env.MYRA_TEST_OBJECTIVE || undefined,
      'synthetic-assessment-2', 1000000, 900000);
    process.stdout.write(JSON.stringify({ kind: 'result', issueId: result.questionIssueId,
      questionId: result.questionId }) + '\\n');
  } catch (error) {
    process.stdout.write(JSON.stringify({ kind: 'error', code: error.code ?? error.message }) + '\\n');
  } finally { db.close(); }
});`;

interface WorkerResult { kind: 'result' | 'error'; issueId?: string; questionId?: string; code?: string }
function startWorker(sessionId: string, objectiveId?: string) {
  const child: ChildProcessWithoutNullStreams = spawn(process.execPath,
    ['--import', 'tsx', '--input-type=module', '-e', worker], {
      cwd: process.cwd(), env: { ...process.env, MYRA_TEST_DATA_DIR: dataDir,
        MYRA_TEST_BINDING: bindingKey, MYRA_TEST_SECRET: identitySecret,
        MYRA_TEST_SESSION: sessionId, MYRA_TEST_OBJECTIVE: objectiveId ?? '' },
    });
  const lines = createInterface({ input: child.stdout });
  let readyResolve!: () => void;
  let resultResolve!: (result: WorkerResult) => void;
  let reject!: (error: Error) => void;
  const ready = new Promise<void>((resolve, fail) => { readyResolve = resolve; reject = fail; });
  const result = new Promise<WorkerResult>((resolve) => { resultResolve = resolve; });
  let stderr = '';
  child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
  lines.on('line', (line) => {
    if (line === 'READY') readyResolve();
    else { try { resultResolve(JSON.parse(line) as WorkerResult); } catch { reject(new Error(line)); } }
  });
  child.on('error', reject);
  child.on('exit', (code) => { if (code !== 0) reject(new Error(`worker exit ${code}: ${stderr}`)); });
  return { child, ready, result };
}

async function createSession() {
  const response = await fetch(`${origin}/api/education/v1/sessions`, { method: 'POST',
    headers: { 'x-myra-student-launch': capability, 'content-type': 'application/json' },
    body: JSON.stringify({ topicId: 'demo:topic:lamp-globe-model', requestedLanguage: 'en' }) });
  assert.equal(response.status, 201);
  return (await response.json()).sessionId as string;
}

before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'myra-process-issue-'));
  dataDir = path.join(directory, 'Learn with MYRA Student');
  server = createStudentServer({ port: 0, capability, syntheticApi: { studentDataDir: dataDir,
    bindingKey, identitySecret: new TextEncoder().encode(identitySecret),
    ledgerSecret: new TextEncoder().encode(ledgerSecret),
    provisionSyntheticLearner: true, clock: () => now } });
  origin = await server.listen();
  db = openStudentDatabase({ studentDataDir: dataDir });
});
after(async () => {
  db?.close();
  if (server?.server.listening) await server.close();
  if (directory) await rm(directory, { recursive: true, force: true });
});

test('separate processes serialize competing issuance and recover the single committed issue', async () => {
  const sessionId = await createSession();
  const first = startWorker(sessionId);
  const second = startWorker(sessionId);
  await Promise.all([first.ready, second.ready]);
  db.execTrusted('BEGIN IMMEDIATE');
  try {
    first.child.stdin.end('START\\n');
    second.child.stdin.end('START\\n');
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(db.prepare('SELECT count(*) AS n FROM question_issues WHERE session_id = ?').get(sessionId)?.n, 0);
  } finally { db.execTrusted('COMMIT'); }
  const [a, b] = await Promise.all([first.result, second.result]);
  assert.equal(a.kind, 'result');
  assert.equal(b.kind, 'result');
  assert.equal(a.issueId, b.issueId);
  assert.equal(db.prepare("SELECT count(*) AS n FROM question_issues WHERE session_id = ? AND state = 'issued'")
    .get(sessionId)?.n, 1);
});

test('separate processes with different authorized objectives cannot create two outstanding issues', async () => {
  const sessionId = await createSession();
  const first = startWorker(sessionId, 'demo:objective:describe-light');
  const second = startWorker(sessionId, 'demo:objective:describe-turning');
  await Promise.all([first.ready, second.ready]);
  db.execTrusted('BEGIN IMMEDIATE');
  try {
    first.child.stdin.end('START\\n');
    second.child.stdin.end('START\\n');
    await new Promise((resolve) => setTimeout(resolve, 200));
  } finally { db.execTrusted('COMMIT'); }
  const [a, b] = await Promise.all([first.result, second.result]);
  assert.equal([a, b].filter((item) => item.kind === 'result').length, 1);
  assert.equal([a, b].filter((item) => item.kind === 'error').length, 1);
  assert.equal([a, b].find((item) => item.kind === 'error')?.code, 'ISSUE_OBJECTIVE_CONFLICT');
  assert.equal(db.prepare("SELECT count(*) AS n FROM question_issues WHERE session_id = ? AND state = 'issued'")
    .get(sessionId)?.n, 1);
});
