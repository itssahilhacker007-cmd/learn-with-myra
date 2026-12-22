import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
import { AssessmentService } from './education/assessment/service.ts';
import { LearningService } from './education/storage/learningService.ts';
import { SYNTHETIC_LEDGER } from './fixtures/education/learning-services.synthetic.ts';
import { AssessmentCatalog } from './education/assessment/catalog.ts';
import { CurriculumIndex } from './education/curriculum/index.ts';
import { loadSyntheticPackage } from './education/curriculum/ingest.ts';
import { syntheticAssessmentDefinitions } from './fixtures/education/assessment.synthetic.ts';
import { syntheticApiCatalog } from './fixtures/education/api.synthetic.ts';
const db = openStudentDatabase({ studentDataDir: process.env.MYRA_TEST_DATA_DIR, busyTimeoutMs: 5000 });
const context = new SyntheticIdentityResolver(db, { bindingKey: process.env.MYRA_TEST_BINDING,
  secret: new TextEncoder().encode(process.env.MYRA_TEST_SECRET) }).resolve();
process.stdout.write('READY\\n');
process.stdin.once('data', () => {
  try {
    const catalog = syntheticApiCatalog();
    if (process.env.MYRA_TEST_ANSWER) {
      const svc = new AssessmentService(db,new LearningService(db,SYNTHETIC_LEDGER,()=>1000000),catalog.assessment);
      const result = svc.submit(context,process.env.MYRA_TEST_SESSION,JSON.parse(process.env.MYRA_TEST_ANSWER));
      process.stdout.write(JSON.stringify({kind:'result',result})+'\\n');
      return;
    }
    const index = new CurriculumIndex(loadSyntheticPackage(JSON.stringify(catalog.curriculum), i => {
      const defs = syntheticAssessmentDefinitions(i);
      const turning = structuredClone(defs[0]);
      turning.questionId = 'demo:question:turning-process';
      turning.objectiveId = 'demo:objective:describe-turning';
      delete turning.misconceptions;
      for (const projection of Object.values(turning.publicByLanguage)) {
        projection.questionId = turning.questionId;
        projection.objectiveId = turning.objectiveId;
      }
      return {assessment: AssessmentCatalog.synthetic(i, [...defs,turning])};
    }));
    const authority = index.instructionalCatalogs().assessment;
    const questions = new QuestionCatalog(index, ['demo:question:lamp-a','demo:question:turning-process'].map(id=>{
      const def=authority.get(id);
      return {subjectId:def.subjectId,assessmentRuleVersion:def.ruleVersion,delivery:def.publicByLanguage.en};
    }));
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
function startWorker(sessionId: string, objectiveId?: string, answer = '') {
  const child: ChildProcessWithoutNullStreams = spawn(process.execPath,
    ['--import', 'tsx', '--input-type=module', '-e', worker], {
      cwd: process.cwd(), env: { ...process.env, MYRA_TEST_DATA_DIR: dataDir,
        MYRA_TEST_BINDING: bindingKey, MYRA_TEST_SECRET: identitySecret,
        MYRA_TEST_SESSION: sessionId, MYRA_TEST_ANSWER: answer, MYRA_TEST_OBJECTIVE: objectiveId ?? '' },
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

for (const same of [true,false]) test('V6 concurrent mapped answers, identical key = '+same, async () => {
  const id = await createSession();
  const response = await fetch(origin+'/api/education/v1/sessions/'+id+'/questions',
    {headers:{'x-myra-student-launch':capability}});
  assert.equal(response.status,200);
  const {questionId,questionIssueId}=await response.json();
  const request={questionId,questionIssueId,clientRequestId:randomUUID(),answer:{kind:'choice',optionId:'far-side'}};
  const left=startWorker(id,undefined,JSON.stringify(request));
  const right=startWorker(id,undefined,JSON.stringify({...request,clientRequestId:same?request.clientRequestId:randomUUID()}));
  await Promise.all([left.ready,right.ready]);
  db.execTrusted('BEGIN IMMEDIATE');
  try {
    left.child.stdin.end('go');
    right.child.stdin.end('go');
    await new Promise(resolve=>setTimeout(resolve,150));
  } finally {db.execTrusted('COMMIT');}
  const outcomes=await Promise.all([left.result,right.result]);
  assert.equal(outcomes.filter(o=>o.kind==='result').length,same?2:1,JSON.stringify(outcomes));
  if(same) assert.deepEqual(outcomes[0],outcomes[1]);
  else assert.equal(outcomes.find(o=>o.kind==='error')?.code,'ISSUE_NOT_FOUND');
  assert.equal(db.prepare(`SELECT count(*) n FROM assessment_attempts JOIN assessment_attempt_order USING(attempt_id)
    JOIN assessment_misconception_evidence USING(attempt_id) WHERE issue_id=?`).get(questionIssueId)?.n,1);
});
