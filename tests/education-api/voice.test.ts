import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import {createStudentServer as sourceServer} from '../../education/studentServer';
import type {Preview,Recognizer,Synthesizer} from '../../education/voice/types';
import {syntheticRecognizer} from '../../education/voice/stt';
import {randomUUID} from 'node:crypto';
const createServer:typeof sourceServer=process.env.MYRA_TEST_BUILT==='1'
 ?createRequire(import.meta.url)('../../dist/student-server.cjs').createStudentServer:sourceServer;
function audio(rate:number){
 const b=Buffer.from('524946462600000057415645666d74201000000001000100803e0000007d00000200100064617461020000000000','hex');
 b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);return b;
}
async function fixture(stt?:Recognizer,tts?:Synthesizer){
 const directory=await mkdtemp(path.join(tmpdir(),'voice-api-'));
 let now=Date.now();
 const server=createServer({port:0,syntheticApi:{studentDataDir:path.join(directory,'Learn with MYRA Student'),
 bindingKey:'synthetic-voice',ledgerSecret:Buffer.alloc(32,7),identitySecret:Buffer.alloc(32,8),
 teacher:new CurriculumTeachingService(syntheticApiCatalog().index,new TeachingEngine({async generate(){return JSON.stringify({explanation:'The marked side faces the fixed lamp.',responseLanguage:'en',questionCandidateIndex:0});}})), provisionSyntheticLearner:true,clock:()=>now,voice:{stt,...(tts?{tts}:{})}}});
 const origin=await server.listen(),auth={'x-myra-student-launch':server.capability};
 const post=(route:string,body:unknown)=>fetch(origin+'/api/education/v1'+route,{method:'POST',headers:{...auth,'content-type':'application/json'},body:JSON.stringify(body)});
 const session=await(await post('/sessions',{topicId:'demo:topic:lamp-globe-model',requestedLanguage:'en'})).json();
 const prefix='/sessions/'+session.sessionId;
 const hint=async()=> (await(await post(prefix+'/teaching',{conceptId:'demo:concept:lit-side',intent:'hint',hintLevel:1})).json()).turnId;
 return {server,origin,auth,prefix,post,hint,id:session.sessionId,advance:(ms:number)=>{now+=ms;},
 close:async()=>{await server.close();await rm(directory,{recursive:true,force:true});}};
}
for(const [lang,result] of [
 ['en',{outcome:'accepted',transcript:'Simulated English.'}],['mr',{outcome:'accepted',transcript:'काल्पनिक मजकूर'}],
 ['mixed',{outcome:'uncertain',transcript:'काल्पनिक text'}],['en',{outcome:'no_speech'}],
 ['mr',undefined]] as Array<[string,Preview|undefined]>){
 test('binary route '+lang+' '+(result?.outcome??'unavailable'),async()=>{
 const f=await fixture(result?syntheticRecognizer(result):undefined);
 try{
 const url=f.origin+'/api/education/v1'+f.prefix+'/voice/transcriptions';
 const init={method:'POST',headers:{...f.auth,'content-type':'audio/wav','x-myra-input-language':lang},body:new Uint8Array(audio(16000))};
 assert.equal((await fetch(url,{method:'POST'})).status,401);
 assert.equal((await fetch(url+'/draft',init)).status,404);
 assert.equal((await fetch(url,{headers:f.auth})).status,404);
 const r=await fetch(url,init);assert.equal(r.status,result?200:503);
 if(result){const data=await r.json();assert.equal(data.simulated,true);assert.equal(data.confirmationRequired,true);assert.equal(data.outcome,result.outcome);assert.equal(data.transcript,result.transcript);}
 }finally{await f.close();}
 });
}
test('speech authorizes committed hint and denies active and intervening protection',async()=>{
 let hold=false,release!:()=>void,entered!:()=>void;
 const started=new Promise<void>(r=>entered=r);
 const f=await fixture(undefined,{async speak(text){assert.ok(text.includes('marked side'));if(hold){entered();await new Promise<void>(r=>release=r);}return audio(22050);}});
 try{
 const turnId=await f.hint();assert.ok(turnId);
 const speak=()=>f.post(f.prefix+'/voice/speech',{turnId});
 assert.equal((await speak()).headers.get('content-language'),'en-US');
 hold=true;const pending=speak();await started;
 const run=await(await f.post('/activities/start',{sessionId:f.id,activityId:'demo:activity:lamp-practice'})).json();
 assert.ok(run.activityRunId);assert.equal((await speak()).status,503);
 assert.equal((await f.post('/activities/'+run.activityRunId+'/complete',{clientRequestId:randomUUID(),responses:[],completion:'incomplete'})).status,200);
 release();assert.equal((await pending).status,503);
 hold=false;const fresh=await f.hint();
 await fetch(f.origin+'/api/education/v1'+f.prefix+'/questions',{headers:f.auth});
 assert.equal((await f.post(f.prefix+'/voice/speech',{turnId:fresh})).status,503);
 f.advance(86400000);assert.equal((await speak()).status,409);
 }finally{release?.();await f.close();}
});
test('normal speech endpoint delivers validated WAV for a committed English turn',{skip:process.platform!=='win32'},async()=>{
 const f=await fixture();
 try{const turnId=await f.hint();const r=await f.post(f.prefix+'/voice/speech',{turnId});
 assert.equal(r.status,200);assert.equal(Buffer.from(await r.arrayBuffer()).toString('ascii',0,4),'RIFF');
 }finally{await f.close();}
});
import { CurriculumTeachingService } from '../../education/curriculum/teachingService';
import { TeachingEngine } from '../../education/teaching/engine';
import { syntheticApiCatalog } from '../../fixtures/education/api.synthetic';

test('committed replay does not restore an evicted turn',async()=>{
 const f=await fixture(undefined,{async speak(){return audio(22050);}});
 try{
 const body={message:'Explain the model.',clientRequestId:randomUUID()};
 const msg=()=>f.post(f.prefix+'/messages',body);
 const turn=await(await msg()).json();assert.ok(turn.turnId);
 for(let i=0;i<32;i++)assert.ok(await f.hint());
 assert.deepEqual(await(await msg()).json(),turn);
 assert.equal((await f.post(f.prefix+'/voice/speech',{turnId:turn.turnId})).status,503);
 }finally{await f.close();}
});
test('disconnect cancels recognition and shutdown waits for provider cleanup',async()=>{
 let entered!:()=>void,exited!:()=>void;
 let started=new Promise<void>(r=>entered=r), stopped=new Promise<void>(r=>exited=r);
 const f=await fixture({simulated:true,async recognize(_b,_l,s){
 entered();return new Promise<never>((_resolve,reject)=>s.addEventListener('abort',()=>{exited();reject(Error('aborted'));},{once:true}));}});
 const request=(signal?:AbortSignal)=>fetch(f.origin+'/api/education/v1'+f.prefix+'/voice/transcriptions',{
 method:'POST',headers:{...f.auth,'content-type':'audio/wav','x-myra-input-language':'en'},body:new Uint8Array(audio(16000)),signal});
 const owner=new AbortController();const pending=request(owner.signal).catch(()=>{});await started;owner.abort();await Promise.all([pending,stopped]);
 started=new Promise(r=>entered=r);stopped=new Promise(r=>exited=r);
 const second=request();await started;await Promise.all([f.close(),second,stopped]);
});
