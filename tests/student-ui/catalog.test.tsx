import React from 'react';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { CatalogExplorer, CatalogResult } from '../../src/student/catalog/CatalogExplorer';
import { startRead, type ReadState } from '../../src/student/catalog/catalogState';
import { createEducationClient, ReadError } from '../../src/student/api/educationClient';

const noop = () => {};
const page = { level: 'catalog' } as const;
test('waiting, loading, empty and retryable error have distinct presentations', () => {
  assert.match(renderToStaticMarkup(<CatalogExplorer page={page} navigate={noop} home={noop} connection="connecting"/>), /Waiting for the student connection/);
  const render = (state: React.ComponentProps<typeof CatalogResult>['state']) =>
    renderToStaticMarkup(<CatalogResult page={page} navigate={noop} retry={noop} state={state}/>);
  assert.match(render({ status: 'loading' }), /role="status">Loading catalog/);
  assert.match(render({ status: 'ready', data: { level: 'catalog', data: { subjects: [] } } }), /No subjects are listed/);
  const error = render({ status: 'error', error: new ReadError('access') });
  assert.match(error, /role="alert">Access was denied/); assert.match(error, /Try again/);
  assert.doesNotMatch(error, /No subjects are listed/);
});

test('topic details render public objectives and keep Start learning disabled', () => {
  const subject = { subjectId: 'test:subject:s', label: 'Subject', chapters: [] } as const;
  const chapter = { chapterId: 'test:chapter:c', label: 'Chapter' } as const;
  const topic = { topicId: 'test:topic:t' as const, title: 'Topic', objectiveIds: [] };
  const data = { ...topic, chapterId: chapter.chapterId, concepts: [], lessonIds: [], references: [],
    objectives: [{ objectiveId: 'test:objective:o' as const, topicId: topic.topicId, description: 'Compare observations.' }] };
  const html = renderToStaticMarkup(<CatalogResult page={{ level: 'topic', subject: { ...subject, chapters: [chapter] }, chapter, topic }}
    navigate={noop} retry={noop} state={{ status: 'ready', data: { level: 'topic', data } }}/>);
  assert.match(html, /Compare observations/); assert.match(html, /disabled="">Start learning/);
  assert.doesNotMatch(html, /\d+%|points earned/);
});

test('superseded reads abort and cannot replace a subsequent result', async () => {
  const states: ReadState<string>[] = [];
  let finish!: (value: string) => void;
  let signal!: AbortSignal;
  const stop = startRead<string>(s => {
    signal = s; return new Promise(resolve => { finish = resolve; });
  }, state => states.push(state));
  stop();
  assert.equal(signal.aborted, true);
  const cleanup = startRead(async () => 'current', state => states.push(state));
  await Promise.resolve();
  finish('stale');
  await Promise.resolve();
  assert.deepEqual(states, [{ status: 'loading' }, { status: 'loading' }, { status: 'ready', data: 'current' }]);
  cleanup();
});

test('an ambiguous catalog reaches the safe error view without either subject control', async t => {
  const reader = createEducationClient('test-only', new AbortController().signal);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ subjects:
    ['Ambiguous first', 'Ambiguous second'].map(label => ({ subjectId: 'test:subject:s', label, chapters: [] })) }));
  const html = await new Promise<string>(resolve => {
    const stop = startRead(async signal => ({ level: 'catalog' as const, data: await reader.catalog({}, signal) }), state => {
      if (state.status === 'loading') return;
      resolve(renderToStaticMarkup(<CatalogResult page={page} state={state} navigate={noop} retry={noop}/>));
      stop();
    });
  });
  assert.match(html, /role="alert">This curriculum item could not be read/);
  assert.doesNotMatch(html, /Ambiguous first|Ambiguous second|catalog-list/);
});

test('duplicate topic concepts cannot reach classroom entry or teaching', async t => {
  const reader = createEducationClient('test-only', new AbortController().signal);
  const chapter = { chapterId: 'demo:chapter:one' as const, label: 'Chapter' };
  const subject = { subjectId: 'demo:subject:one' as const, label: 'Subject', chapters: [chapter] };
  const topic = { topicId: 'demo:topic:one' as const, title: 'Topic', objectiveIds: [] };
  const first = { conceptId: 'demo:concept:first', topicId: topic.topicId, label: 'First' };
  const body = { ...topic, chapterId: String(chapter.chapterId), objectives: [], references: [], lessonIds: [], concepts: [first, { ...first, label: 'Second' }] };
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push(init.method + ' ' + url);
    return Response.json(body);
  });
  for (const label of ['Second', 'First']) {
    body.concepts[1].label = label;
    const html = await new Promise<string>(resolve => {
      const stop = startRead(async signal => ({ level: 'topic' as const, data: await reader.topic(topic, signal) }), state => {
        if (state.status === 'loading') return;
        resolve(renderToStaticMarkup(<CatalogResult page={{ level: 'topic', subject, chapter, topic }}
          state={state} navigate={noop} retry={noop} actions={{ state: { status: 'idle' }, start: noop, open: noop }}/>));
        stop();
      });
    });
    assert.match(html, /role="alert">This curriculum item could not be read/);
    assert.doesNotMatch(html, /First|Second|Start learning|Explain/);
  }
  // A rejected topic must not bind its chapter and poison a later valid read.
  body.chapterId = 'demo:chapter:two';
  body.concepts = [first, { ...first, conceptId: 'demo:concept:second', label: 'Second' }];
  const read = () => reader.topic(topic, new AbortController().signal);
  assert.deepEqual((await read()).concepts, body.concepts);
  body.concepts = [];
  assert.deepEqual((await read()).concepts, []);
  assert.deepEqual(calls, Array(4).fill('GET /api/education/v1/topics/' + topic.topicId));
});

for (const status of [401, 403, 500, 504, 0]) test('PB-F03 catalog access callback ' + status, async t => {
  const require = createRequire(import.meta.url);
  const api: typeof import('../../src/student/api/educationClient') = require('../../src/student/api/educationClient.ts');
  const client = api.createEducationClient('synthetic', new AbortController().signal);
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    if (!status) throw new TypeError('network');
    return new Response(null, { status });
  });
  let denied = 0;
  const props = { page, navigate: noop, home: noop, connection: 'connected' as const, client,
    onAccessLost: () => { denied++; } };
  const effects: React.EffectCallback[] = [];
  t.mock.method(React, 'useEffect', (effect: React.EffectCallback) => { effects.push(effect); });
  // Load through tsx's CommonJS hook so the effect spy is visible to the named import.
  const { CatalogExplorer: Explorer } = require('../../src/student/catalog/CatalogExplorer.tsx') as
    typeof import('../../src/student/catalog/CatalogExplorer');
  renderToStaticMarkup(<Explorer {...props}/>);
  const cleanup = effects.map(effect => effect());
  await new Promise<void>(resolve => setImmediate(resolve));
  for (const dispose of cleanup) dispose?.();
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(denied, status === 401 || status === 403 ? 1 : 0);
});
