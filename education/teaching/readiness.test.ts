import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { EducationError } from '../teacher';
import { ReadyTeachingModel } from './readiness';

async function until(condition: () => boolean) {
  for (let i = 0; i < 200; i++) {
    if (condition()) return;
    await wait(5);
  }
  assert.fail('Readiness transition timed out');
}

function fixture() {
  const f = {
    now: 0, installed: true, resident: true as boolean | undefined, offline: false,
    proof: '{"lit":true}', hang: false, aborted: 0, checks: 0,
    timeout: (): void => assert.fail('No pending inference'),
    chats: [] as Array<{ model: string; payload: string; tokens: number }>,
  };
  const model = new ReadyTeachingModel({
    async resident() {
      f.checks++;
      if (f.offline) throw new EducationError('OLLAMA_UNAVAILABLE', 'Offline', 503);
      return f.resident;
    },
    async generate(model, messages, signal, options) {
      if (!f.installed) throw new EducationError('MODEL_UNAVAILABLE', 'Missing model', 503);
      const tokens = options?.maxOutputTokens ?? 0;
      f.chats.push({ model, payload: JSON.stringify({ messages, options }), tokens });
      if (f.hang) return new Promise<never>((_, reject) => {
        const cancel = () => {
          f.aborted++;
          reject(new EducationError('CANCELLED', 'Request cancelled', 499));
        };
        signal!.addEventListener('abort', cancel, { once: true });
        f.timeout = () => {
          signal!.removeEventListener('abort', cancel);
          reject(new EducationError('TIMEOUT', 'Provider took too long', 504));
        };
      });
      return { model, explanation: tokens === 32 ? f.proof : 'synthetic result',
        latencyMs: 0, inputTokens: 0, outputTokens: 0, tokensPerSecond: null };
    },
  }, () => f.now);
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
  assert.equal(f.chats[0].tokens,32);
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
  assert.deepEqual(f.chats.map(c => c.tokens),[32,32]);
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

test('unsupported residency uses finite freshness, inspection failures fail closed', async t => {
  const {f,model,ask,ready} = fixture();
  t.after(() => model.stop());
  f.resident = undefined;
  model.prepare();
  await ready();
  assert.equal(await ask(),'synthetic result');
  f.now += 240000;
  await assert.rejects(ask());
  await ready();
  f.offline = true;
  await assert.rejects(ask());
  assert.equal(model.state,'unavailable');
});

for (const reason of ['cancel','timeout']) test(reason+' drains without concurrent submissions then reproves capacity', async t => {
  const {f,model,ask,ready} = fixture();
  t.after(() => model.stop());
  model.prepare();
  await ready();
  f.hang = true;
  const controller = new AbortController();
  const pending = assert.rejects(ask(controller.signal),reason === 'timeout' ? /too long/ : /cancelled/);
  await until(() => f.chats.length === 2);
  if (reason === 'cancel') controller.abort();
  else f.timeout();
  await pending;
  assert.equal(f.aborted, reason === 'cancel' ? 1 : 0);
  assert.equal(model.state,'draining');
  await Promise.all(Array.from({length:10}, () => assert.rejects(ask())));
  assert.equal(f.chats.length,2);
  f.hang = false;
  f.now += 5000;
  await assert.rejects(ask());
  await ready();
  assert.equal(await ask(),'synthetic result');
  assert.deepEqual(f.chats.map(c => c.tokens),[32,512,32,512]);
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

test('shutdown cancels active generation without scheduling another proof', async () => {
  const {f,model,ask,ready} = fixture();
  model.prepare();
  await ready();
  f.hang = true;
  const pending = assert.rejects(ask(), /cancelled/);
  await until(() => f.chats.length === 2);
  model.stop();
  await pending;
  f.now += 60_000;
  await assert.rejects(ask());
  assert.equal(f.aborted,1);
  assert.equal(model.state,'stopped');
  assert.equal(f.chats.length,2);
});
