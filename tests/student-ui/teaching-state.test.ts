import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTeachingOwner, type Established } from '../../src/student/classroom/teachingState';
import { createEducationClient, TeachingError } from '../../src/student/api/educationClient';
import type { RequestTeachingResponse } from '../../shared/education/contracts.v1';

const topic = { topicId: 'demo:topic:one' as const, title: 'Topic', objectiveIds: [] };
const chapter = { chapterId: 'demo:chapter:one' as const, label: 'Chapter' };
const concept = { topicId: topic.topicId, conceptId: 'demo:concept:first' as const, label: 'First' };
const second = { ...concept, conceptId: 'demo:concept:second' as const, label: 'Second' };
const classroom: Established = { status: 'established',
  session: { sessionId: 'session:00000000-0000-4000-8000-000000000001', topicId: topic.topicId,
    requestedLanguage: 'en', state: 'active', startedAt: '2026-01-01T00:00:00.000Z' },
  context: { page: { level: 'topic', topic, chapter, subject: { subjectId: 'demo:subject:one', label: 'Subject', chapters: [chapter] } },
    detail: { ...topic, chapterId: chapter.chapterId, concepts: [concept, second], objectives: [], lessonIds: [], references: [] } } };
const response: RequestTeachingResponse = { schemaVersion: 1, topicId: topic.topicId, sessionId: classroom.session.sessionId,
  requestedLanguage: 'en', responseLanguage: 'en', languageFallback: false, state: 'uncertain', intent: 'redirect',
  explanation: 'Consider the model.', explanationReview: 'system_fallback', turnId: 'turn:00000000-0000-4000-8000-000000000002', verifiedRefs: [] };

test('duplicate events and subscriber changes retain one originating attempt; fresh actions replace delivered data', async () => {
  let calls = 0;
  let resolve!: (r: RequestTeachingResponse) => void;
  const owner = createTeachingOwner(classroom, { explain: async (session, input) => {
    calls++;
    assert.equal(session.sessionId, classroom.session.sessionId);
    if (calls === 2) throw new TeachingError('withheld');
    assert.equal(input.conceptId, concept.conceptId);
    return new Promise(r => { resolve = r; });
  } });
  await owner.start('demo:concept:absent');
  const leave = owner.subscribe(() => {});
  const pending = owner.start(concept.conceptId);
  const attempt = owner.snapshot();
  await owner.start(concept.conceptId);
  leave();
  await owner.start(second.conceptId);
  assert.equal(owner.snapshot(), attempt);
  assert.equal(calls, 1);
  resolve(response);
  await pending;
  assert.deepEqual(owner.snapshot(), { status: 'delivered', attempt: { sessionId: response.sessionId, topicId: response.topicId, concept }, response });
  const fresh = owner.start(second.conceptId);
  assert.equal(owner.snapshot().status, 'pending');
  assert.ok(!('response' in owner.snapshot()));
  await fresh;
  assert.equal(owner.snapshot().status, 'withheld');
  await owner.start(second.conceptId);
  assert.equal(calls, 2);
});

for (const kind of ['inactive','unconfirmed'] as const) {
  test(kind + ' persists across classroom subscriptions and blocks resubmission', async () => {
    let calls = 0;
    const owner = createTeachingOwner(classroom, { explain: async () => { calls++; throw new TeachingError(kind); } });
    await owner.start(concept.conceptId);
    owner.subscribe(() => {})();
    await owner.start(second.conceptId);
    assert.equal(owner.snapshot().status, kind);
    assert.equal(calls, 1);
  });
}

test('disposal cancels the old owner and a late response cannot publish', async () => {
  let finish!: (value: RequestTeachingResponse) => void;
  let calls = 0;
  let signal!: AbortSignal;
  const owner = createTeachingOwner(classroom, { explain: async (_session, _request, caller) => {
    calls++; signal = caller; return new Promise(resolve => { finish = resolve; });
  } });
  const pending = owner.start(concept.conceptId);
  owner.dispose();
  assert.ok(signal.aborted);
  finish(response);
  await pending;
  await owner.start(second.conceptId);
  assert.equal(calls, 1);
  assert.equal(owner.snapshot().status, 'unavailable');
});

test('long public question ID is delivered for its concept and permits a deliberate new action', async t => {
  const questionId = ('demo:question:' + 'a'.repeat(121)) as `demo:question:${string}`;
  assert.equal(questionId.length, 135);
  const followUp = { questionId, prompt: 'What changes when the model turns?' };
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push(init.method + ' ' + url);
    return Response.json({ ...response, intent: 'check', followUp });
  });
  const owner = createTeachingOwner(classroom, createEducationClient('test-only', new AbortController().signal));
  for (const selected of [concept, second]) {
    await owner.start(selected.conceptId);
    const state = owner.snapshot();
    assert.equal(state.status, 'delivered');
    assert.ok(state.status === 'delivered');
    assert.deepEqual(state.response.followUp, followUp);
    assert.deepEqual(state.attempt.concept, selected);
  }
  assert.deepEqual(calls, Array(2).fill('POST /api/education/v1/sessions/' + classroom.session.sessionId + '/teaching'));
});
