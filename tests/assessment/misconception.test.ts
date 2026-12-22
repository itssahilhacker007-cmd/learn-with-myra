import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { AssessmentCatalog } from '../../education/assessment/catalog';
import { AssessmentService } from '../../education/assessment/service';
import { readObjectiveEvidenceSnapshot } from '../../education/instruction/evidence';
import { correction } from '../../education/instruction/correction';
import { CurriculumIndex } from '../../education/curriculum/index';
import { loadSyntheticPackage } from '../../education/curriculum/ingest';
import { fictionalInstructionPackage } from '../../fixtures/education/instruction.synthetic';
import { contentSeal } from '../../education/instruction/exposureRepo';
import { SyntheticIdentityResolver } from '../../education/storage/identity';
import { createSyntheticLearner, deleteAuthorizedLearner, exportAuthorizedLearner } from '../../education/storage/learnerRepo';
import { authorizeSyntheticAssessmentOutcome } from '../../education/storage/assessmentRepo';
import { LearningService } from '../../education/storage/learningService';
import { applyMigrations, STORAGE_MIGRATIONS } from '../../education/storage/migrations';
import { getCurrentOwnedIssue } from '../../education/storage/questionRepo';
import { createLearningSession } from '../../education/storage/sessionRepo';
import { StudentDatabase } from '../../education/storage/sqlite';
import { syntheticAssessmentDefinitions, syntheticAssessmentCatalog } from '../../fixtures/education/assessment.synthetic';
import { syntheticApiCatalog } from '../../fixtures/education/api.synthetic';
import { SYNTHETIC_LEDGER, withSyntheticLearningDatabase, alternateSyntheticIndex } from '../../fixtures/education/learning-services.synthetic';
import type { QuestionId, QuestionIssueId, StudentAnswer } from '../../shared/education/contracts.v1';

const now = 1500;
const a = 'demo:question:lamp-a';
const objective = 'demo:objective:describe-light';
const wrong = {kind:'choice',optionId:'far-side'} as const;
const right = {kind:'choice',optionId:'marked-side'} as const;
const scope = {subjectId:'demo:subject:science',chapterId:'demo:chapter:lamp-globe',
  topicId:'demo:topic:lamp-globe-model',objectiveId:objective,requestedLanguage:'en'} as const;
const service = (db:StudentDatabase, catalog:AssessmentCatalog) =>
  new AssessmentService(db,new LearningService(db,SYNTHETIC_LEDGER,()=>now),catalog);
const links = (db:StudentDatabase) => db.prepare('SELECT * FROM assessment_misconception_evidence ORDER BY attempt_id').all();

test('V5 resident upgrade, rollback, legacy ordinary and historical check pins, schema drift',()=>{
  const db = new StudentDatabase(new DatabaseSync(':memory:'),':memory:');
  try {
    const older = STORAGE_MIGRATIONS.slice(0,5);
    applyMigrations(db,older);
    const prior = db.prepare('SELECT * FROM schema_migrations ORDER BY version').all();
    const binding = {bindingKey:'fixture-v5',secret:SYNTHETIC_LEDGER.secret};
    createSyntheticLearner(db,'en',binding,1000);
    const owner = new SyntheticIdentityResolver(db,binding).resolve();
    const {index,assessment} = syntheticApiCatalog();
    const id = createLearningSession(db,owner,index,scope,1000,10000).sessionId;
    const issue = ('issue:'+randomUUID()) as QuestionIssueId;
    db.prepare("INSERT INTO question_issues VALUES (?,?,?,?,?,'choice',?,'synthetic-assessment-2','issued',1000,5000)")
      .run(issue,owner.learnerId,id,a,objective,index.digest);
    const other = createLearningSession(db,owner,index,scope,1000,10000).sessionId;
    const checkId = ('issue:'+randomUUID()) as QuestionIssueId;
    const request = randomUUID();
    db.prepare("INSERT INTO question_issues VALUES (?,?,?,?,?,'choice',?,'synthetic-assessment-2','issued',1000,5000)")
      .run(checkId,owner.learnerId,other,a,objective,index.digest);
    db.prepare(`INSERT INTO instruction_commands(learner_id,session_id,request_id,payload_mac,expected_revision,
      expected_step,kind,state,created_ms,expires_ms,lease_token,lease_until_ms,base_epoch,dependencies_mac)
      VALUES(?,?,?,?,1,?,'check','pending',1000,61000,?,2000,0,?)`).run(owner.learnerId,other,request,
      '0'.repeat(64),'step:'+randomUUID(),randomUUID(),'0'.repeat(64));
    db.prepare(`INSERT INTO instruction_checks(learner_id,session_id,issue_id,issued_request,definition_digest,
      origin_at_issue,issued_ms) VALUES(?,?,?,?,?,'legacy_independence_unknown',1000)`)
      .run(owner.learnerId,other,checkId,request,contentSeal('question',assessment.get(a)));
    const v6 = STORAGE_MIGRATIONS[5];
    assert.throws(()=>applyMigrations(db,[...older,{version:6,sql:v6.sql+' INVALID'}]),/MIGRATION_FAILED/);
    assert.equal(db.prepare('PRAGMA user_version').get()?.user_version,5);
    assert.equal(db.prepare("SELECT 1 FROM pragma_table_info('question_issues') WHERE name='assessment_definition_seal'").get(),undefined);
    applyMigrations(db);
    assert.deepEqual(db.prepare('SELECT * FROM schema_migrations WHERE version<6 ORDER BY version').all(),prior);
    assert.equal(db.prepare('SELECT checksum FROM schema_migrations WHERE version=6').get()?.checksum,
      createHash('sha256').update('6\n'+v6.sql).digest('hex'));
    assert.equal(links(db).length,0);
    const svc = service(db,assessment);
    assert.equal(svc.issueOrRecover(owner,id,objective,now,1000).questionIssueId,issue);
    assert.throws(()=>db.prepare('UPDATE question_issues SET assessment_definition_seal=?').run(contentSeal('question',assessment.get(a))));
    assert.equal(svc.submit(owner,id,{questionId:a,questionIssueId:issue,answer:wrong,clientRequestId:randomUUID()}).kind,'graded');
    assert.equal(links(db).length,0);
    assert.throws(()=>db.prepare("INSERT INTO question_issues VALUES (?,?,?,?,?,'choice',?,'synthetic-assessment-2','issued',1500,5000,NULL)")
      .run('issue:new',owner.learnerId,id,a,objective,index.digest));
    assert.throws(()=>db.prepare("UPDATE question_issues SET state='issued'").run());
    assert.equal(svc.submit(owner,other,{questionId:a,questionIssueId:checkId,answer:wrong,clientRequestId:randomUUID()}).kind,'graded');
    assert.equal(links(db).length,1);
    db.execTrusted('DROP TRIGGER evidence_attempt_update');
    assert.throws(()=>applyMigrations(db),/SCHEMA_MISMATCH/);
    db.execTrusted("CREATE TRIGGER evidence_attempt_update BEFORE UPDATE ON assessment_attempts BEGIN SELECT 1; END");
    assert.throws(()=>applyMigrations(db),/SCHEMA_MISMATCH/);
  } finally {db.close();}
});

test('01–07, 12, 17, 20: exact private mapping, canonical retry, uncertainty, ownership and deletion',()=>
  withSyntheticLearningDatabase(({db,learners,index})=>{
    const catalog=syntheticAssessmentCatalog(index);
    const svc=service(db,catalog);
    const [l,k]=learners;
    function issue(questionId:QuestionId,answer:StudentAnswer,who=l) {
      svc.issue(who.context,who.sessionId,questionId,5000);
      const questionIssueId=getCurrentOwnedIssue(db,who.context,who.sessionId,questionId,now).issueId as QuestionIssueId;
      assert.equal(db.prepare('SELECT assessment_definition_seal FROM question_issues WHERE issue_id=?').get(questionIssueId)?.assessment_definition_seal,
        contentSeal('question',catalog.get(questionId)));
      return {questionId,questionIssueId,answer,clientRequestId:randomUUID()};
    }
    const req=issue(a,wrong);
    const defs=structuredClone(syntheticAssessmentDefinitions(index));
    defs[0].feedback.correct.en='Changed synthetic feedback.';
    const changed=service(db,AssessmentCatalog.synthetic(index,defs));
    assert.throws(()=>changed.submit(l.context,l.sessionId,req),/definition changed/);
    assert.throws(()=>svc.submit(k.context,l.sessionId,req));
    const original=svc.submit(l.context,l.sessionId,req);
    assert.deepEqual(changed.submit(l.context,l.sessionId,req),original);
    assert.throws(()=>svc.submit(l.context,l.sessionId,{...req,answer:right}),/CONFLICT/);
    assert.equal(links(db).length,1);
    const text=issue('demo:question:lamp-text',{kind:'text',text:'not far side 4 cm'});
    assert.equal(svc.submit(l.context,l.sessionId,text).kind,'unscored');
    assert.equal(links(db).length,1);
    assert.equal(db.prepare('SELECT count(*) n FROM assessment_attempts').get()?.n,1);
    assert.equal(svc.submit(l.context,l.sessionId,{...text,answer:{kind:'text',text:'  FAR   side '}}).kind,'graded');
    assert.equal(links(db).length,2);
    const unmapped=issue('demo:question:lamp-order',{kind:'arrangement',itemIds:['name','look']});
    assert.equal(svc.submit(l.context,l.sessionId,unmapped).kind,'graded');
    svc.submit(l.context,l.sessionId,issue(a,right));
    assert.equal(links(db).length,2);
    const order='demo:question:cards-order';
    svc.submit(k.context,k.sessionId,issue(order,{kind:'arrangement',itemIds:['after','before']},k));
    svc.submit(k.context,k.sessionId,issue(order,{kind:'arrangement',itemIds:['before','after']},k));
    assert.deepEqual(links(db).map(r=>r.mapping_id).sort(),['synthetic-chronology-confusion',
      'synthetic-facing-side-confusion','synthetic-facing-side-confusion']);
    assert.doesNotMatch(JSON.stringify([original,exportAuthorizedLearner(db,l.context),db.prepare('SELECT * FROM idempotency_ledger').all()]),
      /confusion|mapping_id|definition_seal|far   side/i);
    deleteAuthorizedLearner(db,l.context);
    assert.deepEqual(links(db).map(r=>r.mapping_id),['synthetic-chronology-confusion']);
    assert.equal(db.prepare('SELECT count(*) n FROM assessment_attempt_order').get()?.n,2);
    assert.throws(()=>svc.submit(l.context,l.sessionId,req));
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
  }));

test('08–10, 13, 17: scoped observation, repeated question, retirement, no pattern or digest mixing',()=>
  withSyntheticLearningDatabase(({db,learners})=>{
    const {index,assessment}=syntheticApiCatalog();
    const svc=service(db,assessment);
    const ids=learners.map(l=>createLearningSession(db,l.context,index,scope,1000,5000).sessionId);
    const owner=learners[0].context;
    const read=(i=0)=>readObjectiveEvidenceSnapshot(db,learners[i].context,index,ids[i],objective,now);
    function grade(questionId:QuestionId,answer:StudentAnswer) {
      svc.issue(owner,ids[0],questionId,5000);
      const questionIssueId=getCurrentOwnedIssue(db,owner,ids[0],questionId,now).issueId as QuestionIssueId;
      svc.submit(owner,ids[0],{questionId,questionIssueId,answer,clientRequestId:randomUUID()});
    }
    for(let i=0;i<3;i++) grade(a,wrong);
    assert.equal(links(db).length,3);
    assert.deepEqual(read().vector.map(x=>x.sequence),[3]);
    grade('demo:question:lamp-b',wrong);
    assert.deepEqual(read().vector.map(x=>x.eligible),[true,true]);
    assert.equal(read().evidence.confirmedMisconception,null);
    assert.equal(read(1).vector.length,0);
    grade(a,right);
    assert.deepEqual(read().vector.map(x=>x.eligible),[false,true]);
    assert.notEqual(read().evidence.progress,'mastered');
    const other=alternateSyntheticIndex();
    const id=createLearningSession(db,owner,other,scope,1000,5000).sessionId;
    assert.deepEqual(readObjectiveEvidenceSnapshot(db,owner,other,id,objective,now).vector,[]);
  }));

test('19: injected failure at each affected persistence boundary rolls back the full answer',()=>
  withSyntheticLearningDatabase(({db,learners,index})=>{
    const l=learners[0],svc=service(db,syntheticAssessmentCatalog(index));
    const q=svc.issueOrRecover(l.context,l.sessionId,objective,now,5000);
    const req={questionId:q.questionId,questionIssueId:q.questionIssueId,answer:wrong,clientRequestId:randomUUID()};
    const snapshot=()=>['question_issues','learner_revisions','objective_progress','assessment_attempts','assessment_attempt_order',
      'assessment_misconception_evidence','instruction_exposures','idempotency_ledger'].map(t=>db.prepare('SELECT * FROM '+t).all());
    const before=snapshot();
    for(const event of ['INSERT ON assessment_attempts','INSERT ON assessment_attempt_order',
      'INSERT ON assessment_misconception_evidence','UPDATE ON question_issues','UPDATE ON idempotency_ledger']){
      db.execTrusted("CREATE TEMP TRIGGER inject AFTER "+event+" BEGIN SELECT RAISE(ABORT,'injected'); END");
      assert.throws(()=>svc.submit(l.context,l.sessionId,req),/injected/);
      db.execTrusted('DROP TRIGGER inject');
      assert.deepEqual(snapshot(),before);
    }
    assert.equal(svc.submit(l.context,l.sessionId,req).kind,'graded');
    assert.equal(links(db).length,1);
  }));

test('V6 parent collision, substitution and direct deletion guards with recursive triggers off',()=>
  withSyntheticLearningDatabase(({db,learners,index})=>{
    const l=learners[0],svc=service(db,syntheticAssessmentCatalog(index));
    for(const answer of [wrong,right,wrong]){
      svc.issue(l.context,l.sessionId,a,5000);
      const questionIssueId=getCurrentOwnedIssue(db,l.context,l.sessionId,a,now).issueId as QuestionIssueId;
      svc.submit(l.context,l.sessionId,{questionId:a,questionIssueId,answer,clientRequestId:randomUUID()});
    }
    const before=links(db);
    db.execTrusted('PRAGMA recursive_triggers=OFF');
    for(const [table,id] of Object.entries({learners:'learner_id',learning_sessions:'session_id',question_issues:'issue_id',
      assessment_attempts:'attempt_id',assessment_attempt_order:'attempt_id',assessment_misconception_evidence:'attempt_id'})){
      const all=()=>db.prepare('SELECT * FROM '+table).all();
      const prior=all();
      const attacks=[`INSERT OR REPLACE INTO ${table} SELECT * FROM ${table}`,
        `INSERT INTO ${table} SELECT * FROM ${table} WHERE true ON CONFLICT DO UPDATE SET ${id}=excluded.${id}`,
        `UPDATE OR REPLACE ${table} SET ${id}=(SELECT max(${id}) FROM ${table}) WHERE ${id}=(SELECT min(${id}) FROM ${table})`];
      if(table!=='learners') attacks.push(`DELETE FROM ${table}`);
      if(table!=='assessment_misconception_evidence') attacks.push(
        `UPDATE OR REPLACE ${table} SET rowid=(SELECT max(rowid) FROM ${table}) WHERE rowid=(SELECT min(rowid) FROM ${table})`);
      for(const sql of attacks) {assert.throws(()=>db.execTrusted(sql),sql);assert.deepEqual(all(),prior);}
    }
    for(const sql of ["UPDATE assessment_attempts SET correct=1-correct","UPDATE assessment_attempt_order SET sequence=sequence+9",
      "UPDATE assessment_misconception_evidence SET mapping_id='other'","UPDATE question_issues SET assessment_definition_seal=NULL",
      "UPDATE learning_sessions SET chapter_id='other'","UPDATE question_issues SET state='issued'"]){
      assert.throws(()=>db.execTrusted(sql),sql);
    }
    assert.deepEqual(links(db),before);
  }));

test('11,12,14: different mapping replaces prior evidence, unsafe material suppressed, no resurrection',()=>
  withSyntheticLearningDatabase(({db,learners})=>{
    const owner=learners[0].context;
    const pkg=fictionalInstructionPackage();
    pkg.records.find(r=>r.recordKey==='demo:knowledge:lamp-misconception-en')!.text='Choose the marked side.';
    const source=JSON.stringify(pkg);
    const create=(changed=false)=>new CurriculumIndex(loadSyntheticPackage(source,i=>{
      const defs=structuredClone(syntheticAssessmentDefinitions(i));
      const q=defs[0];
      for(const delivery of Object.values(q.publicByLanguage)){
        assert.ok(delivery.answerKind==='choice');
        delivery.options.push({optionId:'other',label:'Third'},{optionId:'unknown',label:'Fourth'});
      }
      q.misconceptions!.push({...q.misconceptions![0],id:'other-error',answer:{kind:'choice',optionId:'other'}});
      if(changed) q.feedback.incorrect.en='Another fictional message.';
      return {assessment:AssessmentCatalog.synthetic(i,defs)};
    }));
    const index=create();
    const sessionId=createLearningSession(db,owner,index,scope,1000,5000).sessionId;
    const catalog=AssessmentCatalog.synthetic(index,[index.instructionalCatalogs()!.assessment!.get(a)]);
    const svc=service(db,catalog);
    const view=(i=index)=>readObjectiveEvidenceSnapshot(db,owner,i,sessionId,objective,now).vector;
    const grade=(optionId:string)=>{
      const q=svc.issueOrRecover(owner,sessionId,objective,now,1000);
      svc.submit(owner,sessionId,{questionId:a,questionIssueId:q.questionIssueId,clientRequestId:randomUUID(),
        answer:{kind:'choice',optionId}});
    };
    grade('far-side');
    assert.equal(view()[0].eligible,true);
    assert.equal(correction({db,owner,index,sessionId,now},objective),undefined);
    assert.equal(view(create(true))[0].eligible,false);
    grade('other');
    assert.deepEqual(view().map(o=>[o.eligible,o.mapping]),[[true,'other-error']]);
    assert.equal(correction({db,owner,index,sessionId,now},objective),undefined);
    grade('unknown');
    assert.deepEqual(view().map(o=>[o.eligible,o.mapping]),[[false,null]]);
    assert.equal(links(db).length,2);
  }));

test('V6 lower-level trusted outcomes cannot manufacture mappings or suppress evaluator decisions',()=>
  withSyntheticLearningDatabase(({db,index,learners})=>{
    const l=learners[0],catalog=syntheticAssessmentCatalog(index);
    const svc=service(db,catalog);
    const q=svc.issueOrRecover(l.context,l.sessionId,objective,now,5000);
    const questions=catalog.questionCatalog('en');
    const fake={correct:false,feedbackCode:'synthetic-incorrect',feedback:'Try again.',mapping:'synthetic-facing-side-confusion'};
    const unauthorized=authorizeSyntheticAssessmentOutcome(db,l.context,questions,l.sessionId,q.questionId,wrong,
      fake,now,q.questionIssueId);
    const learning=new LearningService(db,SYNTHETIC_LEDGER,()=>now);
    const req={questionId:q.questionId,answer:wrong,clientRequestId:randomUUID()};
    assert.throws(()=>learning.recordValidatedAnswer(l.context,questions,l.sessionId,req,unauthorized),/INVALID_OUTCOME/);
    assert.equal(links(db).length,0);
    assert.equal(svc.submit(l.context,l.sessionId,{...req,questionIssueId:q.questionIssueId}).kind,'graded');
    assert.equal(links(db).length,1);
  }));

type HistoricalAttempt = { question: QuestionId; correct: boolean; sequence?: number };

function historicalFixture() {
  const db = new StudentDatabase(new DatabaseSync(':memory:'), ':memory:');
  applyMigrations(db, STORAGE_MIGRATIONS.slice(0, 5));
  const { index, assessment } = syntheticApiCatalog();
  function learner() {
    const binding = { bindingKey: randomUUID(), secret: SYNTHETIC_LEDGER.secret };
    createSyntheticLearner(db, 'en', binding, 1000);
    const owner = new SyntheticIdentityResolver(db, binding).resolve();
    const id = createLearningSession(db, owner, index, scope, 1000, 10000).sessionId;
    function seed(rows: HistoricalAttempt[], otherObjective = false) {
      const target = otherObjective ? 'demo:objective:describe-turning' : objective;
      const session = otherObjective ? createLearningSession(db, owner, index,
        { ...scope, objectiveId: target }, 1000, 10000).sessionId : id;
      for (const { question, correct, sequence } of rows) {
        const issue = 'issue:' + randomUUID(), attempt = 'attempt:' + randomUUID();
        db.prepare(`INSERT INTO question_issues VALUES (?,?,?,?,?,'choice',?,
          'synthetic-assessment-2','answered',1000,5000)`).run(issue, owner.learnerId, session, question, target, index.digest);
        db.prepare(`INSERT INTO assessment_attempts VALUES (?,?,?,?,'choice',?,?,
          'synthetic-assessment-2',1200,0)`).run(attempt, owner.learnerId, session, issue,
          Number(correct), correct ? 'synthetic-correct' : 'synthetic-incorrect');
        if (sequence !== undefined) db.prepare('INSERT INTO assessment_attempt_order VALUES (?,?)').run(sequence, attempt);
      }
    }
    const read = (connection = db) => readObjectiveEvidenceSnapshot(connection,
      new SyntheticIdentityResolver(connection, binding).resolve(), index, id, objective, now);
    function score(answer: StudentAnswer) {
      const svc = service(db, assessment);
      svc.issue(owner, id, a, 5000);
      const questionIssueId = getCurrentOwnedIssue(db, owner, id, a, now).issueId as QuestionIssueId;
      svc.submit(owner, id, { questionId: a, questionIssueId, answer, clientRequestId: randomUUID() });
    }
    return { seed, read, score };
  }
  return { db, learner };
}

test('D3B-F01: unordered correct V5 attempt remains unknown through V6 and restart', t => {
  const { db, learner } = historicalFixture();
  const dir = mkdtempSync(join(tmpdir(), 'myra-v5-order-'));
  const file = join(dir, 'isolated.sqlite');
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  const l = learner();
  l.seed([{ question: a, correct: true }]);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.equal(db.prepare('SELECT count(*) n FROM assessment_attempt_order').get()?.n, 0);
  db.prepare('VACUUM INTO ?').run(file);
  for (const phase of ['upgrade', 'restart']) {
    const copy = new StudentDatabase(new DatabaseSync(file), file);
    try {
      assert.equal(copy.prepare('PRAGMA user_version').get()?.user_version, phase === 'upgrade' ? 5 : 6);
      applyMigrations(copy);
      const result = l.read(copy);
      assert.deepEqual([result.evidence.signal, result.sequences], ['unknown', []]);
      assert.deepEqual(result.evidence.outcomes, []);
      assert.deepEqual(result.vector, []);
      assert.equal(copy.prepare('SELECT count(*) n FROM assessment_attempts').get()?.n, 1);
      assert.equal(copy.prepare('SELECT count(*) n FROM assessment_attempt_order').get()?.n, 0);
    } finally { copy.close(); }
  }
});

test('D3B-F01: gaps cannot manufacture difficulty, success or mixed evidence or displace a valid result', t => {
  const { db, learner } = historicalFixture();
  t.after(() => db.close());
  const b = 'demo:question:lamp-b';
  const empty = learner(), success = learner(), singleWrong = learner(), difficulty = learner(), mixed = learner();
  empty.seed([{ question: a, correct: false }, { question: b, correct: false }]);
  success.seed([{ question: a, correct: true, sequence: 1 }, { question: b, correct: false },
    { question: a, correct: false, sequence: 2 ** 53 }]);
  singleWrong.seed([{ question: a, correct: false, sequence: 2 }, { question: b, correct: true }]);
  difficulty.seed([{ question: a, correct: false, sequence: 3 }, { question: b, correct: false, sequence: 4 },
    { question: 'demo:question:lamp-c', correct: true, sequence: 0 }]);
  mixed.seed([{ question: a, correct: true, sequence: 5 }, { question: b, correct: false, sequence: 6 },
    { question: a, correct: false, sequence: -1 }]);
  applyMigrations(db);
  for (const [l, signal, sequences] of [[empty, 'unknown', []], [success, 'recent_success', [1]],
    [singleWrong, 'unknown', [2]], [difficulty, 'recent_difficulty', [4,3]], [mixed, 'mixed_evidence', [6,5]]] as const) {
    const result = l.read();
    assert.equal(result.evidence.signal, signal);
    assert.deepEqual(result.sequences, sequences);
    assert.deepEqual(result.vector.map(row => row.sequence), sequences);
    assert.equal(result.evidence.outcomes.length, sequences.length);
  }
});

test('D3B-F01: only relevant gaps suppress corrections, including gaps outside the latest five', t => {
  const { db, learner } = historicalFixture();
  t.after(() => db.close());
  const incomplete = learner(), isolated = learner();
  incomplete.seed([{ question: a, correct: true }, { question: 'demo:question:old-gap', correct: false }]);
  incomplete.seed(Array.from({ length: 5 }, (_, i) => ({
    question: `demo:question:ordered-${i}` as QuestionId, correct: true, sequence: i + 1,
  })));
  isolated.seed([{ question: 'demo:question:turning', correct: false }], true);
  applyMigrations(db);
  isolated.score(wrong);
  assert.deepEqual(isolated.read().sequences, [6]);
  assert.equal(isolated.read().vector[0].eligible, true);
  incomplete.score(wrong);
  const result = incomplete.read();
  assert.deepEqual(result.sequences, [7,5,4,3,2]);
  assert.equal(result.vector[0].mapping, 'synthetic-facing-side-confusion');
  assert.ok(result.vector.every(row => !row.eligible));
  incomplete.score(right);
  assert.deepEqual(incomplete.read().sequences, [8,5,4,3,2]);
  assert.ok(incomplete.read().vector.every(row => !row.eligible && !row.mapping));
  assert.equal(isolated.read().vector[0].eligible, true);
});
