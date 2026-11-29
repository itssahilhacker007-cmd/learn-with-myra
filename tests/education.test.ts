import assert from 'node:assert/strict';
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

test('timeout and caller cancellation abort local inference', async () => {
  const stalled: typeof fetch = async (_url, options) => {
    if (!options?.body) return tags();
    return await new Promise<Response>((_resolve, reject) => {
      if (options.signal?.aborted) { reject(new Error('aborted')); return; }
      options.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    });
  };
  await assert.rejects(new EducationalChatService(new LocalOllamaProvider(stalled, 10)).chat({ message: 'Synthetic question' }),
    (error: EducationError) => error.code === 'TIMEOUT');
  const controller = new AbortController();
  const pending = new EducationalChatService(new LocalOllamaProvider(stalled)).chat({ message: 'Synthetic question' }, controller.signal);
  controller.abort();
  await assert.rejects(pending, (error: EducationError) => error.code === 'CANCELLED');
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
