import assert from 'node:assert/strict';
import { test } from 'node:test';
import { characterState } from '../../src/student/character/characterState';
import { createTeachingOwner, type Established } from '../../src/student/classroom/teachingState';
import { AssessmentError, MessageError, TeachingError } from '../../src/student/api/educationClient';
import type { RequestTeachingResponse } from '../../shared/education/contracts.v1';

const topic = { topicId: 'demo:topic:one' as const, title: 'Topic', objectiveIds: [] };
const chapter = { chapterId: 'demo:chapter:one' as const, label: 'Chapter' };
const concept = { topicId: topic.topicId, conceptId: 'demo:concept:first' as const, label: 'First' };
const classroom: Established = { status: 'established',
  session: { sessionId: 'session:00000000-0000-4000-8000-000000000001', topicId: topic.topicId,
    requestedLanguage: 'en', state: 'active', startedAt: '2026-01-01T00:00:00.000Z' },
  context: { page: { level: 'topic', topic, chapter, subject: { subjectId: 'demo:subject:one', label: 'Subject', chapters: [chapter] } },
    detail: { ...topic, chapterId: chapter.chapterId, concepts: [concept], objectives: [], lessonIds: [], references: [] } } };
const response: RequestTeachingResponse = { schemaVersion: 1, topicId: topic.topicId, sessionId: classroom.session.sessionId,
  requestedLanguage: 'en', responseLanguage: 'en', languageFallback: false, state: 'uncertain', intent: 'redirect',
  explanation: 'Consider the model.', explanationReview: 'system_fallback', turnId: 'turn:00000000-0000-4000-8000-000000000002', verifiedRefs: [] };

test('only a current visible classroom can prepare, and settled text never implies speech', async () => {
  const owner = createTeachingOwner(classroom, { teach: async () => response, message: async () => response });
  assert.equal(characterState(owner.snapshot()), 'neutral');
  for (const start of [() => owner.start(concept.conceptId), () => owner.start(concept.conceptId, 1),
    () => owner.conversation!.send('Explain again')]) {
    const pending = start();
    assert.equal(characterState(owner.snapshot()), 'preparing');
    assert.equal(characterState(undefined), 'hidden');
    assert.equal(characterState(owner.snapshot()), 'preparing');
    await pending;
    assert.equal(characterState(owner.snapshot()), 'neutral');
  }
  owner.dispose();
  assert.equal(characterState(owner.snapshot()), 'unavailable');
});

for (const kind of ['local', 'rejected', 'unconfirmed', 'inactive', 'withheld'] as const) {
  test('preparing ends on teaching or message failure: ' + kind, async () => {
    const client = {
      teach: async () => { throw new TeachingError(kind); },
      message: async () => { throw new MessageError(kind); },
    };
    const teaching = createTeachingOwner(classroom, client);
    await teaching.start(concept.conceptId);
    assert.equal(teaching.snapshot().status, kind);
    assert.equal(characterState(teaching.snapshot()), 'neutral');
    const conversation = createTeachingOwner(classroom, client);
    await conversation.conversation!.send('Question');
    assert.equal(characterState(conversation.snapshot()), 'neutral');
    teaching.dispose();
    conversation.dispose();
  });
}

test('lost message is neutral until deliberate exact retry, expiry clears preparing', async () => {
  const requests: unknown[] = [];
  const owner = createTeachingOwner(classroom, {
    teach: async () => response,
    message: async (_session, request) => {
      requests.push(request);
      throw new MessageError(requests.length === 1 ? 'lost' : 'expired');
    },
  });
  await owner.conversation!.send('Question');
  const lost = owner.snapshot();
  assert.ok(lost.status === 'message' && lost.outcome === 'lost');
  assert.equal(characterState(lost), 'neutral');
  assert.equal(requests.length, 1);
  const recovering = owner.conversation!.retry();
  assert.equal(characterState(owner.snapshot()), 'preparing');
  await recovering;
  const expired = owner.snapshot();
  assert.ok(expired.status === 'message' && expired.outcome === 'expired');
  assert.equal(expired.exchange, lost.exchange);
  assert.equal(requests.length, 2);
  assert.equal(requests[1], requests[0]);
  assert.equal(characterState(expired), 'neutral');
  owner.dispose();
});

test('replacement owner never inherits a pending or late operation', async () => {
  const client = { teach: async () => response };
  const old = createTeachingOwner(classroom, client);
  const pending = old.start(concept.conceptId);
  assert.equal(characterState(old.snapshot()), 'preparing');
  old.dispose();
  const current = createTeachingOwner({ ...classroom, session: { ...classroom.session, sessionId: 'session:new' } }, client);
  await pending;
  assert.equal(characterState(old.snapshot()), 'unavailable');
  assert.equal(characterState(current.snapshot()), 'neutral');
  current.dispose();
});

test('assessment always takes priority, even during exact retry and after a grade', async () => {
  const owner = createTeachingOwner(classroom, {
    teach: async () => response,
    question: async () => ({ questionId: 'demo:question:q', questionIssueId: 'issue:00000000-0000-4000-8000-000000000003',
      objectiveId: 'demo:objective:o', prompt: 'Observe', answerKind: 'text' }),
    answer: async (_session, _topic, question, _request, _signal, recovery) => {
      if (!recovery) throw new AssessmentError('lost');
      return { questionId: question.questionId, correct: true, feedback: 'Recorded', progressRevision: 5 };
    },
  });
  const phases: string[] = [];
  owner.subscribe(() => {
    const state = owner.snapshot();
    if (state.status === 'assessment') {
      phases.push(state.phase);
      assert.equal(characterState(state), 'protected');
    }
  });
  await owner.practice!.issue();
  const ready = owner.snapshot();
  assert.ok(ready.status === 'assessment' && ready.phase === 'ready');
  await owner.practice!.submit(ready.question, { kind: 'text', text: 'Observation' });
  await owner.practice!.retry();
  assert.deepEqual(phases, ['issuing', 'ready', 'submitting', 'lost', 'recovering', 'graded']);
  owner.dispose();
});
