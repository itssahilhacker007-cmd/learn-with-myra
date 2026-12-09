import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTeachingOwner, type Established } from '../../src/student/classroom/teachingState';
import { createEducationClient } from '../../src/student/api/educationClient';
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


const reader = () => createTeachingOwner(classroom, createEducationClient('test-only', new AbortController().signal));
function errorResponse(status: number, code: string) {
  return Response.json({ error: { code, message: 'Unavailable.' } }, { status });
}

test('both operations claim the same session before dispatch, across subscriber changes', async t => {
  const owner = reader();
  let finish!: (r: Response) => void;
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    calls.push(url); return new Promise(resolve => { finish = resolve; });
  });
  const explain = owner.start(concept.conceptId);
  await owner.conversation!.send('Question?');
  assert.equal(calls.length, 1);
  finish(Response.json(response));
  await explain;
  const leave = owner.subscribe(() => {});
  let draft = 'First question?';
  const pending = owner.conversation!.send(draft);
  draft = 'Edited question?';
  leave();
  await owner.conversation!.send(draft);
  await owner.start(second.conceptId);
  assert.equal(calls.length, 2);
  finish(Response.json(response));
  await pending;
  const settled = owner.snapshot();
  assert.ok(settled.status === 'message' && settled.outcome === 'delivered');
  assert.equal(settled.exchange.request.message, 'First question?');
  assert.deepEqual(settled.response, response);
  const next = owner.conversation!.send(draft);
  const fresh = owner.snapshot();
  assert.ok(fresh.status === 'message' && fresh.outcome === 'pending');
  assert.notEqual(fresh.exchange.request.clientRequestId, settled.exchange.request.clientRequestId);
  assert.ok(!('response' in fresh));
  owner.dispose();
  finish(Response.json(response)); await next;
  await owner.start(concept.conceptId); await owner.conversation!.send('another'); await owner.conversation!.retry();
  assert.equal(owner.snapshot().status, 'unavailable');
  assert.equal(calls.length, 3);
});

for (const result of ['success','withheld','conflict','inactive','rejected']) {
  test('lost message retains exact identity across navigation and explicit recovery: ' + result, async t => {
    const owner = reader();
    const bodies: string[] = [];
    t.mock.method(globalThis, 'fetch', async (_: string, init: RequestInit) => {
      bodies.push(String(init.body));
      if (bodies.length === 1) throw new TypeError('connection lost');
      if (result === 'success') return Response.json(response);
      if (result === 'rejected') return errorResponse(401,'ACCESS_DENIED');
      return errorResponse(409, { withheld: 'BUSY', conflict: 'IDEMPOTENCY_CONFLICT', inactive: 'SESSION_NOT_ACTIVE' }[result]!);
    });
    await owner.conversation!.send('  Why?  ');
    owner.subscribe(() => {})();
    const lost = owner.snapshot();
    assert.ok(lost.status === 'message' && lost.outcome === 'lost');
    await owner.conversation!.send('edited');
    await owner.start(concept.conceptId);
    assert.equal(bodies.length, 1);
    await owner.conversation!.retry();
    const retried = owner.snapshot();
    assert.ok(retried.status === 'message');
    assert.equal(retried.exchange, lost.exchange);
    assert.equal(retried.outcome, result === 'success' ? 'delivered' : result === 'rejected' ? 'unconfirmed' : result);
    if (result !== 'success') {
      assert.ok(!('response' in retried));
      await owner.start(concept.conceptId); await owner.conversation!.send('new'); await owner.conversation!.retry();
    }
    assert.equal(bodies.length, 2);
    assert.equal(bodies[0], bodies[1]);
    owner.dispose();
  });
}

test('expiry is checked at activation even when the retry UI timer has not run', async t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const send = t.mock.method(globalThis, 'fetch', async () => { throw new TypeError(); });
  const owner = reader();
  await owner.conversation!.send('why');
  now = 55_001;
  await owner.conversation!.retry(); await owner.start(concept.conceptId);
  const state = owner.snapshot();
  assert.ok(state.status === 'message' && state.outcome === 'expired');
  assert.equal(send.mock.callCount(), 1);
  owner.dispose();
});

for (const reason of ['unconfirmed','inactive','withheld']) {
  test('blocked explanation also blocks new messages: ' + reason, async t => {
    const send = t.mock.method(globalThis, 'fetch', async () => reason === 'unconfirmed' ? Response.json({})
      : errorResponse(409, reason === 'inactive' ? 'SESSION_NOT_ACTIVE' : 'BUSY'));
    const owner = reader();
    await owner.start(concept.conceptId);
    await owner.conversation!.send('Question?'); await owner.conversation!.retry();
    assert.equal(owner.snapshot().status, reason);
    assert.equal(send.mock.callCount(), 1);
  });
}
