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
  const owner = createTeachingOwner(classroom, { teach: async (session, input) => {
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
  assert.deepEqual(owner.snapshot(), { status: 'delivered', attempt: { sessionId: response.sessionId, topicId: response.topicId, concept, request: { conceptId: concept.conceptId, intent: 'explain' } }, response });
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
    const owner = createTeachingOwner(classroom, { teach: async () => { calls++; throw new TeachingError(kind); } });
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
  const owner = createTeachingOwner(classroom, { teach: async (_session, _request, caller) => {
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

for (const outcome of ['delivered', 'unavailable content', 'inactive', 'withheld', 'interrupted', 'disposed']) {
  test('hint owns the originating selection and blocks competing transport: ' + outcome, async t => {
    let finish!: (r: Response) => void;
    let interrupt!: () => void;
    const calls: unknown[] = [];
    t.mock.method(globalThis, 'fetch', async (_: string, init: RequestInit) => {
      calls.push(JSON.parse(String(init.body)));
      return new Promise<Response>((resolve, reject) => { finish = resolve; interrupt = () => reject(new TypeError()); });
    });
    const owner = createTeachingOwner(classroom, createEducationClient('test-only', new AbortController().signal));
    const leave = owner.subscribe(() => {
      if (owner.snapshot().status !== 'pending') return;
      void owner.start(second.conceptId, 3);
      void owner.start(second.conceptId);
      void owner.conversation!.send('Why?');
    });
    const pending = owner.start(concept.conceptId, 2);
    leave();
    const request = { conceptId: concept.conceptId, intent: 'hint', hintLevel: 2 };
    assert.deepEqual(calls, [request]);
    const claimed = owner.snapshot();
    assert.ok(claimed.status === 'pending');
    assert.deepEqual(claimed.attempt.request, request);
    if (outcome === 'disposed') owner.dispose();
    if (outcome === 'interrupted') interrupt();
    else if (outcome === 'unavailable content') finish(Response.json({ error: { code: 'CONTENT_UNAVAILABLE', message: 'Unavailable.' } }, { status: 503 }));
    else if (outcome === 'withheld' || outcome === 'inactive') finish(Response.json({ error: {
      code: outcome === 'withheld' ? 'BUSY' : 'SESSION_NOT_ACTIVE', message: 'Unavailable.' } }, { status: 409 }));
    else finish(Response.json({ ...response, hint: { level: 1, text: 'A clue.' } }));
    await pending;
    const state = owner.snapshot();
    if (outcome === 'delivered') {
      assert.ok(state.status === 'delivered');
      assert.equal(state.attempt, claimed.attempt);
      assert.equal(state.response.hint?.level, 1);
      const next = owner.start(concept.conceptId, 2);
      assert.deepEqual(calls, [request, request]);
      assert.ok(!('response' in owner.snapshot()));
      finish(Response.json(response)); await next;
    } else {
      assert.equal(state.status, outcome === 'disposed' ? 'unavailable' : ['interrupted', 'unavailable content'].includes(outcome) ? 'unconfirmed' : outcome);
      if (outcome === 'unavailable content') assert.ok('contentUnavailable' in state && state.contentUnavailable);
      await owner.start(second.conceptId); await owner.start(second.conceptId, 1); await owner.conversation!.send('Why?');
      assert.equal(calls.length, 1);
    }
    owner.dispose();
  });
}
