import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {GuidedClassroom} from '../../src/student/classroom/GuidedClassroom';
import {createTeachingOwner, sessionInactive} from '../../src/student/classroom/teachingState';
import {instructionExamples as examples} from '../../fixtures/education/instruction-api.synthetic';
import {createEducationClient, InstructionError, AssessmentError} from '../../src/student/api/educationClient';
import {instructionOwner} from '../../src/student/classroom/instructionState';
import {createSessionOwner} from '../../src/student/classroom/sessionState';
import type {Established} from '../../src/student/classroom/teachingState';
import type {InstructionView, PostInstructionRequest} from '../../shared/education/instruction.v1';

const chapter = {chapterId:'demo:chapter:lamp-globe',label:'Lamp'} as const;
const topicId = 'demo:topic:lamp-globe-model';
const objectiveId = 'demo:objective:describe-light';
const room:Established = {status:'established',session:{sessionId:examples.uninitialized.sessionId,
  requestedLanguage:'en',startedAt:'2026-01-01T00:00:00.000Z',state:'active',topicId},
  context:{page:{level:'topic',chapter,topic:{topicId,title:'Lamp',objectiveIds:[objectiveId]},
    subject:{subjectId:'demo:subject:science',label:'Science',chapters:[chapter]}},
    detail:{topicId,title:'Lamp',chapterId:chapter.chapterId,objectives:[{topicId,objectiveId,description:'Observe'}],
      references:[],concepts:[],lessonIds:[]}}};
const signal = new AbortController().signal;
const unexpected = ():never => assert.fail('unexpected operation');

test('inactive practice can leave the classroom, ambiguous issuance keeps the question protected',async()=>{
  for (const reason of ['inactive','unconfirmed'] as const) {
    const client = createEducationClient('test',signal);
    const teaching = createTeachingOwner(room,{teach:unexpected,answer:unexpected,
      async question(){throw new AssessmentError(reason);}});
    await teaching.practice!.issue();
    const html = renderToStaticMarkup(React.createElement(GuidedClassroom,{
      state:room,teaching,client,teacher:null,back:unexpected,release:unexpected,practice:unexpected,
    }));
    assert.equal(sessionInactive(teaching.snapshot()),reason==='inactive');
    assert.equal(html.includes('Choose another topic or language'),reason==='inactive');
    if (reason==='unconfirmed') assert.match(html,/Return to Practice/);
    teaching.dispose();
  }
});

test('canonical launch-protected GET and POST, bounded output and foreign session rejection',async t=>{
  let data:unknown = examples.uninitialized;
  const calls:RequestInit[] = [];
  t.mock.method(globalThis,'fetch',async (url:string,init:RequestInit)=>{
    assert.equal(url,'/api/education/v1/sessions/'+room.session.sessionId+'/instruction');
    assert.equal(new Headers(init.headers).get('x-myra-student-launch'),'synthetic');
    assert.equal(init.mode,'same-origin');
    assert.equal(init.redirect,'error');
    assert.equal(init.cache,'no-store');
    calls.push(init);
    return Response.json(data);
  });
  const api = createEducationClient('synthetic',signal);
  assert.deepEqual(await api.instruction(room,signal),data);
  assert.equal(calls[0].body,undefined);
  data = examples.guidingPrompt;
  await api.instruction(room,signal,examples.start.request);
  assert.deepEqual(JSON.parse(String(calls[1].body)),examples.start.request);
  assert.deepEqual(calls.map(c=>c.method),['GET','POST']);
  for(data of [{...examples.guidingPrompt,sessionId:'foreign'}, {...examples.guidingPrompt,controls:['unlock']},
    {...examples.guidingPrompt,privateField:true},'x'.repeat(32769)]) {
    await assert.rejects(api.instruction(room,signal),InstructionError);
  }
  await assert.rejects(api.instruction(room,signal,{...examples.start.request,clientRequestId:'invalid'}));
  assert.equal(calls.length,6);
});

test('lost command has one explicit exact replay then GET, stale controls cannot submit',async()=>{
  const requests:PostInstructionRequest[] = [];
  let reads = 0;
  const owner = instructionOwner(room,{answer:unexpected,async instruction(_r,_s,input){
    if (!input) return ++reads===1 ? examples.uninitialized : examples.guidingPrompt;
    requests.push(input);
    if(requests.length===1) throw new InstructionError('lost');
    return examples.guidingPrompt;
  }},unexpected);
  await owner.refresh();
  const v = owner.snapshot().view!;
  await owner.send(v,{kind:'finish'});
  await owner.send(v,{kind:'start',objectiveId});
  assert.equal(requests.length,1);
  assert.equal(owner.snapshot().retry,true);
  await owner.retry();
  assert.equal(requests[0],requests[1]);
  assert.equal(requests[0].expectedStepId,null);
  assert.equal(requests[0].expectedRevision,0);
  assert.equal(reads,2);
  await owner.send(v,{kind:'start',objectiveId});
  assert.equal(requests.length,2);
});

test('instruction clarification and model failure preserve step via GET without resubmission',async t=>{
  for(const [status,code,pattern] of [[422,'CONTENT_UNAVAILABLE',/Which part/],[503,'MODEL_UNAVAILABLE',/AI may/]] as const){
    let posts = 0;
    const mock=t.mock.method(globalThis,'fetch',async (_url:string,init:RequestInit)=>{
      if(!init.body) return Response.json(examples.guidingPrompt);
      posts++;
      return Response.json({error:{code,message:'Which part shall we revisit?'}},{status});
    });
    const owner=instructionOwner(room,createEducationClient('synthetic',signal),unexpected);
    await owner.refresh();
    await owner.send(owner.snapshot().view!,{kind:'doubt',text:'Explain that again.'});
    assert.deepEqual(owner.snapshot().view,examples.guidingPrompt);
    assert.match(owner.snapshot().message!,pattern);
    assert.equal(posts,1);
    mock.mock.restore();
  }
});

test('422 uncertainty recovers original issue, revised answer gets new identity and reconciliation is read only',async()=>{
  let view:InstructionView = examples.assessment;
  const ids:string[]=[];
  const owner=instructionOwner(room,{async instruction(_r,_s,input){
    assert.equal(input,undefined);
    return view;
  },async answer(_s,_t,q,input){
    assert.equal(input.questionIssueId,q.questionIssueId);
    ids.push(input.clientRequestId);
    if(ids.length===1) throw new AssessmentError('clarify');
    view=examples.recorded;
    return {questionId:q.questionId,correct:false,feedback:'Look again.',progressRevision:1};
  }},unexpected);
  await owner.refresh();
  const d=owner.snapshot().view!.display;
  assert.ok(d.kind==='assessment');
  await owner.submit(d.question,{kind:'text',text:'unsure'});
  assert.equal(ids.length,1);
  assert.match(owner.snapshot().message!,/not graded/);
  assert.equal(owner.snapshot().view?.progressRevision,0);
  await owner.submit(d.question,{kind:'text',text:'away'});
  assert.notEqual(ids[0],ids[1]);
  assert.deepEqual(owner.snapshot().view,examples.recorded);
});

test('session replacement changes teaching language and discards late responses',async()=>{
  const sessions=createSessionOwner({async createSession(input){
    return {...room.session,requestedLanguage:input.requestedLanguage,sessionId:`session:${crypto.randomUUID()}` as const};
  }});
  await sessions.start(room.context);
  const current=sessions.snapshot();
  assert.ok(current.status==='established');
  let finish!:(view:InstructionView)=>void;
  let caller!:AbortSignal;
  const owner=instructionOwner(current,{answer:unexpected,instruction:(_r,s)=>{
    caller=s;
    return new Promise(resolve=>{finish=resolve;});
  }},unexpected);
  const pending=owner.refresh();
  owner.dispose();
  sessions.release(current.session);
  await sessions.start({...room.context,language:'mr'});
  finish(examples.guidingPrompt);
  await pending;
  const next=sessions.snapshot();
  assert.ok(next.status==='established' && next.session.requestedLanguage==='mr');
  assert.notEqual(next.session.sessionId,current.session.sessionId);
  assert.ok(caller.aborted);
  assert.equal(owner.snapshot().view,undefined);
});

test('late answer feedback cannot appear beside a replacement issue',async()=>{
  const display = examples.assessment.display;
  assert.ok(display.kind === 'assessment');
  const replacement:InstructionView = {...examples.assessment, revision:4,stepId:`step:${crypto.randomUUID()}`,
    display:{kind:'assessment',question:{...display.question,questionIssueId:`issue:${crypto.randomUUID()}`}}};
  let read=0;
  const owner=instructionOwner(room,{async instruction(){ return ++read===1 ? examples.assessment : replacement; },
    async answer(_s,_t,q){return {questionId:q.questionId,feedback:'Earlier result',correct:true,progressRevision:1};}},unexpected);
  await owner.refresh();
  await owner.submit(display.question,{kind:'text',text:'fictional'});
  assert.equal(owner.snapshot().view,replacement);
  assert.equal(owner.snapshot().message,undefined);
});

test('a protected replacement clears draft clarification and prior answer material',async()=>{
  const d = examples.assessment.display;
  assert.ok(d.kind==='assessment');
  let read=0;
  const owner=instructionOwner(room,{async instruction(){return ++read===1 ? examples.assessment :
    {...examples.assessment,display:{kind:'notice',reason:'protected_hold'},controls:[]};},
    async answer(){throw new AssessmentError('clarify');}},unexpected);
  await owner.refresh();
  await owner.submit(d.question,{kind:'text',text:'unsure'});
  assert.equal(owner.snapshot().previous,undefined);
  assert.equal(owner.snapshot().message,undefined);
  assert.equal(owner.snapshot().view?.display.kind,'notice');
});
