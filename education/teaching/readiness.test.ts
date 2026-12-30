import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createStudentServer } from '../studentServer';
import { instructionBody } from '../../fixtures/education/instruction-api.synthetic';
import { CurriculumTeachingService } from '../curriculum/teachingService';
import { syntheticApiCatalog } from '../../fixtures/education/api.synthetic';
import { setTimeout as wait } from 'node:timers/promises';
import { LocalOllamaProvider } from '../teacher';
import { ReadyTeachingModel } from './readiness';

async function until(condition: () => boolean) {
  for (let i = 0; i < 200; i++) {
    if (condition()) return;
    await wait(5);
  }
  assert.fail('Readiness transition timed out');
}

function fixture(timeout = 120_000) {
  const f = {
    now: 0, installed: true, resident: true, status: 200, offline: false,
    proof: '{"lit":true}', hang: false, aborted: 0, checks: 0,
    chats: [] as Array<{ model: string; messages: { content: string }[]; options: { num_predict: number } }>,
  };
  const fetcher: typeof fetch = async (url, init) => {
    assert.equal(init?.redirect, 'error');
    const signal = init!.signal!;
    const endpoint = String(url);
    assert.ok(endpoint.startsWith('http://127.0.0.1:11434/api/'));
    const models = [{ name: 'qwen3.5:4b' }];
    if (endpoint.endsWith('/ps')) {
      f.checks++;
      if (f.offline) throw Error('offline');
      return f.status === 200 ? Response.json({models:f.resident ? models : []}) : new Response(null,{status:f.status});
    }
    if (endpoint.endsWith('/tags')) return Response.json({models:f.installed ? models : [{name:'qwen3.5:9b'}]});
    assert.ok(endpoint.endsWith('/chat'));
    const body = JSON.parse(String(init!.body));
    f.chats.push(body);
    if (f.hang) return new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => { f.aborted++; reject(signal.reason); }, {once:true});
    });
    return Response.json({model:body.model,done:true,message:{role:'assistant',
      content:body.options.num_predict === 32 ? f.proof : 'synthetic result'}});
  };
  const model = new ReadyTeachingModel(new LocalOllamaProvider(fetcher, timeout), () => f.now);
  const ask = (signal?: AbortSignal) => model.generate('lesson', 'synthetic learner request', signal);
  const ready = () => until(() => model.state === 'ready');
  return {f, model, ask, ready};
}

test('one bounded structured proof even if already resident, no learner payload or idle polling', async t => {
  const {f,model,ask,ready} = fixture();
  t.after(() => model.stop());
  model.prepare();
  model.prepare();
  await assert.rejects(ask());
  await ready();
  assert.equal(f.checks,1);
  assert.equal(f.chats.length,1);
  assert.equal(f.chats[0].model,'qwen3.5:4b');
  assert.equal(f.chats[0].options.num_predict,32);
  assert.doesNotMatch(JSON.stringify(f.chats[0]),/learner request|keep_alive/);
  const first = ask();
  await assert.rejects(ask());
  assert.equal(await first,'synthetic result');
  assert.equal(f.chats.length,2);
});

test('missing approved model and invalid proof fail closed with bounded demand recovery', async t => {
  const {f,model,ask,ready} = fixture();
  t.after(() => model.stop());
  f.installed = false;
  model.prepare();
  await until(() => model.state === 'unavailable');
  await assert.rejects(ask());
  assert.equal(f.checks,1);
  assert.equal(f.chats.length,0);
  f.installed = true;
  f.proof = '{"lit":false}';
  f.now = 5000;
  await assert.rejects(ask());
  await until(() => model.state === 'unavailable');
  f.proof = '{"lit":true}';
  f.now = 14999;
  await assert.rejects(ask());
  assert.equal(f.checks,2);
  f.now++;
  await assert.rejects(ask());
  await ready();
  assert.equal(await ask(),'synthetic result');
});

test('eviction, service outage and restart require fresh proof before forwarding learner data', async t => {
  const {f,model,ask,ready} = fixture();
  t.after(() => model.stop());
  model.prepare();
  await ready();
  f.resident = false;
  await assert.rejects(ask());
  await ready();
  assert.deepEqual(f.chats.map(c => c.options.num_predict),[32,32]);
  f.resident = true;
  f.offline = true;
  await assert.rejects(ask());
  assert.equal(model.state,'unavailable');
  f.offline = false;
  f.now += 5000;
  await assert.rejects(ask());
  await ready();
  assert.equal(await ask(),'synthetic result');
});

test('unsupported residency uses finite freshness, redirects fail closed', async t => {
  const {f,model,ask,ready} = fixture();
  t.after(() => model.stop());
  f.status = 404;
  model.prepare();
  await ready();
  assert.equal(await ask(),'synthetic result');
  f.now += 240000;
  await assert.rejects(ask());
  await ready();
  f.status = 302;
  await assert.rejects(ask());
  assert.equal(model.state,'unavailable');
});

for (const reason of ['cancel','timeout']) test(reason+' drains without concurrent submissions then reproves capacity', async t => {
  const {f,model,ask,ready} = fixture(reason === 'timeout' ? 50 : 120000);
  t.after(() => model.stop());
  model.prepare();
  await ready();
  f.hang = true;
  const controller = new AbortController();
  const pending = assert.rejects(ask(controller.signal),reason === 'timeout' ? /too long/ : /cancelled/);
  await until(() => f.chats.length === 2);
  if (reason === 'cancel') controller.abort();
  await until(() => f.aborted === 1);
  await pending;
  assert.equal(model.state,'draining');
  await Promise.all(Array.from({length:10}, () => assert.rejects(ask())));
  assert.equal(f.chats.length,2);
  f.hang = false;
  f.now += 5000;
  await assert.rejects(ask());
  await ready();
  assert.equal(await ask(),'synthetic result');
  assert.deepEqual(f.chats.map(c => c.options.num_predict),[32,512,32,512]);
});

test('stop aborts pending preparation and cannot be reversed by late cleanup', async () => {
  const {f,model,ask} = fixture();
  f.hang = true;
  model.prepare();
  await until(() => f.chats.length === 1);
  model.stop();
  await until(() => f.aborted === 1);
  await assert.rejects(ask());
  model.prepare();
  assert.equal(model.state,'stopped');
  assert.equal(f.chats.length,1);
});

test('listener and reviewed navigation remain available during preparation without committing failed generation', async t => {
  const {f,model} = fixture();
  f.hang = true;
  const dir = await mkdtemp(path.join(tmpdir(),'myra-readiness-'));
  const config = { studentDataDir: path.join(dir,'Learn with MYRA Student'), localModel:model,
    bindingKey:'test', identitySecret:Buffer.alloc(32,1), ledgerSecret:Buffer.alloc(32,2), provisionSyntheticLearner:true };
  const server = createStudentServer({port:0,syntheticApi:config});
  t.after(async () => {
    if (server.server.listening) await server.close();
    await rm(dir,{recursive:true,force:true});
  });
  const base = await server.listen() + '/api/education/v1/sessions';
  await until(() => f.chats.length === 1);
  const headers = {'x-myra-student-launch':server.capability,'content-type':'application/json'};
  const post = (url:string,input:unknown) => fetch(url,{method:'POST',headers,body:JSON.stringify(input)});
  const session = await (await post(base,{requestedLanguage:'en',topicId:'demo:topic:lamp-globe-model'})).json();
  const route = base+'/'+session.sessionId+'/instruction';
  const read = async () => (await fetch(route,{headers})).json();
  const guide = await (await post(route,instructionBody(await read(),
    {kind:'start',objectiveId:'demo:objective:describe-light'},randomUUID()))).json();
  assert.equal(guide.display.kind,'material');
  const failure = await post(route,instructionBody(guide,{kind:'doubt',text:'Which side is lit?'},randomUUID()));
  assert.equal(failure.status,503);
  assert.equal((await failure.json()).error.code,'MODEL_UNAVAILABLE');
  assert.deepEqual(await read(),guide);
  const example = await (await post(route,instructionBody(guide,{kind:'doubt',text:'Give another example.'},randomUUID()))).json();
  assert.equal(example.display.purpose,'example');
  assert.equal(example.progressRevision,0);
  assert.equal(f.chats.length,1);
  await server.close();
  assert.equal(model.state,'stopped');
  assert.equal(f.aborted,1);

  const unused = fixture();
  const injected = createStudentServer({port:0,syntheticApi:{...config,localModel:unused.model,
    teacher:new CurriculumTeachingService(syntheticApiCatalog().index)}});
  await injected.listen();
  await injected.close();
  assert.equal(unused.model.state,'idle');
  assert.equal(unused.f.checks,0);
});
