import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSessionOwner, type ClassroomContext } from '../../src/student/classroom/sessionState';
import { SessionCreationError } from '../../src/student/api/educationClient';
import type { StartSessionResponse } from '../../shared/education/contracts.v1';

const chapter = { chapterId: 'demo:chapter:one', label: 'Chapter' } as const;
const topic = { topicId: 'demo:topic:t' as const, title: 'Topic', objectiveIds: [] };
const context: ClassroomContext = { page: { level: 'topic', chapter, topic,
  subject: { subjectId: 'demo:subject:s', label: 'Subject', chapters: [chapter] } },
  detail: { ...topic, chapterId: chapter.chapterId, concepts: [], objectives: [], references: [], lessonIds: [] } };
const session: StartSessionResponse = { topicId: topic.topicId, requestedLanguage: 'en', state: 'active',
  startedAt: '2026-01-01T00:00:00.000Z', sessionId: 'session:00000000-0000-4000-8000-000000000001' };

test('one owner survives duplicate activation, view departure, return and established remount', async () => {
  let calls = 0;
  let finish!: (result: StartSessionResponse) => void;
  const owner = createSessionOwner({ createSession: () => { calls++; return new Promise(resolve => { finish = resolve; }); } });
  const visited: string[] = [];
  const leave = owner.subscribe(() => visited.push(owner.snapshot().status));
  const pending = owner.start(context);
  await owner.start(context);
  leave();
  assert.equal(owner.snapshot().status, 'pending');
  await owner.start(context);
  finish(session);
  await pending;
  assert.deepEqual(visited, ['pending']);
  assert.deepEqual(owner.snapshot(), { status: 'established', context, session });
  await owner.start(context);
  assert.equal(calls, 1);
});

test('only definite failures permit a new explicit submission', async () => {
  let calls = 0;
  const owner = createSessionOwner({ createSession: async () => {
    throw new SessionCreationError(++calls === 1 ? 'rejected' : 'unconfirmed');
  } });
  await owner.start(context);
  assert.equal(owner.snapshot().status, 'rejected');
  await owner.start(context);
  assert.equal(owner.snapshot().status, 'unconfirmed');
  await owner.start(context);
  assert.equal(calls, 2);
});

test('inconsistent context, missing connection and disposal cannot establish a classroom', async () => {
  let calls = 0;
  const owner = createSessionOwner({ createSession: async () => { calls++; return session; } });
  await owner.start({ ...context, detail: { ...context.detail, chapterId: 'demo:chapter:other' } });
  assert.equal(calls, 0);
  const stale = owner.start(context);
  owner.dispose();
  await stale;
  await owner.start(context);
  assert.equal(calls, 1);
  assert.equal(owner.snapshot().status, 'unavailable');
  assert.equal(createSessionOwner().snapshot().status, 'unavailable');
});
