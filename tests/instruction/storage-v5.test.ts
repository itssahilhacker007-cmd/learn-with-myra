import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { applyMigrations, STORAGE_MIGRATIONS } from '../../education/storage/migrations';
import { StudentDatabase, openStudentDatabase } from '../../education/storage/sqlite';
import { writeTransaction } from '../../education/storage/transaction';
import { SyntheticIdentityResolver } from '../../education/storage/identity';
import { exportAuthorizedLearner, deleteAuthorizedLearner } from '../../education/storage/learnerRepo';
import { createLearningSession } from '../../education/storage/sessionRepo';
import { LearningService } from '../../education/storage/learningService';
import { AssessmentService } from '../../education/assessment/service';
import { AssessmentCatalog } from '../../education/assessment/catalog';
import type { BackendTeachingContext } from '../../education/curriculum/types';
import { CurriculumIndex } from '../../education/curriculum/index';
import { loadSyntheticPackage } from '../../education/curriculum/ingest';
import { authorizeSyntheticProgressEvent, applySyntheticProgressEvent, getOwnedProgress } from '../../education/storage/progressRepo';
import { assessmentProtectionSnapshot } from '../../education/storage/assessmentProtection';
import { authorizeSyntheticActivityOutcome } from '../../education/storage/activityRepo';
import { syntheticActivityCatalog, ACTIVITY_REQUEST } from '../../fixtures/education/learning-services.synthetic';
import { TurnRegistry } from '../../education/voice/turnRegistry';
import { applyInstruction } from '../../education/instruction/checkRepo';
import { failLease, reserveCommand, revalidateLease, type Environment, type InstructionRequest } from '../../education/instruction/commandRepo';
import { recoverInstruction } from '../../education/instruction/stateRepo';
import { recordExposure } from '../../education/instruction/exposureRepo';
import { withSyntheticLearningDatabase, SYNTHETIC_LEDGER as config } from '../../fixtures/education/learning-services.synthetic';
import { fictionalAuthorities, fictionalInstructionPackage } from '../../fixtures/education/instruction.synthetic';
import { syntheticAssessmentDefinitions } from '../../fixtures/education/assessment.synthetic';
import { SYNTHETIC_STORAGE_SECRET } from '../../fixtures/education/storage.synthetic';

const objective='demo:objective:describe-light';
const raw=JSON.stringify(fictionalInstructionPackage());
const indexForTest=()=>new CurriculumIndex(loadSyntheticPackage(raw,fictionalAuthorities));
const guide={type:'material',material:'demo:instruction:guide',alternate:false} as const;
const request=(kind:InstructionRequest['kind'],revision:number,step:string|null):InstructionRequest =>
  ({kind,revision,step,objective,requestId:randomUUID()});
const state=(e:Environment)=>recoverInstruction(e.db,e.owner,e.index,e.sessionId,e.now);
const run=(e:Environment,r:InstructionRequest,a:Parameters<typeof applyInstruction>[3])=>applyInstruction(e,config,r,a);
const fixture=(work:(e:Environment,dir:string,binding:string,other:string)=>void|Promise<void>)=>withSyntheticLearningDatabase(async ({db,learners,dir})=>{
  const index=indexForTest(), owner=learners[0].context;
  const session=createLearningSession(db,owner,index,{subjectId:'demo:subject:science',chapterId:'demo:chapter:lamp-globe',
    topicId:'demo:topic:lamp-globe-model',objectiveId:objective,requestedLanguage:'en'},1000,300000);
  await work({db,owner,index,sessionId:session.sessionId,now:1500},dir,learners[0].bindingKey,learners[1].learnerId);
});
function reopen(e:Environment,dir:string,bindingKey:string,index=indexForTest()):Environment {
  const db=openStudentDatabase({studentDataDir:dir});
  return {...e,index,db,owner:new SyntheticIdentityResolver(db,{bindingKey,secret:SYNTHETIC_STORAGE_SECRET}).resolve()};
}
const begin=(e:Environment)=>{const r=request('start',0,null);run(e,r,guide);return r;};
const next=(e:Environment,kind:InstructionRequest['kind'])=>{const s=state(e);return request(kind,s.revision,s.stepId);};
const issue=(e:Environment)=>run(e,next(e,'check'),{type:'issue',question:'demo:question:lamp-a'});
const assessment=(e:Environment)=>new AssessmentService(e.db,new LearningService(e.db,config,()=>e.now),fictionalAuthorities(e.index).assessment);
const policy={subjectId:'demo:subject:science',learning:{lastAnswer:'unknown',hintsUsed:0,difficulty:1},assessment:{protected:false},
  assetCandidates:[],activityCandidates:[]} as const;
function generate(e:Environment,r:InstructionRequest,teacher:Parameters<LearningService['handleInstructionTeaching']>[2],turns?:TurnRegistry,signal?:AbortSignal){
  return new LearningService(e.db,config,()=>e.now,turns).handleInstructionTeaching(e.owner,e.index,teacher,e.sessionId,r,
    {purpose:'explain',scope:'in_scope',objectiveId:objective,studentMessage:'synthetic private reply'},
    {...policy,activityCandidates:[],assetCandidates:[]},signal);
}
const teacher={async teach({backend:b}:{backend:BackendTeachingContext}){return {response:{schemaVersion:1 as const,
  sessionId:b.session.sessionId,turnId:b.turnId,topicId:b.session.topicId,requestedLanguage:b.session.requestedLanguage,
  responseLanguage:b.session.requestedLanguage,languageFallback:false,intent:'explain' as const,state:'ready' as const,
  explanation:'Synthetic model explanation.',explanationReview:'unreviewed_ai' as const,verifiedRefs:[]}};}};

test('v4 upgrade preserves residents and all four approved checksums; failed v5 rolls back',()=>{
  const db=new StudentDatabase(new DatabaseSync(':memory:'),':memory:');
  try {
    applyMigrations(db,STORAGE_MIGRATIONS.slice(0,4));
    const prior=db.prepare('SELECT * FROM schema_migrations ORDER BY version').all();
    assert.deepEqual(prior.map(r=>r.checksum),[
      '0b57114660c4ea5566902476ac047dce30aa687494c5bb3c319310e14a5c5ff6',
      '6010a2f44033b06832eb950a067cfc7cd5d1f166e2533a2ac0c8ab7ec36ec713',
      'ba5570e5cccafeeba0e32404622d33b3ed60330764b6e9c60230d363eea551f3',
      '85a485485794471e252ba8c738cd2b53eb90e3038e039e048a4d0ef343d4a828']);
    db.prepare("INSERT INTO learners VALUES ('fictional','en','active',1,1)").run();
    assert.throws(()=>applyMigrations(db,[...STORAGE_MIGRATIONS.slice(0,4),{version:5,sql:STORAGE_MIGRATIONS[4].sql+' invalid'}]),/MIGRATION_FAILED/);
    assert.equal(db.prepare('PRAGMA user_version').get()?.user_version,4);
    applyMigrations(db);
    assert.deepEqual(db.prepare('SELECT * FROM schema_migrations WHERE version<5 ORDER BY version').all(),prior);
    assert.ok(db.prepare("SELECT 1 FROM learners WHERE learner_id='fictional'").get());
    assert.equal(db.prepare('SELECT count(*) AS n FROM instruction_exposures').get()?.n,0);
    assert.equal(db.prepare('SELECT checksum FROM schema_migrations WHERE version=5').get()?.checksum,
      createHash('sha256').update('5\n'+STORAGE_MIGRATIONS[4].sql).digest('hex'));
  } finally {db.close();}
});

test('start, replay, exact revision, expiry, bounded exposure and safe export',()=>fixture((e,dir,key)=>{
  const {db}=e;const r=begin(e), first=state(e);
  assert.equal(first.revision,1);assert.deepEqual(run(e,r,guide),first.display);
  assert.throws(()=>run(e,r,{...guide,alternate:true}),/conflict/);
  assert.throws(()=>run(e,request('start',0,null),guide),/Stale/);
  assert.throws(()=>run({...e,now:e.now+60000},r,guide),/conflict/);
  const restarted=reopen(e,dir,key);
  try {assert.deepEqual(state(restarted),first);} finally {restarted.db.close();}
  writeTransaction(db,()=>recordExposure(db,e.owner.learnerId,'demo:objective:another',e.index.digest,
    Array.from({length:130},(_,i)=>'demo:exposure:f'+i),e.now));
  assert.equal(db.prepare("SELECT count(*) AS n FROM instruction_exposures WHERE objective_key='demo:objective:another'").get()?.n,129);
  assert.equal(db.prepare("SELECT count(*) AS n FROM instruction_exposures WHERE family_key='coverage_from_creation'").get()?.n,0);
  const before=db.prepare('SELECT total_changes() AS n').get()!.n;
  state(e);assert.equal(db.prepare('SELECT total_changes() AS n').get()!.n,before);
  assert.doesNotMatch(JSON.stringify(exportAuthorizedLearner(db,e.owner)),/payload_mac|lease_token|instr:|synthetic private reply/);
}));

test('terminal SQL history survives conflict algorithms, parent mutation and direct deletion; learner root cascades',()=>fixture((e,_dir,_key,other)=>{
  const {db}=e;begin(e);issue(e);db.execTrusted('PRAGMA recursive_triggers=OFF');
  for(const sql of [
    'DELETE FROM instruction_checks','DELETE FROM instruction_sessions','DELETE FROM instruction_commands','DELETE FROM instruction_exposures',
    'DELETE FROM question_issues','INSERT OR REPLACE INTO question_issues SELECT * FROM question_issues',
    'UPDATE question_issues SET expires_at_ms=expires_at_ms+1',
    'INSERT OR REPLACE INTO instruction_commands SELECT * FROM instruction_commands',
    "UPDATE OR REPLACE instruction_commands SET state='pending'",
    'INSERT INTO instruction_sessions SELECT * FROM instruction_sessions WHERE true ON CONFLICT DO UPDATE SET revision=2',
    'INSERT OR REPLACE INTO learning_sessions SELECT * FROM learning_sessions WHERE session_id IN (SELECT session_id FROM instruction_sessions)',
    'INSERT OR REPLACE INTO learners SELECT * FROM learners WHERE learner_id IN (SELECT learner_id FROM instruction_sessions)',
    'DELETE FROM learning_sessions WHERE session_id IN (SELECT session_id FROM instruction_sessions)',
    "UPDATE learning_sessions SET curriculum_content_version='other' WHERE session_id IN (SELECT session_id FROM instruction_sessions)"
  ]) assert.throws(()=>db.execTrusted(sql),undefined,sql);
  deleteAuthorizedLearner(db,e.owner);
  for(const t of ['instruction_checks','instruction_sessions','instruction_commands','instruction_exposures']) assert.equal(db.prepare('SELECT count(*) AS n FROM '+t).get()?.n,0);
  assert.ok(db.prepare('SELECT 1 FROM learners WHERE learner_id=?').get(other));
}));

test('pending takeover after reopen rejects stale owner and excludes competing reservations',()=>fixture((e,dir,key)=>{
  const r=request('start',0,null);
  const reserve=(v:Environment)=>writeTransaction(v.db,()=>reserveCommand(v,config,r,guide,false));
  const first=reserve(e);assert.ok(first.kind==='reserved');
  assert.throws(()=>run(e,request('start',0,null),guide),/BUSY/);
  const reopened=reopen(e,dir,key); reopened.now+=config.leaseMs;
  try {
    const second=reserve(reopened);assert.ok(second.kind==='reserved');
    assert.notEqual(first.lease.token,second.lease.token);
    e.now=reopened.now;
    assert.throws(()=>writeTransaction(e.db,()=>failLease(e,first.lease,true)),/Stale/);
    writeTransaction(reopened.db,()=>failLease(reopened,second.lease,true));
    assert.throws(()=>reserve(reopened),/TIMEOUT/);
    assert.equal(state(reopened).revision,0);
  } finally {reopened.db.close();}
}));

test('instruction check seals survive restart, replay precedes grading, consume only exact committed attempt',()=>fixture((e,dir,key)=>{
  begin(e);const projection=issue(e);assert.ok(projection.kind==='issue');
  const answer={questionId:projection.question.questionId,questionIssueId:projection.question.questionIssueId as `issue:${string}`,
    clientRequestId:randomUUID(),answer:{kind:'choice' as const,optionId:'marked-side'}};
  const replacement=new CurriculumIndex(loadSyntheticPackage(raw,i=>{
    const defs=syntheticAssessmentDefinitions(i);defs[0].publicByLanguage.en!.prompt='Changed fictional wording?';
    return {assessment:AssessmentCatalog.synthetic(i,defs)};
  }));
  const changed=reopen(e,dir,key,replacement);
  const alternate=new AssessmentService(changed.db,new LearningService(changed.db,config,()=>changed.now),
    AssessmentCatalog.synthetic(replacement,syntheticAssessmentDefinitions(replacement)));
  try {
    assert.throws(()=>alternate.submit(changed.owner,e.sessionId,answer),/definition changed/);
    assert.deepEqual(state(changed).display,{kind:'notice',reason:'content_unavailable'});
    const graded=assessment(e).submit(e.owner,e.sessionId,answer);assert.equal(graded.kind,'graded');
    assert.deepEqual(alternate.submit(changed.owner,e.sessionId,answer),graded);
  } finally {changed.db.close();}
  const restarted=reopen(e,dir,key);
  try {
    assert.equal(state(restarted).revision,2);
    const r=next(restarted,'continue');
    const result=run(restarted,r,{type:'consume'});
    assert.deepEqual(run(restarted,r,{type:'consume'}),result);
    assert.equal(state(restarted).revision,3);
    for (const sql of ['UPDATE assessment_attempts SET correct=1-correct','DELETE FROM assessment_attempt_order',
      'INSERT OR REPLACE INTO assessment_attempt_order SELECT * FROM assessment_attempt_order',
      'UPDATE assessment_attempt_order SET sequence=sequence+10','DELETE FROM assessment_attempts',
      "UPDATE instruction_checks SET attempt_sequence=attempt_sequence+1"]) assert.throws(()=>restarted.db.execTrusted(sql));
    deleteAuthorizedLearner(restarted.db,restarted.owner);
  } finally {restarted.db.close();}
}));

for(const boundary of ['idempotency_ledger','instruction_commands','instruction_sessions','instruction_exposures']) {
  test('rollback generated transition after '+boundary,()=>fixture(async e=>{
    begin(e);
    const event=boundary==='instruction_exposures'?'INSERT':'UPDATE';
    // The initial guiding fixture already marked its own scope unknown. Use a classified source for this probe.
    if(boundary==='instruction_exposures') {
      const p=fictionalInstructionPackage();p.instruction.materials[0].exposure=['demo:exposure:facing'];
      const idx=new CurriculumIndex(loadSyntheticPackage(JSON.stringify(p),fictionalAuthorities));
      const s=createLearningSession(e.db,e.owner,idx,{subjectId:'demo:subject:science',chapterId:'demo:chapter:lamp-globe',
        topicId:'demo:topic:lamp-globe-model',objectiveId:objective,requestedLanguage:'en'},1000,300000);
      e={...e,index:idx,sessionId:s.sessionId};begin(e);
    }
    const guard=boundary==='idempotency_ledger'||boundary==='instruction_commands'?" WHEN NEW.state='completed' ":' ';
    e.db.execTrusted(`CREATE TEMP TRIGGER injected AFTER ${event} ON ${boundary}${guard}BEGIN SELECT RAISE(ABORT,'injected'); END`);
    const turns=new TurnRegistry(()=>e.now);
    let records=0; turns.record=()=>{records++;};
    await assert.rejects(generate(e,next(e,'explain'),teacher,turns));
    assert.equal(state(e).revision,1);assert.equal(records,0);
    assert.equal(e.db.prepare("SELECT count(*) AS n FROM idempotency_ledger WHERE state='completed'").get()?.n,0);
    assert.equal(e.db.prepare("SELECT state FROM instruction_commands WHERE kind='explain'").get()?.state,'failed');
  }));
}

test('private generation is atomic, replay registers speech once, intervening cross-connection protection withholds old turn',()=>fixture(async(e,dir,key)=>{
  begin(e);const r=next(e,'explain');const turns=new TurnRegistry(()=>e.now);let registrations=0;
  turns.record=()=>{registrations++;};
  const answer=await generate(e,r,teacher,turns);
  assert.deepEqual(await generate(e,r,teacher,turns),answer);
  assert.equal(registrations,1);
  const other=reopen(e,dir,key);
  try {
    const cross=createLearningSession(other.db,other.owner,other.index,{subjectId:'demo:subject:science',chapterId:'demo:chapter:lamp-globe',
      topicId:'demo:topic:lamp-globe-model',objectiveId:objective,requestedLanguage:'en'},1000,300000);
    const during={async teach(input:{backend:BackendTeachingContext}){
      assert.equal(e.db.isTransaction,false);
      const q=assessment(other).issueOrRecover(other.owner,cross.sessionId,objective,other.now,5000);
      other.db.prepare("UPDATE question_issues SET state='expired' WHERE issue_id=?").run(q.questionIssueId);
      return teacher.teach(input);
    }};
    await assert.rejects(generate(e,next(e,'explain'),during,turns));
    assert.deepEqual(state(e).display,{kind:'notice',reason:'protected_hold'});
    assert.equal(registrations,1);
    await assert.rejects(generate(e,r,teacher,turns),/BUSY/);
  } finally {other.db.close();}
}));

test('cancellation prevents instruction progress and speech',()=>fixture(async e=>{
  begin(e);const controller=new AbortController();const turns=new TurnRegistry(()=>e.now);
  let calls=0;turns.record=()=>{calls++;};
  await assert.rejects(generate(e,next(e,'explain'),{async teach(i){controller.abort();return teacher.teach(i);}},turns,controller.signal));
  assert.equal(state(e).revision,1);assert.equal(calls,0);
}));

test('two processes contend for the same initial revision',()=>fixture(async(e,dir,binding)=>{
  const workers=Array.from({length:2},()=>fork(fileURLToPath(new URL('./contention-worker.ts',import.meta.url)),
    [dir,binding,e.sessionId],{execArgv:['--import','tsx'],stdio:['ignore','ignore','inherit','ipc']}));
  function message(worker:typeof workers[number]) {
    return new Promise<unknown>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Worker timed out')),10000);
      worker.once('message',m=>{clearTimeout(timer);resolve(m);});
      worker.once('error',reject);
    });
  }
  try {
    assert.deepEqual(await Promise.all(workers.map(message)),['ready','ready']);
    const results=workers.map(message);
    e.db.execTrusted('BEGIN IMMEDIATE');
    try {
      workers.forEach(w=>w.send('start'));
      await new Promise(resolve=>setTimeout(resolve,80));
    } finally {e.db.execTrusted('COMMIT');}
    const outcomes=await Promise.all(results);
    assert.ok(outcomes.includes('committed'));
    assert.ok(outcomes.some(m=>String(m).includes('Stale instructional step')));
    assert.equal(state(e).revision,1);
    assert.equal(e.db.prepare('SELECT count(*) AS n FROM instruction_commands').get()?.n,1);
  } finally {workers.forEach(w=>w.kill());}
}));

for(const point of ['question_issues','instruction_checks','consumption']) {
  test('atomic rollback after '+point,()=>fixture(e=>{
    begin(e);
    if(point==='consumption'){
      const made=issue(e);assert.ok(made.kind==='issue');
      assessment(e).submit(e.owner,e.sessionId,{questionId:made.question.questionId,
        questionIssueId:made.question.questionIssueId as `issue:${string}`,clientRequestId:randomUUID(),
        answer:{kind:'choice',optionId:'marked-side'}});
    }
    const before=state(e);
    e.db.execTrusted('CREATE TEMP TRIGGER fault AFTER '+(point==='consumption'?'UPDATE ON instruction_checks':'INSERT ON '+point)+
      " BEGIN SELECT RAISE(ABORT,'injected'); END");
    assert.throws(()=>point==='consumption'?run(e,next(e,'continue'),{type:'consume'}):issue(e),/injected/);
    assert.deepEqual(state(e),before);
    if(point==='consumption') assert.equal(e.db.prepare('SELECT consumed_request FROM instruction_checks').get()?.consumed_request,null);
    else assert.equal(e.db.prepare('SELECT count(*) AS n FROM question_issues').get()?.n,0);
  }));
}

test('expired owner, foreign owner and malformed step cannot recover or reserve',()=>fixture(e=>{
  begin(e);
  assert.throws(()=>state({...e,now:500000}),/SESSION_NOT_ACTIVE/);
  assert.throws(()=>state({...e,sessionId:'session:'+randomUUID()}));
  const foreignSession=e.db.prepare('SELECT session_id FROM learning_sessions WHERE learner_id<>? LIMIT 1').get(e.owner.learnerId)!;
  assert.throws(()=>state({...e,sessionId:String(foreignSession.session_id)}));
  const count=e.db.prepare('SELECT count(*) AS n FROM instruction_commands').get()?.n;
  assert.throws(()=>run(e,{...next(e,'help'),step:'step:broken'},guide));
  assert.equal(e.db.prepare('SELECT count(*) AS n FROM instruction_commands').get()?.n,count);
  // Model corruption in the disposable database; the read must independently verify command/step consistency.
  e.db.execTrusted('DROP TRIGGER instruction_session_advance');
  e.db.prepare('UPDATE instruction_sessions SET step_id=?').run('step:'+randomUUID());
  assert.throws(()=>state(e),/Invalid stored/);
}));

test('reservation budget retains replay and rejects the 257th key without eviction',()=>fixture(e=>{
  const first=begin(e);
  for(let i=1;i<256;i++){
    const r=next(e,'help');
    writeTransaction(e.db,()=>{
      const pending=reserveCommand(e,config,r,guide,false);
      assert.ok(pending.kind==='reserved');
      failLease(e,pending.lease,true);
    });
  }
  assert.throws(()=>run(e,next(e,'help'),guide),/BUSY/);
  assert.equal(e.db.prepare('SELECT count(*) AS n FROM instruction_commands').get()?.n,256);
  assert.deepEqual(run(e,first,guide),state(e).display);
}));

test('128th transition completes permanently with the original target',()=>fixture(e=>{
  begin(e);
  for(let i=1;i<127;i++) run(e,next(e,'help'),guide);
  assert.throws(()=>run(e,next(e,'help'),guide),/Stale/);
  run(e,next(e,'finish'),{type:'finish'});
  assert.equal(state(e).revision,128);
  assert.throws(()=>run(e,next(e,'finish'),{type:'finish'}));
}));

test('old generated worker cannot finalize or cancel the replacement after lease takeover',()=>fixture(async e=>{
  begin(e);const r=next(e,'explain'),turns=new TurnRegistry(()=>e.now);
  let records=0;turns.record=()=>{records++;};
  let started!:()=>void,release!:()=>void;
  const waiting=new Promise<void>(resolve=>{started=resolve;});
  const finish=new Promise<void>(resolve=>{release=resolve;});
  const old=generate(e,r,{async teach(input){started();await finish;return teacher.teach(input);}},turns);
  await waiting;e.now+=config.leaseMs+1;
  const fresh=await generate(e,r,teacher,turns);
  release();await assert.rejects(old);
  assert.deepEqual(await generate(e,r,teacher,turns),fresh);
  assert.equal(state(e).revision,2);assert.equal(records,1);
  const privateKey=String(e.db.prepare("SELECT teaching_key FROM instruction_commands WHERE kind='explain'").get()?.teaching_key);
  await assert.rejects(new LearningService(e.db,config,()=>e.now).handleTeachingMessage(e.owner,e.index,teacher,e.sessionId,privateKey,
    {purpose:'explain',scope:'in_scope',studentMessage:'synthetic'}, {...policy,assetCandidates:[],activityCandidates:[]}));
  assert.doesNotMatch(JSON.stringify(exportAuthorizedLearner(e.db,e.owner)),/instr:|synthetic private reply|payload_mac|lease_token/);
}));

test('mismatched attempt sequence from another genuine event cannot consume a bound issue',()=>fixture(e=>{
  const other=createLearningSession(e.db,e.owner,e.index,{subjectId:'demo:subject:science',chapterId:'demo:chapter:lamp-globe',
    topicId:'demo:topic:lamp-globe-model',objectiveId:objective,requestedLanguage:'en'},1000,300000);
  const service=assessment(e);
  const otherIssue=service.issueOrRecover(e.owner,other.sessionId,objective,e.now,5000);
  assert.equal(otherIssue.answerKind,'choice');
  service.submit(e.owner,other.sessionId,{questionId:otherIssue.questionId,questionIssueId:otherIssue.questionIssueId,
    answer:{kind:'choice',optionId:'marked-side'},clientRequestId:randomUUID()});
  begin(e);const made=issue(e);assert.ok(made.kind==='issue');
  service.submit(e.owner,e.sessionId,{questionId:made.question.questionId,questionIssueId:made.question.questionIssueId as `issue:${string}`,
    answer:{kind:'choice',optionId:'marked-side'},clientRequestId:randomUUID()});
  const attempts=e.db.prepare('SELECT a.attempt_id,o.sequence FROM assessment_attempts a JOIN assessment_attempt_order o USING(attempt_id) ORDER BY sequence').all();
  assert.equal(attempts.length,2);
  const r=next(e,'continue');
  assert.throws(()=>writeTransaction(e.db,()=>{
    reserveCommand(e,config,r,{type:'consume'},false);
    e.db.prepare("UPDATE instruction_checks SET consumed_request=?,attempt_id=?,attempt_sequence=?,final_origin='legacy_independence_unknown'")
      .run(r.requestId,attempts[1].attempt_id,attempts[0].sequence);
  }),/invalid instruction outcome/);
  assert.equal(state(e).revision,2);
  run(e,r,{type:'consume'});assert.equal(state(e).revision,3);
}));

const historyScope = {subjectId:'demo:subject:history',chapterId:'demo:chapter:event-cards',
  topicId:'demo:topic:event-cards-order', objectiveId:'demo:objective:order-cards', requestedLanguage:'en'} as const;

function advanceProgress(e:Environment, sessionId=e.sessionId, history=false) {
  const expectedRevision=getOwnedProgress(e.db,e.owner,e.index.digest).revision;
  const event=authorizeSyntheticProgressEvent(e.db,e.owner,{sessionId,occurredAtMs:e.now,expectedRevision,
    nextState:'in_progress',subjectId:history?historyScope.subjectId:'demo:subject:science',
    objectiveId:history?historyScope.objectiveId:objective});
  return applySyntheticProgressEvent(e.db,e.owner,e.index,event);
}

function historyIssue(e:Environment) {
  const session=createLearningSession(e.db,e.owner,e.index,historyScope,1000,300000);
  const service=assessment(e);
  const question=service.issueOrRecover(e.owner,session.sessionId,historyScope.objectiveId,e.now,10000);
  return () => service.submit(e.owner,session.sessionId,{questionId:question.questionId,questionIssueId:question.questionIssueId,
    clientRequestId:randomUUID(),answer:{kind:'arrangement',itemIds:['before','after']}});
}

test('R2 export projects educational records while preserving exact public and private teaching ledger bodies',()=>fixture(async(e,_dir,_key,other)=>{
  begin(e);
  const service=new LearningService(e.db,config,()=>e.now);
  const check=issue(e); assert.ok(check.kind==='issue');
  const answer={questionId:check.question.questionId,questionIssueId:check.question.questionIssueId as `issue:${string}`,
    clientRequestId:randomUUID(),answer:{kind:'choice' as const,optionId:'marked-side'}};
  assert.equal(assessment(e).submit(e.owner,e.sessionId,answer).kind,'graded');
  run(e,next(e,'continue'),{type:'consume'});
  advanceProgress(e);
  const activities=syntheticActivityCatalog(e.index);
  const activity=service.startAuthorizedActivity(e.owner,activities,e.sessionId,'demo:activity:lamp-marks');
  const outcome=authorizeSyntheticActivityOutcome(e.db,e.owner,activities,activity.activityRunId,ACTIVITY_REQUEST,
    {completion:'complete',feedback:'private fixture activity feedback R2',remainingQuestionIds:[],score:{earned:1,possible:1}},e.now);
  service.recordActivityCompletion(e.owner,activities,activity.activityRunId,ACTIVITY_REQUEST,outcome);

  const tagged=(explanation:string)=>({async teach(input:{backend:BackendTeachingContext}){
    const result=await teacher.teach(input);
    return {response:{...result.response,explanation}};
  }});
  const explanations=['R2-public-teaching-body','R2-explicit-teaching-body','R2-private-instruction-body'];
  const message={purpose:'explain',scope:'in_scope',objectiveId:objective,studentMessage:'R2-raw-public-message'} as const;
  const retryId=randomUUID();
  const publicCall=()=>service.handleTeachingMessage(e.owner,e.index,tagged(explanations[0]),e.sessionId,retryId,
    message,{...policy,activityCandidates:[],assetCandidates:[]});
  const original=await publicCall();
  await service.handleExplicitTeachingAction(e.owner,e.index,tagged(explanations[1]),e.sessionId,message,
    {...policy,activityCandidates:[],assetCandidates:[]});
  const cmd=next(e,'explain');
  await generate(e,cmd,tagged(explanations[2]));
  const ledger=()=>e.db.prepare("SELECT * FROM idempotency_ledger WHERE operation='teaching_message' ORDER BY client_request_id").all();
  const before=ledger();
  assert.deepEqual(before.map(row=>JSON.parse(String(row.response_json)).explanation).sort(),[...explanations].sort());
  const exported=exportAuthorizedLearner(e.db,e.owner);
  const json=JSON.stringify(exported);
  const foreign=e.db.prepare('SELECT session_id FROM learning_sessions WHERE learner_id=? LIMIT 1').get(other)!;
  for(const forbidden of [...explanations,message.studentMessage,'synthetic private reply','private fixture activity feedback R2',
    answer.answer.optionId,String(foreign.session_id),...before.flatMap(row=>[String(row.payload_mac),String(row.client_request_id)])])
    assert.equal(json.includes(forbidden),false,forbidden);
  assert.doesNotMatch(json,/response_json|lease_token|payload_mac|protectedAnswer|instr:/);
  assert.ok(exported.progress.some(row=>row.objective_id===objective));
  assert.equal(exported.assessmentAttempts[0].issue_id,answer.questionIssueId);
  assert.equal(exported.activityCompletions[0].score_earned,1);
  assert.equal(exported.checks[0].issue_id,answer.questionIssueId);
  assert.doesNotMatch(json,/family_key|:exposure:|origin_at_issue|final_origin|aidV1|known_assisted/);
  assert.equal(exported.instruction[0].revision,4);
  assert.ok(exported.exposures.length>0);
  assert.deepEqual(await publicCall(),original);
  assert.deepEqual(ledger(),before);
}));

for(const change of ['other progress','same-state target revision','assessment sequence','target exposure','other protection'] as const) {
  test('R2 scoped generated finalization: '+change,()=>fixture(async e=>{
    // The worked material has a known family so a subsequent new family is observable.
    run(e,request('start',0,null),{type:'material',material:'demo:instruction:worked',alternate:false});
    if(change==='same-state target revision') advanceProgress(e);
    if(change==='assessment sequence'){
      const q=assessment(e).issueOrRecover(e.owner,e.sessionId,objective,e.now,10000);
      assessment(e).submit(e.owner,e.sessionId,{questionId:q.questionId,questionIssueId:q.questionIssueId,
        clientRequestId:randomUUID(),answer:{kind:'choice',optionId:'marked-side'}});
    }
    const epoch=()=>assessmentProtectionSnapshot(e.db,e.owner,e.now);
    const startEpoch=epoch();
    let calls=0;
    const mock={async teach(input:{backend:BackendTeachingContext}){
      calls++;
      assert.equal(e.db.isTransaction,false);
      if(change==='other progress'){
        const b=createLearningSession(e.db,e.owner,e.index,historyScope,1000,300000);
        advanceProgress(e,b.sessionId,true);
      } else if(change==='same-state target revision') advanceProgress(e);
      else if(change==='assessment sequence'){
        // Isolate the evidence dependency from the epoch: normal issuance itself increments the epoch.
        // V6 rejects this corruption. Simulate damaged storage only in this disposable fixture.
        assert.throws(()=>e.db.prepare('UPDATE assessment_attempt_order SET sequence=sequence+10').run());
        e.db.execTrusted('DROP TRIGGER evidence_order_update');
        const updated=e.db.prepare('UPDATE assessment_attempt_order SET sequence=sequence+10').run();
        assert.equal(updated.changes,1);
      } else if(change==='target exposure') writeTransaction(e.db,()=>recordExposure(e.db,e.owner.learnerId,objective,e.index.digest,['demo:exposure:procedure'],e.now));
      else historyIssue(e)();
      return teacher.teach(input);
    }};
    const cmd=next(e,'explain');
    if(change==='other progress'){
      const completed=await generate(e,cmd,mock);
      assert.deepEqual(await generate(e,cmd,mock),completed);
      assert.equal(state(e).revision,2);
    } else {
      await assert.rejects(generate(e,cmd,mock));
      assert.equal(state(e).revision,1);
      assert.equal(e.db.prepare("SELECT count(*) AS n FROM idempotency_ledger WHERE client_request_id GLOB 'instr:*' AND state='completed'").get()?.n,0);
    }
    if(change==='other protection'){assert.ok(epoch().epoch>startEpoch.epoch);assert.equal(epoch().activeIds.length,0);}
    else assert.deepEqual(epoch(),startEpoch);
    assert.equal(calls,1);
  }));
}

for(const withheld of ['expiry','protection'] as const) {
  test('R2 lost delivery after writer process exit: '+withheld,()=>fixture(async(e,dir,binding)=>{
    run(e,request('start',0,null),{type:'material',material:'demo:instruction:worked',alternate:false});
    const command=next(e,'explain');
    e.db.close();
    const child=fork(fileURLToPath(new URL('./restart-writer.ts',import.meta.url)),
      [dir,binding,e.sessionId,command.requestId,command.step!],{execArgv:['--import','tsx'],stdio:['ignore','ignore','inherit','ipc']});
    await new Promise<void>((resolve,reject)=>{
      child.once('error',reject);
      child.once('exit',(code)=>code===0?resolve():reject(Error('Writer failed '+code)));
    });
    const fresh=reopen(e,dir,binding);
    try {
      fresh.now+=100;
      const persisted=()=>({
        ledger:fresh.db.prepare("SELECT * FROM idempotency_ledger WHERE learner_id=? AND operation='teaching_message'").all(fresh.owner.learnerId),
        commands:fresh.db.prepare('SELECT * FROM instruction_commands WHERE session_id=? ORDER BY result_revision').all(fresh.sessionId),
        exposures:fresh.db.prepare('SELECT * FROM instruction_exposures WHERE learner_id=? ORDER BY family_key').all(fresh.owner.learnerId),
        state:fresh.db.prepare('SELECT * FROM instruction_sessions WHERE session_id=?').get(fresh.sessionId)!,
      });
      const before=persisted();
      assert.equal(before.ledger.length,1);assert.equal(before.commands.length,2);
      const ledger=before.ledger[0],terminal=before.commands[1];
      const original=JSON.parse(String(ledger.response_json));
      assert.equal(original.explanation,'R2 durable lost response');
      assert.equal(before.state.revision,2);assert.equal(before.state.step_id,terminal.result_step);
      assert.notEqual(before.state.step_id,command.step);
      assert.equal(ledger.client_request_id,terminal.teaching_key);
      assert.equal(terminal.request_id,command.requestId);
      assert.equal(ledger.state,'completed');assert.equal(terminal.state,'completed');
      assert.equal(terminal.delivery_epoch,ledger.teaching_epoch);
      assert.equal(terminal.delivery_class,'unrestricted');assert.equal(ledger.teaching_unrestricted,1);
      assert.equal(terminal.expires_ms,61500);assert.equal(ledger.expires_at_ms,61500);
      assert.deepEqual(before.exposures.map(x=>x.family_key),['demo:exposure:facing','unknown']);
      const registry=new TurnRegistry(()=>fresh.now);
      let registrations=0,generations=0;
      registry.record=()=>{registrations++;};
      const neverTeach={async teach(){generations++;throw Error('replay invoked inference');}};
      assert.deepEqual(state(fresh),{revision:2,stepId:terminal.result_step,display:{kind:'teaching',response:original}});
      assert.deepEqual(await generate(fresh,command,neverTeach,registry),original);
      assert.deepEqual(persisted(),before);
      if(withheld==='expiry'){
        fresh.now=61500;
        assert.deepEqual(state(fresh).display,{kind:'notice',reason:'result_expired'});
      } else {
        const finish=historyIssue(fresh);
        assert.deepEqual(state(fresh).display,{kind:'notice',reason:'protected_hold'});
        finish();
        assert.deepEqual(state(fresh).display,{kind:'notice',reason:'protected_hold'});
      }
      await assert.rejects(generate(fresh,command,neverTeach,registry));
      assert.equal(registrations,0);assert.equal(generations,0);
      assert.equal(registry.get(original.turnId,fresh.owner.learnerId,fresh.sessionId),undefined);
      assert.deepEqual(persisted().ledger,before.ledger);assert.deepEqual(persisted().commands,before.commands);
    }finally{fresh.db.close();}
  }));
}

test('R2 retry receipt bound is explicit and leaves all replay records intact',()=>fixture(async e=>{
  const service=new LearningService(e.db,config,()=>e.now);
  assert.equal(exportAuthorizedLearner(e.db,e.owner).retryResultsTruncated,false);
  for(let i=0;i<257;i++){
    e.now++;
    await service.handleTeachingMessage(e.owner,e.index,teacher,e.sessionId,randomUUID(),
      {scope:'in_scope',purpose:'explain',studentMessage:'R2 synthetic receipt'},
      {...policy,assetCandidates:[],activityCandidates:[]});
  }
  const exported=exportAuthorizedLearner(e.db,e.owner);
  assert.equal(exported.retryResults.length,256);
  assert.equal(exported.retryResultsTruncated,true);
  assert.equal(exported.retryResults[0].created_at_ms,e.now);
  assert.equal(exported.retryResults[255].created_at_ms,e.now-255);
  assert.equal(e.db.prepare('SELECT count(*) AS n FROM idempotency_ledger').get()?.n,257);
}));

test('V6 correction needs a matching observation, allowed action and continued definition authority',()=>fixture((e,dir,key)=>{
  const tagged={type:'material',material:'demo:instruction:alternative',alternate:true} as const;
  assert.throws(()=>run(e,request('start',0,null),tagged),/Unauthorized correction/);
  const svc=assessment(e);
  const q=svc.issueOrRecover(e.owner,e.sessionId,objective,e.now,5000);
  svc.submit(e.owner,e.sessionId,{questionId:q.questionId,questionIssueId:q.questionIssueId,
    clientRequestId:randomUUID(),answer:{kind:'choice',optionId:'far-side'}});
  const start=request('start',0,null);
  const first=run(e,start,tagged);
  assert.equal(first.kind,'material');
  assert.throws(()=>run(e,next(e,'help'),tagged),/Unauthorized correction/);
  const changed=new CurriculumIndex(loadSyntheticPackage(raw,i=>{
    const defs=structuredClone(syntheticAssessmentDefinitions(i));
    defs[0].feedback.correct.en='Another fictional feedback.';
    return {assessment:AssessmentCatalog.synthetic(i,defs)};
  }));
  const updated=reopen(e,dir,key,changed);
  try {
    assert.deepEqual(state(updated).display,{kind:'notice',reason:'content_unavailable'});
    assert.deepEqual(run(updated,start,tagged),{kind:'notice',reason:'content_unavailable'});
  } finally {updated.db.close();}
  assert.deepEqual(state(e).display,first);
  assert.equal(state(e).revision,1);
}));

test('V6 changed definition invalidates pending reclaim and finalization with unchanged protection epoch',()=>fixture(e=>{
  const svc=assessment(e);
  const q=svc.issueOrRecover(e.owner,e.sessionId,objective,e.now,5000);
  svc.submit(e.owner,e.sessionId,{questionId:q.questionId,questionIssueId:q.questionIssueId,
    clientRequestId:randomUUID(),answer:{kind:'choice',optionId:'far-side'}});
  begin(e);
  const r=next(e,'doubt');
  const reserve=(env:Environment)=>writeTransaction(env.db,()=>reserveCommand(env,config,r,{},true));
  const pending=reserve(e);
  assert.ok(pending.kind==='reserved');
  const replacement=new CurriculumIndex(loadSyntheticPackage(raw,i=>{
    const defs=structuredClone(syntheticAssessmentDefinitions(i));
    defs[0].feedback.incorrect.en='Changed synthetic feedback.';
    return {assessment:AssessmentCatalog.synthetic(i,defs)};
  }));
  assert.equal(replacement.digest,e.index.digest);
  const changed={...e,index:replacement};
  assert.throws(()=>writeTransaction(e.db,()=>revalidateLease(changed,config,pending.lease)),/dependencies changed/);
  assert.throws(()=>reserve({...changed,now:e.now+config.leaseMs+1}),/dependencies changed/);
  assert.equal(state(e).revision,1);
}));

test('V6 tagged locator without proof is withheld even with the correct material seal',()=>fixture(e=>{
  const svc=assessment(e);
  const q=svc.issueOrRecover(e.owner,e.sessionId,objective,e.now,5000);
  svc.submit(e.owner,e.sessionId,{questionId:q.questionId,questionIssueId:q.questionIssueId,
    clientRequestId:randomUUID(),answer:{kind:'choice',optionId:'far-side'}});
  const r=request('start',0,null);
  const action={type:'material',material:'demo:instruction:alternative',alternate:true} as const;
  assert.equal(run(e,r,action).kind,'material');
  const remove="UPDATE instruction_commands SET result_descriptor=json_remove(result_descriptor,'$.correctiveV1')";
  assert.throws(()=>e.db.execTrusted(remove));
  // Model a legacy descriptor in this disposable database only.
  e.db.execTrusted('DROP TRIGGER instruction_command_update');
  e.db.execTrusted(remove);
  assert.deepEqual(state(e).display,{kind:'notice',reason:'content_unavailable'});
  assert.deepEqual(run(e,r,action),state(e).display);
}));

test('P4 generated disclosure records only unknown and cannot become a direct hint',()=>fixture(async e=>{
  run(e,request('start',0,null),{type:'material',material:'demo:instruction:worked',alternate:true});
  const marker=()=>e.db.prepare("SELECT 1 FROM instruction_exposures WHERE learner_id=? AND objective_key=? AND family_key='unknown'")
    .get(e.owner.learnerId,objective);
  assert.equal(marker(),undefined);
  await generate(e,next(e,'explain'),teacher);
  assert.ok(marker());
  assert.equal(e.db.prepare("SELECT json_extract(result_descriptor,'$.aidV1') aid FROM instruction_commands WHERE kind='explain'").get()?.aid,null);
  run(e,next(e,'check'),{type:'issue',question:'demo:question:lamp-order'});
  assert.equal(e.db.prepare('SELECT origin_at_issue FROM instruction_checks').get()?.origin_at_issue,'legacy_independence_unknown');
}));
