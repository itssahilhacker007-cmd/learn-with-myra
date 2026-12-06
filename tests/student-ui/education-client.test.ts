import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createEducationClient, ReadError } from '../../src/student/api/educationClient';
import { observeStudentConnection } from '../../src/student/api/studentConnection';

const lifetime = new AbortController().signal;
const client = createEducationClient('test-only', lifetime);
const chapter = { chapterId: 'demo:chapter:one_1', subjectId: 'demo:subject:one', title: 'Chapter', topics: [] } as const;
const topic = { topicId: 'demo:topic:one-2', chapterId: chapter.chapterId, title: 'Topic', concepts: [], objectives: [], references: [], lessonIds: [] } as const;

test('reads only canonical catalog, chapter and topic routes', async t => {
  const calls: string[] = [];
  const bodies = [{ subjects: [] }, chapter, topic];
  t.mock.method(globalThis, 'fetch', (path: string, init: RequestInit) => {
    calls.push(path);
    assert.equal(init.method, 'GET'); assert.equal(init.mode, 'same-origin'); assert.equal(init.redirect, 'error');
    assert.equal(init.cache, 'no-store'); assert.ok(new Headers(init.headers).get('x-myra-student-launch') === 'test-only');
    return Promise.resolve(Response.json(bodies.shift()));
  });
  assert.deepEqual(await client.catalog({ language: 'mr' }, lifetime), { subjects: [] });
  assert.deepEqual(await client.chapter(chapter, lifetime), chapter);
  assert.deepEqual(await client.topic(topic, lifetime), topic);
  for (const id of ['demo:chapter:../bad', 'demo:chapter:x%2fy', 'https://example.invalid', 'demo:chapter:x?y']) {
    await assert.rejects(client.chapter({ chapterId: id as typeof chapter.chapterId }, lifetime), { kind: 'invalid' });
  }
  assert.deepEqual(calls, ['/api/education/v1/catalog?language=mr', '/api/education/v1/chapters/demo:chapter:one_1',
    '/api/education/v1/topics/demo:topic:one-2']);
});

test('safe errors distinguish denial, missing items, disabled API, server and invalid data', async t => {
  const responses = [
    Response.json({}, { status: 400 }), Response.json({}, { status: 504 }), Response.json({}, { status: 403 }), Response.json({ error: { code: 'UNKNOWN_ID' } }, { status: 404 }),
    Response.json({ error: { code: 'NOT_FOUND' } }, { status: 404 }), Response.json({}, { status: 503 }),
    new Response('private diagnostic', { status: 500 }), new Response('<html>'),
    Response.json({ subjects: [{ label: 'Incomplete' }] }),
  ];
  t.mock.method(globalThis, 'fetch', async () => {
    if (!responses.length) throw new Error('private diagnostic');
    return responses.shift();
  });
  for (const kind of ['invalid', 'timeout', 'access', 'missing', 'unavailable', 'unavailable', 'server', 'invalid', 'invalid', 'network']) {
    await assert.rejects(client.catalog({}, lifetime), e =>
      e instanceof ReadError && e.kind === kind && !e.message.includes('private diagnostic'));
  }
});

test('a mismatched resource ID or malformed nested topic is rejected', async t => {
  const bodies = [{ ...chapter, chapterId: 'demo:chapter:other' }, { ...topic, objectives: [{}] }];
  t.mock.method(globalThis, 'fetch', async () => Response.json(bodies.shift()));
  await assert.rejects(client.chapter(chapter, lifetime), { kind: 'invalid' });
  await assert.rejects(client.topic(topic, lifetime), { kind: 'invalid' });
});

test('deadline and caller cancellation abort an in-flight read', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(globalThis, 'fetch', (_: string, init: RequestInit) =>
    new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(new Error()))));
  const timeout = assert.rejects(client.catalog({}, lifetime), { kind: 'timeout' });
  t.mock.timers.tick(5000); await timeout;
  const caller = new AbortController();
  const cancelled = assert.rejects(client.catalog({}, caller.signal), { kind: 'cancelled' });
  caller.abort(); await cancelled;
});

test('one bootstrap grants catalog access only after synthetic smoke succeeds', async t => {
  const host = Object.assign(new EventTarget(), { setTimeout, clearTimeout, __MYRA_STUDENT_BOOTSTRAP__: { capability: 'test-only' } });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: host });
  t.after(() => { Reflect.deleteProperty(globalThis, 'window'); });
  const paths: string[] = [];
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    assert.ok(new Headers(init.headers).get('x-myra-student-launch') === 'test-only');
    paths.push(path);
    return Response.json(path.endsWith('/smoke') ? { status: 'ok', fixture: 'synthetic' } : { subjects: [] });
  });
  let ready!: (c: typeof client) => void;
  const connected = new Promise<typeof client>(resolve => { ready = resolve; });
  const dispose = observeStudentConnection((state, granted) => { if (state === 'connected' && granted) ready(granted); });
  const granted = await connected;
  assert.equal(Object.hasOwn(host, '__MYRA_STUDENT_BOOTSTRAP__'), false);
  host.dispatchEvent(new Event('myra-student-ready'));
  await granted.catalog({}, lifetime);
  dispose();
  await assert.rejects(granted.catalog({}, lifetime), { kind: 'cancelled' });
  assert.deepEqual(paths, ['/api/education/internal/smoke', '/api/education/v1/catalog']);
});
