import React from 'react';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { Classroom, TeachingResult } from '../../src/student/classroom/Classroom';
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
    'Classroom session established', 'Student messages are not yet available']) assert.ok(html.includes(label));
  for (const tool of ['Hint', 'Practice', 'Activities']) assert.match(html, new RegExp('disabled=""[^>]*>'+tool+'</button>'));
  assert.match(html, /Choose a concept<select/);
  assert.match(html, /disabled="">Explain this concept/);
  assert.match(html, /<h1/);
  assert.doesNotMatch(html, /session:|textarea|<input|points earned|\d+%/);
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
  const attempt = { topicId: topic.topicId, concept: context.detail.concepts[0], sessionId: 'session:internal' as const };
  const html = renderToStaticMarkup(<TeachingResult state={{ status: 'delivered', attempt, response: {
    schemaVersion: 1, ...{ sessionId: attempt.sessionId, topicId: topic.topicId }, turnId: 'turn:internal',
    requestedLanguage: 'en', responseLanguage: 'mr', languageFallback: true, intent: 'redirect', state: 'content_unavailable',
    explanation: '<script>example</script>', explanationReview: 'system_fallback', verifiedRefs: [],
    hint: { level: 1, text: 'Public hint' }, followUp: { prompt: 'Public question?' },
  } }}/> );
  for (const label of ['Previously delivered for Comparison', 'System-provided fallback guidance', 'Teaching content unavailable',
    'Marathi · Language fallback', 'lang="mr"', 'Public hint', 'Public question?', '&lt;script&gt;']) assert.ok(html.includes(label));
  assert.doesNotMatch(html, /<script>|turn:internal|session:internal|textarea|<input/);
  for (const [status, message] of [['pending','preparing'],['inactive','inactive session'],['unconfirmed','could not be confirmed'],
    ['withheld','withheld']] as const) {
    const output = renderToStaticMarkup(<TeachingResult state={{ status, attempt }}/>);
    assert.ok(output.includes(message));
    assert.ok(output.includes(status === 'pending' ? 'role="status"' : 'role="alert"'));
    assert.doesNotMatch(output, /<button|Public hint/);
  }
});
