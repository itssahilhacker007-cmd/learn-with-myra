import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { AssessmentService } from '../../education/assessment/service';
import { AssessmentCatalog } from '../../education/assessment/catalog';
import { loadSyntheticPackage } from '../../education/curriculum/ingest';
import { CurriculumIndex } from '../../education/curriculum/index';
import { applyInstruction, type Action } from '../../education/instruction/checkRepo';
import type { Environment, InstructionRequest } from '../../education/instruction/commandRepo';
import { readObjectiveEvidenceSnapshot } from '../../education/instruction/evidence';
import { aidPins, classifyOrigin, priorExposure } from '../../education/instruction/provenance';
import { recordUnclassifiedResource } from '../../education/instruction/exposureRepo';
import { recoverInstruction } from '../../education/instruction/stateRepo';
import { createLearningSession } from '../../education/storage/sessionRepo';
import { deleteAuthorizedLearner, exportAuthorizedLearner } from '../../education/storage/learnerRepo';
import { SyntheticIdentityResolver } from '../../education/storage/identity';
import { openStudentDatabase, StudentDatabase } from '../../education/storage/sqlite';
import { writeTransaction } from '../../education/storage/transaction';
import { LearningService } from '../../education/storage/learningService';
import { fictionalInstructionPackage, fictionalAuthorities } from '../../fixtures/education/instruction.synthetic';
import { syntheticAssessmentDefinitions } from '../../fixtures/education/assessment.synthetic';
import { SYNTHETIC_LEARNERS, SYNTHETIC_STORAGE_SECRET } from '../../fixtures/education/storage.synthetic';
import { withSyntheticLearningDatabase, SYNTHETIC_LEDGER } from '../../fixtures/education/learning-services.synthetic';
import type { QuestionId, QuestionIssueId } from '../../shared/education/contracts.v1';

const objective='demo:objective:describe-light';
const scope={subjectId:'demo:subject:science',chapterId:'demo:chapter:lamp-globe',
  topicId:'demo:topic:lamp-globe-model',objectiveId:objective,requestedLanguage:'en'} as const;
const question='demo:question:lamp-a';
const unknown='legacy_independence_unknown';
const worked={type:'material',material:'demo:instruction:worked',alternate:true} as const;
const guide={type:'material',material:'demo:instruction:guide',alternate:true} as const;
const hint={type:'material',material:'demo:instruction:small-clue',alternate:true} as const;
const check={type:'issue',question} as const;

function curriculum(family?: 'facing'|'procedure', shared=false) {
  const p=fictionalInstructionPackage();
  if(family) p.instruction.materials.find(m=>m.id===hint.material)!.exposure=[`demo:exposure:${family}`];
  if(shared) p.instruction.alignments[1].exposureFamily=p.instruction.alignments[0].exposureFamily;
  return new CurriculumIndex(loadSyntheticPackage(JSON.stringify(p),fictionalAuthorities));
}
function fixture(index:CurriculumIndex, work:(e:Environment,other:Environment,reopen:()=>Environment)=>void) {
  return withSyntheticLearningDatabase(({db,dir,learners})=>{
    const [e,other]=learners.map(({context:owner})=>({db,owner,index,now:1500,
      sessionId:createLearningSession(db,owner,index,scope,1000,60000).sessionId}));
    work(e,other,()=>{
      const connection=openStudentDatabase({studentDataDir:dir,busyTimeoutMs:10});
      const owner=new SyntheticIdentityResolver(connection,{bindingKey:learners[0].bindingKey,secret:SYNTHETIC_STORAGE_SECRET}).resolve();
      return {...e,db:connection,owner};
    });
  });
}
function step(e:Environment,kind:InstructionRequest['kind'],action:Action) {
  const s=recoverInstruction(e.db,e.owner,e.index,e.sessionId,e.now);
  return applyInstruction(e,SYNTHETIC_LEDGER,{objective,kind,requestId:randomUUID(),revision:s?.revision??0,
    step:s?.stepId??null},action);
}
const issued=(e:Environment)=>e.db.prepare('SELECT * FROM instruction_checks WHERE session_id=?').get(e.sessionId)!;
const outcomes=(e:Environment)=>readObjectiveEvidenceSnapshot(e.db,e.owner,e.index,e.sessionId,objective,e.now).evidence.outcomes;
const svc=(e:Environment)=>new AssessmentService(e.db,new LearningService(e.db,SYNTHETIC_LEDGER,()=>e.now),fictionalAuthorities(e.index).assessment);
const request=(e:Environment,correct=true)=>({questionId:question as QuestionId,questionIssueId:issued(e).issue_id as QuestionIssueId,
  answer:{kind:'choice' as const,optionId:correct?'marked-side':'far-side'},clientRequestId:randomUUID()});
const prior=(e:Environment,id:QuestionId=question)=>priorExposure(e,e.index.instruction()!.alignments.find(a=>a.questionId===id)!);

test('01,10,25 policy only: complete proof is necessary, never inferred from an empty history',()=>{
  const prior={identical:false,attempted:false,equivalent:false,family:false,objectiveUnknown:false,globalUnknown:false};
  const input={kind:'assessment',bindingVerified:true,ordered:true,prior,assistance:'unproven'} as const;
  assert.equal(classifyOrigin({kind:'ungraded'}),'ungraded');
  assert.equal(classifyOrigin(input),unknown);
  const proof={coverage:true,lineage:true,fresh:true,protection:true,noAidThroughCommit:true,revalidated:true};
  assert.equal(classifyOrigin({...input,proof}),'known_independent');
  for(const key of Object.keys(proof)) assert.equal(classifyOrigin({...input,proof:{...proof,[key]:false}}),unknown);
  for(const key of Object.keys(prior)) assert.equal(classifyOrigin({...input,proof,prior:{...prior,[key]:true}}),unknown);
  assert.equal(classifyOrigin({...input,proof,assistance:'verified_before_commit'}),'known_assisted');
  assert.equal(classifyOrigin({...input,ordered:false,assistance:'verified_before_commit'}),unknown);
  assert.equal(classifyOrigin({...input,bindingVerified:false,assistance:'verified_before_issue'}),unknown);
});

for(const family of ['facing','procedure',undefined] as const) test('02,03: explicitly aligned hint or conservative fallback '+family,
  ()=>fixture(curriculum(family),e=>{
    step(e,'start',guide);
    step(e,'help',hint);
    assert.deepEqual(outcomes(e),[]);
    step(e,'check',check);
    const expected=family==='facing'?'known_assisted':unknown;
    assert.equal(issued(e).origin_at_issue,expected);
    const result=svc(e).submit(e.owner,e.sessionId,request(e,false));
    assert.ok(result.kind==='graded' && !result.response.correct);
    assert.equal(outcomes(e)[0].origin,expected);
    step(e,'continue',{type:'consume'});
    assert.equal(issued(e).final_origin,expected);
    assert.equal(e.db.prepare('SELECT count(*) n FROM assessment_misconception_evidence').get()?.n,1);
  }));

test('04,14,18–20: exact worked disclosure, atomic rollback, replay, restart, export and deletion',()=>
  fixture(curriculum(),(e,other,reopen)=>{
    step(e,'start',worked);
    step(other,'start',guide);
    step(other,'check',check);
    assert.equal(issued(other).origin_at_issue,unknown);
    step(e,'check',check);
    assert.equal(issued(e).origin_at_issue,'known_assisted');
    const req=request(e);
    e.db.execTrusted("CREATE TEMP TRIGGER fail_score AFTER INSERT ON assessment_attempt_order BEGIN SELECT RAISE(ABORT,'stop'); END");
    assert.throws(()=>svc(e).submit(e.owner,e.sessionId,req),/stop/);
    assert.deepEqual(outcomes(e),[]);
    assert.equal(issued(e).final_origin,null);
    e.db.execTrusted('DROP TRIGGER fail_score');
    const result=svc(e).submit(e.owner,e.sessionId,req);
    assert.ok(result.kind==='graded' && result.response.correct);
    const fresh=reopen();
    try {
      assert.deepEqual(svc(fresh).submit(fresh.owner,fresh.sessionId,req),result);
      assert.deepEqual(outcomes(fresh),[{questionId:question,correct:true,origin:'known_assisted'}]);
      step(fresh,'continue',{type:'consume'});
      assert.equal(issued(fresh).final_origin,'known_assisted');
      assert.equal(issued(fresh).attempt_sequence,1);
      assert.equal(prior(fresh).attempted,true);
      assert.doesNotMatch(JSON.stringify(exportAuthorizedLearner(fresh.db,fresh.owner)),
        /known_assisted|origin_at_issue|final_origin|:exposure:|aidV1|definition_seal|mapping_id/);
      deleteAuthorizedLearner(fresh.db,fresh.owner);
      assert.throws(()=>outcomes(fresh));
      assert.equal(issued(other).origin_at_issue,unknown);
      for(const t of ['instruction_commands','instruction_exposures','instruction_checks','assessment_attempts']){
        assert.equal(e.db.prepare('SELECT count(*) n FROM '+t+' WHERE learner_id=?').get(e.owner.learnerId)?.n,0);
      }
    } finally {fresh.db.close();}
  }));

for(const shared of [false,true]) test('05–09: own disclosure, prior display, equivalent group vs family '+shared,()=>
  fixture(curriculum(undefined,shared),e=>{
    step(e,'start',guide);
    assert.equal(prior(e).identical,false);
    assert.equal(prior(e).family,false);
    step(e,'check',check);
    assert.equal(issued(e).origin_at_issue,unknown);
    const recovered=svc(e).issueOrRecover(e.owner,e.sessionId,objective,e.now,10000);
    assert.equal(recovered.questionIssueId,issued(e).issue_id);
    assert.equal(prior(e).identical,true);
    assert.equal(prior(e).attempted,false);
    assert.equal(prior(e,'demo:question:lamp-order').equivalent,true);
    assert.equal(prior(e,'demo:question:lamp-order').family,shared);
    assert.equal(issued(e).origin_at_issue,unknown);
    svc(e).submit(e.owner,e.sessionId,request(e));
    step(e,'continue',{type:'consume'});
    step(e,'check',check);
    assert.equal(e.db.prepare('SELECT count(*) n FROM instruction_checks WHERE issue_id<>?').get(recovered.questionIssueId)?.n,1);
    assert.equal(e.db.prepare("SELECT count(*) n FROM instruction_checks WHERE origin_at_issue<>'legacy_independence_unknown'").get()?.n,0);
  }));

test('10–12,21: competing resource writer serializes and late unknown disclosure cannot change a result',()=>
  fixture(curriculum(),(e,other,reopen)=>{
    step(e,'start',guide);
    step(e,'check',check);
    const second=reopen();
    try {
      const disclose=()=>writeTransaction(second.db,()=>recordUnclassifiedResource(second.db,second.owner,second.index,second.now));
      disclose();
      assert.ok(prior(e).objectiveUnknown && prior(e).globalUnknown);
      assert.equal(prior(other).globalUnknown,false);
      // Interleave a real competing writer exactly after the attempt insert.
      const raw=new DatabaseSync(e.db.filename);
      const writer=new StudentDatabase(raw,e.db.filename);
      let competed=false;
      try {
        raw.function('compete',()=>{
          assert.throws(disclose,/locked|BUSY/i);
          competed=true;
          return 0;
        });
        raw.exec('CREATE TEMP TRIGGER compete AFTER INSERT ON assessment_attempts BEGIN SELECT compete(); END');
        const owner=new SyntheticIdentityResolver(writer,{bindingKey:SYNTHETIC_LEARNERS[0].bindingKey,
          secret:SYNTHETIC_STORAGE_SECRET}).resolve();
        svc({...e,db:writer,owner}).submit(owner,e.sessionId,request(e));
      } finally { writer.close(); }
      assert.ok(competed);
      const before=outcomes(e);
      assert.equal(before[0].origin,unknown);
      disclose();
      assert.deepEqual(outcomes(second),before);
      assert.equal(e.db.prepare("SELECT count(*) n FROM instruction_exposures WHERE family_key='coverage_from_creation'").get()?.n,0);
    } finally {second.db.close();}
  }));

test('13,22: a changed curriculum or protected definition cannot inherit a positive receipt',()=>
  fixture(curriculum(),e=>{
    step(e,'start',worked);
    const changed=new CurriculumIndex(loadSyntheticPackage(JSON.stringify(fictionalInstructionPackage()),i=>{
      const defs=structuredClone(syntheticAssessmentDefinitions(i));
      defs[0].feedback.correct.en='Changed synthetic feedback.';
      return {assessment:AssessmentCatalog.synthetic(i,defs)};
    }));
    for(const index of [changed,curriculum('facing')]){
      const sessionId=createLearningSession(e.db,e.owner,index,scope,1000,60000).sessionId;
      const fresh={...e,index,sessionId};
      step(fresh,'start',guide);
      step(fresh,'check',check);
      assert.equal(issued(fresh).origin_at_issue,unknown);
      const catalog=AssessmentCatalog.synthetic(index,[index.instructionalCatalogs()!.assessment!.get(question)]);
      const current=new AssessmentService(e.db,new LearningService(e.db,SYNTHETIC_LEDGER,()=>e.now),catalog);
      current.submit(e.owner,sessionId,request(fresh));
    }
  }));

test('P4 prior disclosure in a different session is captured once; later teaching never changes an ordinary score',()=>
  fixture(curriculum(),e=>{
    const ordinary=svc(e).issueOrRecover(e.owner,e.sessionId,objective,e.now,5000);
    svc(e).submit(e.owner,e.sessionId,{questionId:ordinary.questionId,questionIssueId:ordinary.questionIssueId,
      answer:{kind:'choice',optionId:'marked-side'},clientRequestId:randomUUID()});
    assert.equal(outcomes(e)[0].origin,unknown);
    step(e,'start',worked);
    assert.equal(outcomes(e)[0].origin,unknown);
    const later={...e,sessionId:createLearningSession(e.db,e.owner,e.index,scope,1000,60000).sessionId};
    step(later,'start',guide);
    step(later,'check',check);
    assert.equal(issued(later).origin_at_issue,'known_assisted');
    svc(later).submit(later.owner,later.sessionId,request(later));
    assert.equal(outcomes(e)[0].origin,'known_assisted');
    assert.equal(outcomes(e).length,1);
  }));

test('P4 changed definition after assisted issuance rejects grading without losing prior evidence',()=>
  fixture(curriculum(),e=>{
    step(e,'start',worked);
    step(e,'check',check);
    const defs=structuredClone(syntheticAssessmentDefinitions(e.index));
    defs[0].feedback.correct.en='Different feedback.';
    const replacement=new AssessmentService(e.db,new LearningService(e.db,SYNTHETIC_LEDGER,()=>e.now),
      AssessmentCatalog.synthetic(e.index,defs));
    const req=request(e);
    assert.throws(()=>replacement.submit(e.owner,e.sessionId,req),/definition changed/);
    assert.deepEqual(outcomes(e),[]);
    assert.equal(issued(e).origin_at_issue,'known_assisted');
    assert.equal(issued(e).final_origin,null);
    svc(e).submit(e.owner,e.sessionId,req);
    assert.equal(outcomes(e)[0].origin,'known_assisted');
  }));

test('P4 shared family: changing a sibling definition cannot erase or transfer the issued assistance',()=>
  fixture(curriculum(undefined,true),e=>{
    step(e,'start',worked);
    step(e,'check',check);
    const pkg=fictionalInstructionPackage();
    pkg.instruction.alignments[1].exposureFamily=pkg.instruction.alignments[0].exposureFamily;
    const index=new CurriculumIndex(loadSyntheticPackage(JSON.stringify(pkg),i=>{
      const defs=structuredClone(syntheticAssessmentDefinitions(i));
      const sibling=defs.find(d=>d.questionId==='demo:question:lamp-order')!;
      sibling.feedback={...sibling.feedback,correct:{en:'Changed sibling.',mr:sibling.feedback.correct.mr}};
      return {...fictionalAuthorities(i),activities:undefined,assessment:AssessmentCatalog.synthetic(i,defs)};
    }));
    assert.equal(index.digest,e.index.digest);
    const catalog=AssessmentCatalog.synthetic(index,[index.instructionalCatalogs()!.assessment!.get(question)]);
    const current=new AssessmentService(e.db,new LearningService(e.db,SYNTHETIC_LEDGER,()=>e.now),catalog);
    current.submit(e.owner,e.sessionId,request(e));
    assert.equal(outcomes({...e,index})[0].origin,'known_assisted');
    const later={...e,index,sessionId:createLearningSession(e.db,e.owner,index,scope,1000,60000).sessionId};
    step(later,'start',guide);
    step(later,'check',{type:'issue',question:'demo:question:lamp-order'});
    assert.equal(issued(later).origin_at_issue,unknown);
  }));

for (const variant of ['shared sibling','encouragement','Marathi material','Marathi question'] as const) {
  test('R1 unknown through reconciliation: '+variant,()=>{
    const pkg=fictionalInstructionPackage();
    const material=variant==='Marathi material'?'demo:instruction:small-clue-mr':hint.material;
    pkg.instruction.materials.find(m=>m.id===material)!.exposure=['demo:exposure:facing'];
    if(variant==='encouragement') {
      pkg.records.find(r=>r.recordKey==='demo:knowledge:lamp-hint-en')!.text='Take a short break if you need one.';
    }
    const sibling=variant==='shared sibling';
    const index=sibling?curriculum('facing',true):new CurriculumIndex(loadSyntheticPackage(JSON.stringify(pkg),fictionalAuthorities));
    return fixture(index,e=>{
      step(e,'start',guide);
      step(e,'help',{...hint,material});
      const target=variant==='Marathi question'?{...e,sessionId:createLearningSession(e.db,e.owner,index,
        {...scope,requestedLanguage:'mr'},1000,60000).sessionId}:e;
      if(target!==e) step(target,'start',guide);
      const id=sibling?'demo:question:lamp-order':question;
      assert.equal(prior(target,id).family,true);
      step(target,'check',{type:'issue',question:id});
      const issue=issued(target);
      const answer=sibling?{...request(target),questionId:id as QuestionId,
        answer:{kind:'arrangement' as const,itemIds:['look','name']}}:request(target);
      const result=svc(target).submit(target.owner,target.sessionId,answer);
      assert.ok(result.kind==='graded' && result.response.correct);
      const graded=outcomes(target).find(o=>o.questionId===id)!;
      step(target,'continue',{type:'consume'});
      assert.deepEqual([issue.origin_at_issue,graded.origin,issued(target).final_origin],[unknown,unknown,unknown]);
      if(variant!=='Marathi question') assert.equal(aidPins(index,index.instruction()!.materials.find(m=>m.id===material)!),undefined);
    });
  });
}

test('R1 exact association excludes changed definitions and siblings even on fresh disclosure',()=>{
  const pkg=fictionalInstructionPackage();
  pkg.instruction.alignments[1].exposureFamily=pkg.instruction.alignments[0].exposureFamily;
  const original=curriculum(undefined,true);
  const material=pkg.instruction.materials.find(m=>m.id===worked.material)!;
  assert.equal(aidPins(original,material)?.length,1);
  const changed=new CurriculumIndex(loadSyntheticPackage(JSON.stringify(pkg),i=>{
    const defs=structuredClone(syntheticAssessmentDefinitions(i));
    defs[0].feedback.correct.en='Changed synthetic feedback.';
    return {...fictionalAuthorities(i),activities:undefined,assessment:AssessmentCatalog.synthetic(i,defs)};
  }));
  assert.equal(changed.digest,original.digest);
  assert.equal(aidPins(changed,material),undefined);
});
