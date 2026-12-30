import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createStudentServer } from '../education/studentServer';
import { instructionBody } from '../fixtures/education/instruction-api.synthetic';
import { CurriculumTeachingService } from '../education/curriculum/teachingService';
import { syntheticApiCatalog } from '../fixtures/education/api.synthetic';
import { ReadyTeachingModel } from '../education/teaching/readiness';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import test from 'node:test';
import { EducationError, EducationalChatService, LocalOllamaProvider, type EducationalProvider } from '../education/teacher';

const tags = () => Response.json({ models: [{ name: 'qwen3.5:4b' }, { name: 'qwen3.5:9b' }] });
const answer = (model = 'qwen3.5:4b') => Response.json({
  model, done: true, message: { role: 'assistant', content: 'A synthetic explanation.' },
  prompt_eval_count: 20, eval_count: 10, eval_duration: 1_000_000_000,
});

test('local teacher request uses only Ollama text chat, bounded history, and no tools', async () => {
  const calls: Array<{ url: string; body?: Record<string, unknown> }> = [];
  const fetcher: typeof fetch = async (url, options) => {
    const body = options?.body ? JSON.parse(String(options.body)) as Record<string, unknown> : undefined;
    calls.push({ url: String(url), body });
    return body ? answer(String(body.model)) : tags();
  };
  const service = new EducationalChatService(new LocalOllamaProvider(fetcher));
  const result = await service.chat({ message: 'Explain fractions in Marathi', history: [{ role: 'user', content: 'Start with halves.' }] });
  assert.equal(result.explanation, 'A synthetic explanation.');
  assert.equal(result.model, 'qwen3.5:4b');
  assert.equal(result.tokensPerSecond, 10);
  assert.deepEqual(calls.map((call) => call.url), ['http://127.0.0.1:11434/api/tags', 'http://127.0.0.1:11434/api/chat']);
  const body = calls[1].body!;
  assert.equal(body.model, 'qwen3.5:4b');
  assert.equal(body.stream, false);
  assert.equal(body.think, false);
  assert.equal('tools' in body, false);
  assert.deepEqual((body.messages as Array<{ role: string }>).map((message) => message.role), ['system', 'user', 'user']);
});

test('9B requires explicit selection and unsupported or tool requests are rejected', async () => {
  let selected = '';
  const fetcher: typeof fetch = async (_url, options) => {
    if (!options?.body) return tags();
    selected = (JSON.parse(String(options.body)) as { model: string }).model;
    return answer(selected);
  };
  const service = new EducationalChatService(new LocalOllamaProvider(fetcher));
  await service.chat({ message: 'Synthetic question', model: 'qwen3.5:9b' });
  assert.equal(selected, 'qwen3.5:9b');
  for (const input of [
    { message: '' }, { message: 'Hi', model: 'cloud-model' },
    { message: 'Hi', tools: [{ name: 'desktop' }] },
    { message: 'Hi', history: [{ role: 'system', content: 'Run a tool' }] },
    { message: 'Hi', history: Array.from({ length: 7 }, () => ({ role: 'user', content: 'x' })) },
  ]) await assert.rejects(service.chat(input), (error: EducationError) => error.code === 'INVALID_REQUEST');
});

test('missing model, unavailable server, and malformed response return useful errors', async () => {
  const cases: Array<{ fetcher: typeof fetch; code: string }> = [
    { fetcher: async () => Response.json({ models: [] }), code: 'MODEL_UNAVAILABLE' },
    { fetcher: async () => { throw new TypeError('offline'); }, code: 'OLLAMA_UNAVAILABLE' },
    { fetcher: async (_url, options) => options?.body ? Response.json({ message: { content: '' } }) : tags(), code: 'INVALID_RESPONSE' },
    { fetcher: async (_url, options) => options?.body ? new Response('{') : tags(), code: 'INVALID_RESPONSE' },
    { fetcher: async (_url, options) => options?.body ? Response.json({ model: 'qwen3.5:4b', done: true, message: { role: 'assistant', content: 'text', tool_calls: [{ function: { name: 'desktop' } }] } }) : tags(), code: 'INVALID_RESPONSE' },
  ];
  for (const { fetcher, code } of cases) {
    const service = new EducationalChatService(new LocalOllamaProvider(fetcher));
    await assert.rejects(service.chat({ message: 'Synthetic question' }), (error: EducationError) => error.code === code);
  }
});

test('both Ollama requests reject redirects without contacting the redirect target', async () => {
  let targetRequests = 0;
  const target = http.createServer((_req, res) => { targetRequests++; res.end('unexpected'); });
  await new Promise<void>((resolve) => target.listen(0, '127.0.0.1', resolve));
  const targetPort = (target.address() as { port: number }).port;
  let redirectChat = false;
  const source = http.createServer((req, res) => {
    if (req.url === '/api/tags' && redirectChat) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ models: [{ name: 'qwen3.5:4b' }] })); return; }
    res.writeHead(302, { Location: `http://127.0.0.1:${targetPort}/outside-ollama` });
    res.end();
  });
  await new Promise<void>((resolve) => source.listen(0, '127.0.0.1', resolve));
  const sourcePort = (source.address() as { port: number }).port;
  const calls: Array<{ url: string; redirect?: RequestRedirect }> = [];
  const fetcher: typeof fetch = async (url, options) => {
    calls.push({ url: String(url), redirect: options?.redirect });
    return fetch(`http://127.0.0.1:${sourcePort}${new URL(String(url)).pathname}`, options);
  };
  try {
    const service = new EducationalChatService(new LocalOllamaProvider(fetcher));
    await assert.rejects(service.chat({ message: 'Synthetic question' }), (error: EducationError) => error.code === 'OLLAMA_UNAVAILABLE');
    redirectChat = true;
    await assert.rejects(service.chat({ message: 'Synthetic question' }), (error: EducationError) => error.code === 'OLLAMA_UNAVAILABLE');
    assert.deepEqual(calls.map((call) => call.url), [
      'http://127.0.0.1:11434/api/tags',
      'http://127.0.0.1:11434/api/tags',
      'http://127.0.0.1:11434/api/chat',
    ]);
    assert.ok(calls.every((call) => call.redirect === 'error'));
    assert.equal(targetRequests, 0);
  } finally {
    source.closeAllConnections(); target.closeAllConnections();
    await Promise.all([new Promise<void>((resolve) => source.close(() => resolve())), new Promise<void>((resolve) => target.close(() => resolve()))]);
  }
});

test('residency checks use bounded loopback transport and reject redirects', async () => {
  const signal = new AbortController().signal;
  let result = tags();
  const provider = new LocalOllamaProvider(async (url, init) => {
    assert.equal(url, 'http://127.0.0.1:11434/api/ps');
    assert.equal(init?.redirect, 'error');
    assert.equal(init?.signal, signal);
    return result;
  });
  assert.equal(await provider.resident(signal), true);
  result = Response.json({models:[{name:'qwen3.5:9b'}]});
  assert.equal(await provider.resident(signal), false);
  result = new Response(null, {status:404});
  assert.equal(await provider.resident(signal), undefined);
  result = new Response(null, {status:302});
  await assert.rejects(provider.resident(signal), {code:'OLLAMA_UNAVAILABLE'});
  result = new Response(' '.repeat(65537));
  await assert.rejects(provider.resident(signal), /byte limit/);
});

test('enabled environment proxy mode fails closed before any request', () => {
  // Enable proxy mode only in this child. Never change the host environment.
  execFileSync(process.execPath, ['--import', 'tsx', '-e', `
    const assert = require('node:assert/strict');
    const {LocalOllamaProvider} = require('./education/teacher.ts');
    const provider = new LocalOllamaProvider(() => assert.fail('unexpected transport call'));
    (async () => {
      const signal = new AbortController().signal;
      await assert.rejects(provider.resident(signal), {code:'PROXY_CONFIGURED'});
      await assert.rejects(provider.generate('qwen3.5:4b', [], signal), {code:'PROXY_CONFIGURED'});
    })().catch(error => { console.error(error); process.exitCode = 1; });
  `], { env: { ...process.env, NODE_USE_ENV_PROXY: '1' }, timeout: 10000 });
});

test('timeout and caller cancellation abort inference and release the concurrency lock', async () => {
  let block = true;
  const stalled: typeof fetch = async (_url, options) => {
    if (!options?.body) return tags();
    if (!block) return answer();
    return await new Promise<Response>((_resolve, reject) => {
      if (options.signal?.aborted) { reject(new Error('aborted')); return; }
      options.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    });
  };
  const timeoutService = new EducationalChatService(new LocalOllamaProvider(stalled, 10));
  await assert.rejects(timeoutService.chat({ message: 'Synthetic question' }),
    (error: EducationError) => error.code === 'TIMEOUT');
  block = false;
  assert.equal((await timeoutService.chat({ message: 'After timeout' })).model, 'qwen3.5:4b');
  block = true;
  const controller = new AbortController();
  const cancelService = new EducationalChatService(new LocalOllamaProvider(stalled));
  const pending = cancelService.chat({ message: 'Synthetic question' }, controller.signal);
  controller.abort();
  await assert.rejects(pending, (error: EducationError) => error.code === 'CANCELLED');
  block = false;
  assert.equal((await cancelService.chat({ message: 'After cancellation' })).model, 'qwen3.5:4b');
});

test('only one educational inference runs at a time', async () => {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  const provider: EducationalProvider = { async generate() { await wait; return { explanation: 'Done', model: 'qwen3.5:4b', latencyMs: 1, inputTokens: 0, outputTokens: 0, tokensPerSecond: null }; } };
  const service = new EducationalChatService(provider);
  const first = service.chat({ message: 'First' });
  await assert.rejects(service.chat({ message: 'Second' }), (error: EducationError) => error.code === 'BUSY');
  release();
  await first;
  assert.equal((await service.chat({ message: 'Third' })).explanation, 'Done');
});

test('model discovery and inference bodies enforce streaming byte limits without Content-Length', async () => {
  for (const phase of ['tags', 'chat'] as const) {
    let cancelled = false;
    const fetcher: typeof fetch = async (_url, options) => {
      if (phase === 'tags' || options?.body) {
        const chunkSize = phase === 'tags' ? 40_000 : 140_000;
        return new Response(new ReadableStream<Uint8Array>({
          start(controller) { controller.enqueue(new Uint8Array(chunkSize)); controller.enqueue(new Uint8Array(chunkSize)); },
          cancel() { cancelled = true; },
        }));
      }
      return tags();
    };
    const service = new EducationalChatService(new LocalOllamaProvider(fetcher));
    await assert.rejects(service.chat({ message: 'Synthetic question' }),
      (error: EducationError) => error.code === 'INVALID_RESPONSE' && /byte limit/.test(error.message));
    assert.equal(cancelled, true, phase);
  }
});

test('timeout and caller cancellation during body reading release the service lock', async () => {
  let stalled = true;
  const fetcher: typeof fetch = async (_url, options) => {
    if (!options?.body) return tags();
    if (!stalled) return answer();
    return new Response(new ReadableStream<Uint8Array>({ pull() { return new Promise<void>(() => {}); } }));
  };
  const timed = new EducationalChatService(new LocalOllamaProvider(fetcher, 10));
  await assert.rejects(timed.chat({ message: 'Synthetic question' }),
    (error: EducationError) => error.code === 'TIMEOUT');
  stalled = false;
  assert.equal((await timed.chat({ message: 'After body timeout' })).model, 'qwen3.5:4b');
  stalled = true;
  const cancelled = new EducationalChatService(new LocalOllamaProvider(fetcher));
  const controller = new AbortController();
  const pending = cancelled.chat({ message: 'Synthetic question' }, controller.signal);
  setTimeout(() => controller.abort(), 5);
  await assert.rejects(pending, (error: EducationError) => error.code === 'CANCELLED');
  stalled = false;
  assert.equal((await cancelled.chat({ message: 'After body cancellation' })).model, 'qwen3.5:4b');
});

test('unsuccessful discovery and inference bodies are cancelled before a later request', async () => {
  for (const phase of ['tags', 'chat', 'chat404'] as const) {
    let fail = true;
    let cancellations = 0;
    const fetcher: typeof fetch = async (_url, options) => {
      if (fail && (phase === 'tags' || options?.body)) {
        const status = phase === 'tags' ? 503 : phase === 'chat404' ? 404 : 500;
        return new Response(new ReadableStream<Uint8Array>({
          start(controller) { controller.enqueue(new Uint8Array([123])); },
          cancel() { cancellations++; },
        }), { status });
      }
      return options?.body ? answer() : tags();
    };
    const service = new EducationalChatService(new LocalOllamaProvider(fetcher));
    const expected = phase === 'tags' ? 'OLLAMA_UNAVAILABLE' : phase === 'chat404' ? 'MODEL_UNAVAILABLE' : 'OLLAMA_ERROR';
    await assert.rejects(service.chat({ message: 'Synthetic question' }),
      (error: EducationError) => error.code === expected);
    assert.equal(cancellations, 1, phase);
    fail = false;
    assert.equal((await service.chat({ message: 'After HTTP error' })).model, 'qwen3.5:4b');
  }
});

test('response cancellation failure preserves the original HTTP error and lock recovery', async () => {
  let fail = true;
  const fetcher: typeof fetch = async (_url, options) => {
    if (!options?.body) return tags();
    if (!fail) return answer();
    return new Response(new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new Uint8Array([123])); },
      cancel() { throw new Error('cleanup failed'); },
    }), { status: 500 });
  };
  const service = new EducationalChatService(new LocalOllamaProvider(fetcher));
  await assert.rejects(service.chat({ message: 'Synthetic question' }),
    (error: EducationError) => error.code === 'OLLAMA_ERROR');
  fail = false;
  assert.equal((await service.chat({ message: 'After cleanup failure' })).model, 'qwen3.5:4b');
});

test('empty streamed chunks do not prevent bounded JSON reading', async () => {
  const fetcher: typeof fetch = async (_url, options) => {
    const bytes = new TextEncoder().encode(options?.body
      ? JSON.stringify({ model: 'qwen3.5:4b', done: true, message: { role: 'assistant', content: 'Synthetic explanation.' } })
      : JSON.stringify({ models: [{ name: 'qwen3.5:4b' }] }));
    return new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < 1_000; i++) controller.enqueue(new Uint8Array(0));
        controller.enqueue(bytes);
        controller.close();
      },
    }));
  };
  const result = await new EducationalChatService(new LocalOllamaProvider(fetcher)).chat({ message: 'Synthetic question' });
  assert.equal(result.explanation, 'Synthetic explanation.');
});

// Separate loopback runtime integration. No Ollama transport.
test('listener and reviewed navigation remain available during preparation without committing failed generation', { timeout: 10000 }, async t => {
  let calls = 0;
  let aborted = 0;
  let started!: () => void;
  const warming = new Promise<void>(resolve => { started = resolve; });
  const model = new ReadyTeachingModel({
    async resident() { return false; },
    async generate(_model, _messages, signal) {
      calls++;
      started();
      return new Promise<never>((_, reject) => {
        signal!.addEventListener('abort', () => { aborted++; reject(signal!.reason); }, {once:true});
      });
    },
  });
  const dir = await mkdtemp(path.join(tmpdir(),'myra-readiness-'));
  const config = { studentDataDir: path.join(dir,'Learn with MYRA Student'), localModel:model,
    bindingKey:'test', identitySecret:Buffer.alloc(32,1), ledgerSecret:Buffer.alloc(32,2), provisionSyntheticLearner:true };
  const server = createStudentServer({port:0,syntheticApi:config});
  t.after(async () => {
    if (server.server.listening) await server.close();
    await rm(dir,{recursive:true,force:true});
  });
  const base = await server.listen() + '/api/education/v1/sessions';
  await warming;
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
  assert.equal(calls,1);
  await server.close();
  assert.equal(model.state,'stopped');
  assert.equal(aborted,1);

  const unused = new ReadyTeachingModel({
    async resident() { calls++; return false; },
    async generate() { throw Error('Unexpected preparation'); },
  });
  const injected = createStudentServer({port:0,syntheticApi:{...config,localModel:unused,
    teacher:new CurriculumTeachingService(syntheticApiCatalog().index)}});
  await injected.listen();
  await injected.close();
  assert.equal(unused.state,'idle');
  assert.equal(calls,1);
});
