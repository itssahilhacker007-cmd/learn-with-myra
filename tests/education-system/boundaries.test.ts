import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { request as httpRequest } from 'node:http';
import type { Preview } from '../../education/voice/types';
import { fixture, explanation, message, hint, choice, incomplete, latch, wave } from './harness';

for (const boundary of ['question','activity']) {
  test('SYS15–17 learner-wide ' + boundary + ' withholds unrestricted teaching and speech', async t => {
    const f = await fixture(t);
    const p = '/sessions/' + await f.session();
    const turn = await f.json(p + '/messages',message());
    const other = await f.session();
    if (boundary === 'question') await f.json('/sessions/' + other + '/questions');
    else await f.start(other);
    for (const [route,body] of [['/messages',message()],['/teaching',hint]] as const) {
      const safe = await f.json(p + route,body);
      assert.equal(safe.explanationReview,'system_fallback');
      assert.notEqual(safe.explanation,explanation);
      assert.deepEqual(safe.verifiedRefs,[]);
    }
    await f.json(p + '/voice/speech',{turnId:turn.turnId},503);
    assert.equal(f.calls.length,1);
  });
}

test('SYS18 committed unrestricted teaching replay after an entire activity lifecycle', async t => {
  const f = await fixture(t);
  const id = await f.session(), route = '/sessions/' + id + '/messages';
  const body = message();
  const first = await f.json(route,body);
  assert.equal(first.explanation,explanation);
  const run = await f.start(id);
  await f.json(route,body,409);
  await f.json('/activities/' + run.activityRunId + '/complete',incomplete());
  const replay = await f.request(route,body);
  const replayBody = await replay.json();
  assert.ok(replay.status === 409, 'Expected HTTP 409 after protection epoch changed; got HTTP ' + replay.status
    + ', original turn returned=' + (replayBody.turnId === first.turnId && replayBody.explanation === first.explanation));
});

test('SYS18 late inference, late synthesis and speech replay after intervening activity', {timeout:10000}, async t => {
  const infer = latch(), synth = latch(), finish = latch();
  const f = await fixture(t, {
    async generate() { infer.release(); await finish.promise; return JSON.stringify({explanation,responseLanguage:'en'}); },
    tts:{async speak(){ synth.release(); await finish.promise; return wave(22050); }},
  });
  const id = await f.session(), p = '/sessions/' + id;
  const turn = await f.json(p + '/teaching',hint);
  const speech = () => f.request(p + '/voice/speech',{turnId:turn.turnId});
  const speaking = speech(), teaching = f.request(p + '/messages',message());
  try {
    await Promise.all([infer.promise,synth.promise]);
    const run = await f.start(id);
    await f.json('/activities/' + run.activityRunId + '/complete',incomplete());
  } finally { finish.release(); }
  assert.equal((await teaching).status,409);
  assert.equal((await speaking).status,503);
  assert.equal((await speech()).status,503);
});

test('SYS19 default recognizer is unavailable after authorization and creates no learning record', async t => {
  const f = await fixture(t);
  const id = await f.session();
  assert.equal((await fetch(f.base + '/sessions/'+id+'/voice/transcriptions',{method:'POST'})).status,401);
  const unavailable = await f.transcribe(id);
  assert.equal(unavailable.status,503);
  assert.equal((await unavailable.json()).error.code,'SERVICE_UNAVAILABLE');
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM idempotency_ledger').get()!.n,0);
});

test('SYS20–21 preview, correction and explicit submission across teaching and assessment', async t => {
  let preview: Preview = {outcome:'accepted',transcript:'Simulated words'};
  const f = await fixture(t,{stt:{simulated:true,async recognize(){return preview;}}});
  const id = await f.session(), p = '/sessions/'+id;
  async function recognize() {
    const r = await f.transcribe(id);
    assert.equal(r.status,200);
    const value = await r.json();
    assert.deepEqual([value.simulated,value.confirmationRequired,value.outcome,value.transcript],[true,true,preview.outcome,preview.transcript]);
    return value;
  }
  await recognize();
  assert.equal(f.calls.length,0);
  await f.json(p+'/messages',{...message(),message:'Explain the corrected fictional model.'});
  assert.equal(f.calls.length,1);
  const q = await f.json(p+'/questions');
  for (const value of [{outcome:'no_speech'},{outcome:'uncertain',transcript:'Maybe the side'},{outcome:'accepted',transcript:'marked-side'}] as const) {
    preview = value;
    await recognize();
    assert.deepEqual(await f.json(p+'/questions'),q);
    assert.equal(f.db.prepare('SELECT count(*) AS n FROM assessment_attempts').get()!.n,0);
  }
  const confirmed = {questionId:q.questionId,answer:{kind:'choice',optionId:preview.transcript},clientRequestId:randomUUID()};
  await f.json(p+'/answers',confirmed,400);
  assert.equal((await f.json(p+'/answers',{...confirmed,questionIssueId:q.questionIssueId})).correct,true);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM assessment_attempts').get()!.n,1);
});

test('SYS22–23 only an owned current English turn yields audio; readable text survives refusal', async t => {
  const spoken: string[] = [];
  const mixedText = 'The fixed lamp या नमुन्यात दिसत आहे.';
  const f = await fixture(t,{tts:{async speak(text){spoken.push(text);return wave(22050);}},
    async generate(){return JSON.stringify({explanation:mixedText,responseLanguage:'mixed'});}});
  const id = await f.session(), p = '/sessions/'+id;
  const turn = await f.json(p+'/teaching',hint);
  const body = {turnId:turn.turnId};
  const audio = await f.request(p+'/voice/speech',body);
  assert.equal(audio.status,200);
  assert.equal(audio.headers.get('content-language'),'en-US');
  assert.deepEqual(Buffer.from(await audio.arrayBuffer()),wave(22050));
  await f.json('/sessions/'+await f.session()+'/voice/speech',body,503);
  await f.json(p+'/voice/speech',{turnId:'turn:'+randomUUID()},503);
  f.advance(60001);
  await f.json(p+'/voice/speech',body,503);
  for (const lang of ['mr','mixed']) {
    const prefix = '/sessions/'+await f.session(lang);
    const response = lang === 'mr' ? await f.json(prefix+'/teaching',hint) : await f.json(prefix+'/messages',message());
    assert.equal(response.responseLanguage,lang);
    assert.ok(response.explanation.length);
    await f.json(prefix+'/voice/speech',{turnId:response.turnId},503);
  }
  assert.deepEqual(spoken,[turn.explanation]);
});

test('SYS25 restart preserves graded evidence, invalidates speech and enforces expiry', async t => {
  const f = await fixture(t);
  const id = await f.session(), p = '/sessions/'+id;
  const q = await f.json(p+'/questions');
  await f.json(p+'/answers',{questionIssueId:q.questionIssueId,questionId:q.questionId,answer:choice(),clientRequestId:randomUUID()});
  const progress = await f.json('/progress');
  const turn = await f.json(p+'/teaching',hint);
  const migrations = () => f.db.prepare('SELECT * FROM schema_migrations ORDER BY version').all();
  const before = migrations();
  assert.equal(before.length,4);
  f.closeObserver();
  await f.server.close();
  const second = await f.launch();
  assert.deepEqual(await second.json('/progress'),progress);
  assert.deepEqual(migrations(),before);
  await second.json(p+'/voice/speech',{turnId:turn.turnId},503);
  assert.ok((await second.json(p+'/teaching',hint)).turnId);
  f.closeObserver();
  await second.server.close();
  f.advance(3600001);
  const third = await f.launch();
  await third.json(p+'/teaching',hint,409);
  assert.deepEqual(await third.json('/progress'),progress);
});

test('SYS26 shutdown interrupts in-flight teaching and releases its database transaction', {timeout:10000}, async t => {
  const entered = latch(), cancelled = latch();
  const f = await fixture(t,{async generate(_payload,signal){
    entered.release();
    return new Promise<never>((_resolve,reject) => signal!.addEventListener('abort',()=>{cancelled.release();reject(Error('synthetic cancellation'));},{once:true}));
  }});
  const id = await f.session();
  const pending = f.request('/sessions/'+id+'/messages',message());
  await entered.promise;
  await Promise.all([f.server.close(),cancelled.promise]);
  assert.equal((await pending).status,504);
  assert.equal(f.server.server.listening,false);
  const row = f.db.prepare('SELECT state,response_status FROM idempotency_ledger').get()!;
  assert.deepEqual([row.state,row.response_status],['failed',504]);
  const restarted = await f.launch();
  assert.deepEqual(await restarted.json('/progress'),{revision:0,objectives:[],unlockedActivityIds:[]});
});

test('SYS27 separate synthetic identities isolate session, issue, activity, speech and progress', async t => {
  const f = await fixture(t), other = await f.launch('system-fixture-two');
  const id = await f.session(), p = '/sessions/'+id;
  const turn = await f.json(p+'/teaching',hint);
  const q = await f.json(p+'/questions');
  const body = {questionId:q.questionId,questionIssueId:q.questionIssueId,answer:choice(),clientRequestId:randomUUID()};
  assert.equal((await other.request(p+'/questions')).status,404);
  assert.equal((await other.request(p+'/answers',body)).status,404);
  await f.json(p+'/answers',body);
  assert.ok((await f.json('/progress')).revision > 0);
  const run = await f.start(id);
  assert.equal((await other.request('/activities/'+run.activityRunId+'/complete',incomplete())).status,404);
  const otherSession = await other.session();
  await other.json('/sessions/'+otherSession+'/voice/speech',{turnId:turn.turnId},503);
  assert.deepEqual(await other.json('/progress'),{revision:0,objectives:[],unlockedActivityIds:[]});
});

test('SYS28,30 isolated loopback runtime admits only authorized student HTTP traffic', async t => {
  const f = await fixture(t);
  assert.equal((await fetch(f.base+'/catalog')).status,401);
  assert.equal((await fetch(f.base+'/catalog',{headers:{...f.headers,origin:'http://127.0.0.1:9'}})).status,403);
  assert.equal((await fetch(f.base+'/catalog',{headers:f.headers,method:'HEAD'})).status,404);
  assert.equal((await f.request('/catalog/')).status,404);
  assert.equal((await fetch(f.origin+'/api/python/health',{headers:f.headers})).status,404);
  await new Promise<void>((resolve,reject)=>{
    const req = httpRequest(f.base+'/catalog',{headers:{...f.headers,Host:'example.invalid'}},r=>{
      r.resume(); try { assert.equal(r.statusCode,403); resolve(); } catch(e){reject(e);}
    }); req.on('error',reject); req.end();
  });
  await new Promise<void>((resolve,reject)=>{
    const req = httpRequest(f.origin,{headers:{...f.headers,Connection:'Upgrade',Upgrade:'websocket'}});
    req.once('upgrade',(_r,socket)=>{socket.destroy();reject(Error('Unexpected upgrade'));});
    req.once('response',r=>{r.resume();reject(Error('Expected closed socket'));});
    req.once('error',e=>{try{assert.equal((e as NodeJS.ErrnoException).code,'ECONNRESET');resolve();}catch(err){reject(err);}});
    req.end();
  });
});

test('SYS18 exact teaching replay follows the owner across sessions and runtime restart', async t => {
  const f = await fixture(t);
  const owner = await f.session();
  const route = '/sessions/' + owner + '/messages';
  const request = message();
  const original = await f.json(route, request);
  const other = await f.launch('system-fixture-two');
  const foreignRun = await other.start(await other.session());
  await other.json('/activities/' + foreignRun.activityRunId + '/complete', incomplete());
  assert.deepEqual(await f.json(route, request), original);
  await other.server.close();
  await f.server.close();
  const resumed = await f.launch();
  assert.deepEqual(await resumed.json(route, request), original);
  const secondSession = '/sessions/' + await resumed.session();
  const question = await resumed.json(secondSession + '/questions');
  await resumed.json(route, request, 409);
  await resumed.json(secondSession + '/answers', { questionId: question.questionId,
    questionIssueId: question.questionIssueId, answer: choice(), clientRequestId: randomUUID() });
  await resumed.json(route, request, 409);
  await resumed.server.close();
  const restarted = await f.launch();
  await restarted.json(route, request, 409);
  const conflict = await restarted.json(route, { ...request, message: 'A different fictional request.' }, 409);
  assert.equal(conflict.error.code, 'IDEMPOTENCY_CONFLICT');
  assert.equal(f.calls.length, 1);
  const fresh = await restarted.json(route, message());
  assert.notEqual(fresh.turnId, original.turnId);
  assert.equal(f.calls.length, 2);
});
