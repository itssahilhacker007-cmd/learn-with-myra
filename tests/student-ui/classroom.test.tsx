import React from 'react';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PlaybackState } from '../../src/student/voice/playbackState';
import { Classroom, ExchangeView, TeachingResult, SpeechControls } from '../../src/student/classroom/Classroom';
import { SessionAction } from '../../src/student/catalog/CatalogExplorer';
import type { ClassroomContext, SessionState } from '../../src/student/classroom/sessionState';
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
  const html = renderToStaticMarkup(<Classroom back={noop} teacher={<figure>Synthetic teacher placeholder</figure>}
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

test('an Activities callback alone cannot enable unsupported classrooms', () => {
  const html = renderToStaticMarkup(<Classroom back={noop} activities={noop} teacher={null}
    state={{ status: 'established', context, session: { topicId: topic.topicId, requestedLanguage: 'en',
      sessionId: 'session:00000000-0000-4000-8000-000000000001', state: 'active', startedAt: '2026-01-01T00:00:00.000Z' } }}/>);
  assert.match(html, /disabled=""[^>]*>Activities/);
});

test('English speech controls retain visible provenance, language fallback and uncertainty association', t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw new Error('Unexpected transport'); });
  const attempt = { request: { intent: 'explain' as const, conceptId: context.detail.concepts[0].conceptId },
    topicId: topic.topicId, concept: context.detail.concepts[0], sessionId: 'session:internal' as const };
  const response = { schemaVersion: 1 as const, sessionId: attempt.sessionId, topicId: topic.topicId,
    turnId: 'turn:00000000-0000-4000-8000-000000000002' as const, requestedLanguage: 'mr' as const,
    responseLanguage: 'en' as const, languageFallback: true, intent: 'explain' as const, state: 'uncertain' as const,
    explanation: 'Light travels.', explanationReview: 'unreviewed_ai' as const, verifiedRefs: [] };
  const render = (state: PlaybackState) => renderToStaticMarkup(<>
    <TeachingResult state={{ status: 'delivered', attempt, response }}/>
    <SpeechControls response={response} playback={{ snapshot: () => state, subscribe: () => noop,
      listen: async () => assert.fail('Automatic Listen'), stop: noop }}/>
  </>);
  for (const [phase, label] of [['ready','Listen to explanation in English'],['requesting','Preparing English audio'],
    ['decoding','Getting audio ready'],['playing','Playing in English'],['failed','Audio is unavailable']] as const) {
    const html = render({ phase, turn: response.turnId, message: phase === 'failed' ? 'Audio is unavailable' : undefined });
    for (const part of ['Light travels.', 'Teaching guidance is uncertain', 'awaiting educational review',
      'Language fallback', 'may contain mistakes', label]) assert.ok(html.includes(part), part);
    assert.equal(html.includes('Stop listening'), !['ready','failed'].includes(phase));
    const id = html.match(/aria-describedby="([^"]+)"/)?.[1];
    assert.ok(id && html.includes('id="' + id + '"'));
    assert.equal(html.match(/aria-live="polite"/g)?.length, 1);
    assert.match(html, /<button type="button"/);
    assert.doesNotMatch(html, /turn:|session:|<audio/);
  }
  assert.doesNotMatch(render({ phase: 'unavailable' }), /<button/);
  assert.doesNotMatch(render({ phase: 'ready', turn: 'other' }), /<button/);
  assert.equal(fetch.mock.callCount(), 0);
});
