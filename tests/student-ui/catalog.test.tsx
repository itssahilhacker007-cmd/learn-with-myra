import React from 'react';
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
