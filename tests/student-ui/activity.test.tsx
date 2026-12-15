import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Activity } from '../../src/student/activities/Activity';
import { Classroom } from '../../src/student/classroom/Classroom';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { StartActivityResponse } from '../../shared/education/contracts.v1';
import { createTeachingOwner, type Established } from '../../src/student/classroom/teachingState';
import { lamp } from '../../src/student/activities/gameRenderers';
import { createEducationClient } from '../../src/student/api/educationClient';

const topic = { topicId: 'demo:topic:lamp-globe-model' as const, title: 'Model', objectiveIds: [lamp.objectiveId] };
const chapter = { chapterId: lamp.chapterId, label: 'Lamp' };
const objective = { topicId: topic.topicId, objectiveId: lamp.objectiveId, description: 'Observe' };
const concept = { topicId: topic.topicId, conceptId: 'demo:concept:light' as const, label: 'Light' };
const room: Established = { status: 'established',
  session: { sessionId: 'session:00000000-0000-4000-8000-000000000001', topicId: topic.topicId,
    requestedLanguage: 'en', state: 'active', startedAt: '2026-01-01T00:00:00.000Z' },
  context: { page: { level: 'topic', topic, chapter, subject: { subjectId: lamp.subjectId, label: 'Science', chapters: [chapter] } },
    detail: { ...topic, chapterId: chapter.chapterId, concepts: [concept], objectives: [objective], lessonIds: [], references: [] } } };
const question = { questionId: 'demo:question:one' as const, objectiveId: lamp.objectiveId,
  prompt: 'What do you see?', answerKind: 'text' as const };
const run: StartActivityResponse = { sessionId: room.session.sessionId, activityRunId: 'run:00000000-0000-4000-8000-000000000001',
  gameId: lamp.gameId, activityId: lamp.activityId, questions: [question], state: 'active' };
const result = { activityRunId: run.activityRunId, state: 'completed', remainingQuestionIds: [],
  progressRevision: 0, feedback: 'Recorded.', score: { earned: 1, possible: 1 } };
const create = () => createTeachingOwner(room, createEducationClient('test-only', new AbortController().signal));
type Owner = ReturnType<typeof create>;
function snapshot(owner: Owner) {
  const state = owner.snapshot();
  assert.ok(state.status === 'activity');
  return state;
}
function fill(owner: Owner) {
  const state = snapshot(owner);
  assert.ok(state.phase === 'active' || state.phase === 'clarify');
  owner.activity!.edit(state.run, question.questionId, '  प्रकाश  ');
  return snapshot(owner);
}

const noop = () => {};
const view = (owner: Owner) => renderToStaticMarkup(<Activity owner={owner} back={noop}/>);
const classroom = (owner: Owner) => renderToStaticMarkup(<Classroom state={room} teaching={owner}
  activities={noop} practice={noop} teacher={null} back={noop}/>);

test('activity entry and return do not dispatch; guidance disappears before first start and stays hidden', async t => {
  const owner = create();
  const calls = t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.endsWith('/teaching')) return Response.json({ schemaVersion: 1, topicId: topic.topicId,
      sessionId: room.session.sessionId, requestedLanguage: 'en', responseLanguage: 'en', languageFallback: false,
      explanation: 'Earlier hint', intent: 'hint', state: 'ready', explanationReview: 'system_fallback',
      verifiedRefs: [], turnId: 'turn:00000000-0000-4000-8000-000000000003', followUp: { prompt: 'Earlier prompt' } });
    assert.doesNotMatch(classroom(owner), /Earlier hint|Earlier prompt/);
    return Response.json(url.endsWith('/start') ? run : { ...result, feedback: '<Check>' });
  });
  await owner.start(concept.conceptId, 1);
  assert.match(classroom(owner), /Earlier hint/);
  assert.match(view(owner), /Start Activity/);
  assert.equal(calls.mock.callCount(), 1);
  const start = owner.activity!.start();
  assert.match(view(owner), /Opening Lamp Practice/);
  await start;
  assert.match(classroom(owner), /Practice are paused/);
  assert.match(view(owner), /disabled="">Finish Activity/);
  const ready = fill(owner);
  assert.match(view(owner), /प्रकाश/);
  assert.match(view(owner), /End activity without finishing/);
  assert.equal(calls.mock.callCount(), 2);
  const pending = owner.activity!.finish(ready);
  assert.match(view(owner), /Sending your responses/);
  await pending;
  assert.match(view(owner), /Lamp Practice completed.*&lt;Check&gt;.*Activity score: 1 of 1/);
  assert.doesNotMatch(view(owner), /correct|mastery|revision|<Check>|run:|session:/i);
  assert.doesNotMatch(classroom(owner), /Earlier hint|Earlier prompt/);
  assert.equal(calls.mock.callCount(), 3);
});

test('incomplete settlement omits invalid drafts and shows remaining count without score', async t => {
  const owner = create();
  const calls = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/start')) return Response.json(run);
    assert.deepEqual(JSON.parse(String(init.body)).responses, []);
    return Response.json({ ...result, state: 'incomplete', remainingQuestionIds: [question.questionId], score: undefined });
  });
  const actions = owner.activity!;
  await actions.start();
  const state = snapshot(owner);
  assert.ok(state.phase === 'active');
  actions.edit(state.run, question.questionId, '   ');
  assert.doesNotMatch(view(owner), /Confirm end of activity/);
  await actions.confirmIncomplete(snapshot(owner));
  assert.match(view(owner), /ended incomplete.*Unanswered questions: 1/);
  assert.doesNotMatch(view(owner), /score|correct|mastery/i);
  assert.equal(calls.mock.callCount(), 2);
});

test('unconfirmed start and completion keep recovery separate from fresh actions', async t => {
  const owner = create();
  t.after(() => owner.dispose());
  let count = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    if (++count === 2) return Response.json(run);
    throw new TypeError();
  });
  const actions = owner.activity!;
  await actions.start();
  assert.match(view(owner), /may start a new run.*Check for an existing activity/);
  await actions.recoverStart();
  await actions.finish(fill(owner));
  assert.match(view(owner), /Retry exact submission/);
  assert.doesNotMatch(view(owner), /Start Activity|Finish Activity/);
  await actions.retry();
  assert.match(view(owner), /Further attempts and guidance are paused/);
  assert.equal(count, 4);
});
