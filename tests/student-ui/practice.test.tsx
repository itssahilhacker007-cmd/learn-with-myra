import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Practice } from '../../src/student/practice/Practice';
import { Classroom } from '../../src/student/classroom/Classroom';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTeachingOwner, type Established } from '../../src/student/classroom/teachingState';
import { createEducationClient } from '../../src/student/api/educationClient';
import type { GetQuestionResponse } from '../../shared/education/contracts.v1';

const topic = { topicId: 'demo:topic:one' as const, title: 'Topic', objectiveIds: [] };
const chapter = { chapterId: 'demo:chapter:one' as const, label: 'Chapter' };
const concept = { topicId: topic.topicId, conceptId: 'demo:concept:first' as const, label: 'First' };
const objective = { topicId: topic.topicId, objectiveId: 'demo:objective:one' as const, description: 'Observe' };
const classroom: Established = { status: 'established',
  session: { sessionId: 'session:00000000-0000-4000-8000-000000000001', topicId: topic.topicId,
    requestedLanguage: 'en', state: 'active', startedAt: '2026-01-01T00:00:00.000Z' },
  context: { page: { level: 'topic', topic, chapter, subject: { subjectId: 'demo:subject:one', label: 'Subject', chapters: [chapter] } },
    detail: { ...topic, chapterId: chapter.chapterId, concepts: [concept], objectives: [objective], lessonIds: [], references: [] } } };
const question: GetQuestionResponse = { questionId: 'demo:question:a', objectiveId: objective.objectiveId,
  questionIssueId: 'issue:00000000-0000-4000-8000-000000000002', prompt: '<Observe>', answerKind: 'text' };
const result = { questionId: question.questionId, correct: false, feedback: '<Look again>', progressRevision: 7 };
const answer = { kind: 'text' as const, text: '  प्रकाश  ' };
const create = () => createTeachingOwner(classroom, createEducationClient('test-only', new AbortController().signal));
function ready(owner: ReturnType<typeof create>) {
  const state = owner.snapshot();
  assert.ok(state.status === 'assessment' && state.phase === 'ready');
  return state.question;
}

const choice = { ...question, answerKind: 'choice', options: [{ optionId: 'a', label: 'Alpha' }, { optionId: 'b', label: 'Beta' }] };
const arrangement = { ...question, answerKind: 'arrangement', arrangementItems: [{ itemId: 'a', label: 'One' }, { itemId: 'b', label: 'Two' }] };
const noop = () => {};
function render(owner: ReturnType<typeof create>) {
  const html = renderToStaticMarkup(<Practice owner={owner} back={noop}/>);
  assert.match(html, /Return to classroom/);
  assert.doesNotMatch(html, /issue:|session:|mastered|score|abandon|cancel|<Observe>|<Look again>/i);
  return html;
}

for (const q of [question, choice, arrangement]) {
  test('Practice renders ' + q.answerKind + ' without automatic requests or cached teaching', async t => {
    const owner = create();
    const calls = t.mock.method(globalThis, 'fetch', async (url: string) => {
      if (url.endsWith('/teaching')) return Response.json({ schemaVersion: 1, topicId: topic.topicId,
        sessionId: classroom.session.sessionId, requestedLanguage: 'en', responseLanguage: 'en', languageFallback: false,
        explanation: 'Old guidance', intent: 'hint', state: 'ready', explanationReview: 'system_fallback',
        verifiedRefs: [], turnId: 'turn:00000000-0000-4000-8000-000000000003', followUp: { prompt: 'Earlier prompt' } });
      assert.ok(!('response' in owner.snapshot()));
      return Response.json(url.endsWith('/questions') ? q : result);
    });
    const room = () => renderToStaticMarkup(<Classroom state={classroom} teaching={owner} practice={noop} back={noop} teacher={null}/>);
    await owner.start(concept.conceptId, 1);
    assert.match(room(), /Old guidance/);
    assert.match(render(owner), /Get a question/);
    const loading = owner.practice!.issue();
    assert.match(render(owner), /Requesting your question/);
    assert.doesNotMatch(room(), /Old guidance|Earlier prompt/);
    await loading;
    const html = render(owner);
    assert.match(html, /&lt;Observe&gt;/);
    assert.match(html, /Submit answer/);
    assert.match(html, q === choice ? /fieldset.*legend.*radio.*Alpha.*Beta/ : q === arrangement ? /Move up.*Move down/ : /textarea/);
    assert.equal(render(owner), html);
    assert.equal(calls.mock.callCount(), 2);
    const issued = ready(owner);
    if (q === choice) await owner.practice!.submit(issued, { kind: 'choice', optionId: 'unknown' });
    const pending = owner.practice!.submit(issued, q === choice ? { kind: 'choice', optionId: 'b' }
      : q === arrangement ? { kind: 'arrangement', itemIds: ['b','a'] } : answer);
    assert.match(render(owner), /Submitting your answer/);
    await pending;
    assert.match(render(owner), /Incorrect.*&lt;Look again&gt;.*Get another question/);
    assert.doesNotMatch(room(), /Old guidance|Earlier prompt/);
    assert.equal(calls.mock.callCount(), 3);
  });
}

for (const outcome of ['lost', 'clarify', 'unknown']) {
  test('public status for ' + outcome, async t => {
    const owner = create();
    t.after(() => owner.dispose());
    t.mock.method(globalThis, 'fetch', async (url: string) => {
      if (url.endsWith('/questions')) return Response.json(question);
      if (outcome === 'lost') throw new TypeError();
      if (outcome === 'clarify') return Response.json({ error: { code: 'CONTENT_UNAVAILABLE',
        message: 'Answer could not be graded. Please clarify and retry.' } }, { status: 422 });
      return Response.json({});
    });
    await owner.practice!.issue();
    await owner.practice!.submit(ready(owner), answer);
    assert.match(render(owner), outcome === 'lost' ? /Retry exact answer/ : outcome === 'clarify' ? /Submit clarification/ : /Submission unconfirmed/);
    if (outcome === 'lost') {
      await owner.practice!.retry();
      assert.match(render(owner), /Recovery is unavailable/);
    }
  });
}
