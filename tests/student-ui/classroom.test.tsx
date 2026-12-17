import React from 'react';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { Classroom, ExchangeView, TeachingResult } from '../../src/student/classroom/Classroom';
import { SessionAction } from '../../src/student/catalog/CatalogExplorer';
import type { ClassroomContext, SessionState } from '../../src/student/classroom/sessionState';
import { createTeachingOwner, type Established } from '../../src/student/classroom/teachingState';
import { createEducationClient } from '../../src/student/api/educationClient';
import { selectDestination } from '../../src/student/navigation';

const chapter = { chapterId: 'demo:chapter:c', label: 'Chapter A' } as const;
const topic = { topicId: 'demo:topic:t' as const, title: 'Topic B', objectiveIds: [] };
const context: ClassroomContext = { page: { level: 'topic', chapter, topic,
  subject: { subjectId: 'demo:subject:s', label: 'Subject A', chapters: [chapter] } },
  detail: { ...topic, chapterId: chapter.chapterId, objectives: [], lessonIds: [], references: [],
    concepts: [{ topicId: topic.topicId, conceptId: 'demo:concept:c', label: 'Comparison' }] } };
const noop = () => {};

test('classroom route requires establishment and static presentation uses public context', () => {
  assert.equal(selectDestination('Subjects', 'Classroom'), 'Subjects');
  assert.equal(selectDestination('Subjects', 'Classroom', true), 'Classroom');
  const html = renderToStaticMarkup(<Classroom back={noop}
    state={{ status: 'established', context, session: { topicId: topic.topicId, requestedLanguage: 'en',
      sessionId: 'session:00000000-0000-4000-8000-000000000001', state: 'active', startedAt: '2026-01-01T00:00:00.000Z' } }}/>);
  for (const label of ['Subject A', 'Chapter A', 'Topic B', 'Comparison', 'Back to topic', 'Synthetic teacher placeholder',
    'Classroom session established', 'Your question or doubt']) assert.ok(html.includes(label));
  for (const tool of ['Get a hint', 'Practice', 'Activities']) assert.match(html, new RegExp('disabled=""[^>]*>'+tool+'</button>'));
  assert.match(html, /Choose a concept<select/);
  assert.match(html, /Requested hint level<select[^>]*disabled/);
  assert.match(html, /disabled="">Explain this concept/);
  assert.match(html, /<h1/);
  assert.match(html, /<textarea[^>]*maxLength="2000"/i);
  assert.match(html, /disabled="">Send message/);
  assert.doesNotMatch(html, /session:|<input|points earned|\d+%/);
});

test('static topic action separates pending and uncertain outcomes without a submit control', () => {
  const render = (state: SessionState) => renderToStaticMarkup(<SessionAction context={context} actions={{ state, start: noop, open: noop }}/>);
  assert.match(render({ status: 'idle' }), /Start learning/);
  assert.match(render({ status: 'pending', context }), /role="status">Creating/);
  const uncertain = render({ status: 'unconfirmed', context });
  assert.match(uncertain, /role="alert">Session creation could not be confirmed/);
  assert.doesNotMatch(uncertain, /<button/);
});

test('teaching presentation renders public fallback text safely and distinguishes all delivery outcomes', () => {
  const attempt = { request: { intent: 'hint' as const, hintLevel: 2 as const, conceptId: context.detail.concepts[0].conceptId }, topicId: topic.topicId, concept: context.detail.concepts[0], sessionId: 'session:internal' as const };
  const html = renderToStaticMarkup(<TeachingResult state={{ status: 'delivered', attempt, response: {
    schemaVersion: 1, ...{ sessionId: attempt.sessionId, topicId: topic.topicId }, turnId: 'turn:internal',
    requestedLanguage: 'en', responseLanguage: 'mr', languageFallback: true, intent: 'redirect', state: 'content_unavailable',
    explanation: '<script>example</script>', explanationReview: 'system_fallback', verifiedRefs: [],
    hint: { level: 1, text: 'Public hint' }, followUp: { prompt: 'Public question?' },
  } }}/> );
  for (const label of ['Previously delivered for Comparison', 'System-provided fallback guidance', 'Teaching content unavailable',
    'Marathi · Language fallback', 'lang="mr"', 'Requested hint level 2', 'Hint 1', 'Public hint', 'Public question?', '&lt;script&gt;']) assert.ok(html.includes(label));
  assert.doesNotMatch(html, /<script>|turn:internal|session:internal|textarea|<input/);
  const missing = renderToStaticMarkup(<TeachingResult state={{ status: 'unconfirmed', attempt, contentUnavailable: true }}/>);
  assert.match(missing, /role="alert".*Requested hint level 2.*Teaching content is unavailable.*could not be confirmed/);
  assert.doesNotMatch(missing, /Public hint|<button/);
  for (const [status, message] of [['pending','Waiting'],['inactive','inactive session'],['unconfirmed','could not be confirmed'],
    ['withheld','withheld']] as const) {
    const output = renderToStaticMarkup(<TeachingResult state={{ status, attempt }}/>);
    assert.ok(output.includes(message));
    assert.ok(output.includes(status === 'pending' ? 'role="status"' : 'role="alert"'));
    assert.doesNotMatch(output, /<button|Public hint/);
  }
});

test('one exchange shows the original message, exact recovery control and validated public reply', () => {
  const session = { sessionId: 'session:private', state: 'active', topicId: topic.topicId, requestedLanguage: 'en', startedAt: '' } as const;
  const exchange = { session, request: { message: '<question>', clientRequestId: 'private' }, started: 0, wallStart: 0 };
  for (const outcome of ['pending','lost','withheld','inactive','expired'] as const) {
    const html = renderToStaticMarkup(<ExchangeView state={{ status: 'message', outcome, exchange }} retry={noop}/>);
    assert.equal(html.split('&lt;question&gt;').length, 2);
    assert.equal(html.includes('Retry exact message'), outcome === 'lost');
    assert.equal(html.includes('role="status"'), outcome === 'pending');
    assert.doesNotMatch(html, /teaching-result|private/);
  }
  const html = renderToStaticMarkup(<ExchangeView state={{ status: 'message', outcome: 'delivered', exchange,
    response: { schemaVersion: 1, sessionId: session.sessionId, turnId: 'turn:private', topicId: topic.topicId, requestedLanguage: 'en',
      responseLanguage: 'mr', languageFallback: true, intent: 'redirect', state: 'uncertain', explanation: '<reply>',
      explanationReview: 'system_fallback', verifiedRefs: [] } }} retry={noop}/>);
  for (const part of ['Message delivered.', 'System-provided fallback guidance','Language fallback','&lt;reply&gt;','lang="mr"']) assert.ok(html.includes(part));
  assert.doesNotMatch(html, /private|Retry exact message/);
});

test('Classroom uses the current owner, without new requests or restored guidance', async t => {
  const room: Established = { status: 'established', context: { ...context, detail: { ...context.detail,
    objectives: [{ topicId: topic.topicId, objectiveId: 'demo:objective:o', description: 'Observe' }] } },
    session: { topicId: topic.topicId, requestedLanguage: 'en', sessionId: 'session:00000000-0000-4000-8000-000000000001',
      state: 'active', startedAt: '2026-01-01T00:00:00.000Z' } };
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const path = url.split('/').at(-1)!;
    calls.push(path);
    if (path === 'questions') return Response.json({ questionId: 'demo:question:q', objectiveId: 'demo:objective:o',
      questionIssueId: 'issue:00000000-0000-4000-8000-000000000003', prompt: 'Observe', answerKind: 'text' });
    return Response.json({ schemaVersion: 1, topicId: topic.topicId, sessionId: room.session.sessionId,
      requestedLanguage: 'en', responseLanguage: 'en', languageFallback: false, explanation: 'Previous <guidance>',
      intent: 'redirect', state: 'ready', explanationReview: 'system_fallback', verifiedRefs: [],
      turnId: 'turn:00000000-0000-4000-8000-000000000002' });
  });
  const teaching = createTeachingOwner(room, createEducationClient('test-only', new AbortController().signal));
  t.after(() => teaching.dispose());
  const render = (state = room) => renderToStaticMarkup(<Classroom state={state} teaching={teaching} practice={noop} back={noop}/>);
  assert.doesNotMatch(render(), /Preparing a response/);
  assert.deepEqual(calls, []);
  for (const start of [() => teaching.start('demo:concept:c'), () => teaching.start('demo:concept:c', 1),
    () => teaching.conversation!.send('Question')]) {
    const pending = start();
    const html = render();
    assert.match(html, /class="preparing">Preparing a response\./);
    assert.doesNotMatch(html, /role="status">Preparing a response/);
    assert.equal(render(), html);
    assert.doesNotMatch(render({ ...room }), /Preparing a response|Previous &lt;guidance/);
    await pending;
    assert.doesNotMatch(render(), /Preparing a response/);
    assert.match(render(), /Previous &lt;guidance&gt;/);
  }
  const issuing = teaching.practice!.issue();
  assert.doesNotMatch(render(), /Preparing a response|Previous &lt;guidance/);
  await issuing;
  assert.match(render(), /Classroom guidance is paused/);
  assert.match(render(), /Synthetic teacher placeholder/);
  assert.doesNotMatch(render(), /Preparing a response|Previous &lt;guidance|Observe<\/figcaption>/);
  assert.deepEqual(calls, ['teaching', 'teaching', 'messages', 'questions']);
});
