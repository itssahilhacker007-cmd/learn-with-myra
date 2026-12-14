import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTeachingOwner, type Established } from '../../src/student/classroom/teachingState';
import { createEducationClient } from '../../src/student/api/educationClient';
import type { GetQuestionResponse, SubmitAnswerRequest } from '../../shared/education/contracts.v1';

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

function failure(status: number, code: string, message = 'Unavailable.') {
  return Response.json({ error: { code, message } }, { status });
}

function compete(owner: ReturnType<typeof create>) {
  void owner.start(concept.conceptId);
  void owner.start(concept.conceptId, 1);
  void owner.conversation!.send('Why?');
  void owner.conversation!.retry();
}

for (const end of [9999, 10000, 10001]) {
  test('interrupted answer body at ' + end + ' ms before timer callback', async t => {
    let now = 0;
    t.mock.method(performance, 'now', () => now);
    const owner = create();
    t.after(() => owner.dispose());
    const transport = t.mock.method(globalThis, 'fetch', async (url: string) => url.endsWith('/questions')
      ? Response.json(question) : { status: 200, json: async () => { now = end; throw new TypeError(); } });
    await owner.practice!.issue();
    const q = ready(owner);
    await owner.practice!.submit(q, answer);
    const state = owner.snapshot();
    assert.ok(state.status === 'assessment');
    assert.equal(state.phase, end < 10000 ? 'lost' : 'unconfirmed');
    if (end >= 10000) await owner.practice!.retry();
    compete(owner);
    await owner.practice!.submit(q, answer);
    await owner.practice!.issue();
    assert.equal(transport.mock.callCount(), 2);
  });
}

for (const scenario of ['allowed', 'equal', 'later', 'subscriber', 'wall', 'prepare', 'dispose', 'conflict', 'busy', 'lost again']) {
  test('exact answer recovery cutoff and ownership: ' + scenario, async t => {
    let mono = 0;
    let wall = 0;
    t.mock.method(performance, 'now', () => mono);
    t.mock.method(Date, 'now', () => wall);
    const owner = create();
    t.after(() => owner.dispose());
    const posts: string[] = [];
    const transport = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
      if (url.endsWith('/questions')) return Response.json(question);
      posts.push(String(init.body));
      if (posts.length === 1 || scenario === 'lost again') throw new TypeError();
      if (scenario === 'conflict') return failure(409, 'IDEMPOTENCY_CONFLICT');
      if (scenario === 'busy') return failure(409, 'BUSY');
      return Response.json(result);
    });
    const actions = owner.practice!;
    await actions.issue();
    const q = ready(owner);
    await actions.submit(q, answer);
    const original = owner.snapshot();
    assert.ok(original.status === 'assessment' && original.phase === 'lost');
    mono = scenario === 'equal' ? 45000 : scenario === 'later' ? 45001 : 44999;
    const leave = owner.subscribe(() => {
      const s = owner.snapshot();
      if (s.status !== 'assessment' || s.phase !== 'recovering') return;
      compete(owner);
      void actions.issue();
      void actions.retry();
      void actions.submit(q, answer);
      if (scenario === 'subscriber') mono = 45001;
      if (scenario === 'wall') wall = 45000;
      if (scenario === 'dispose') owner.dispose();
      if (scenario === 'prepare') {
        const encode = TextEncoder.prototype.encode;
        t.mock.method(TextEncoder.prototype, 'encode', function(this: TextEncoder, input: string) {
          mono = 45000;
          return encode.call(this, input);
        });
      }
    });
    await actions.retry();
    leave();
    await actions.retry();
    const final = owner.snapshot();
    if (scenario === 'allowed') assert.ok(final.status === 'assessment' && final.phase === 'graded');
    else {
      if (scenario === 'dispose') assert.equal(final.status, 'unavailable');
      else {
        assert.ok(final.status === 'assessment' && final.phase === 'closed');
        assert.equal(final.submission, original.submission);
      }
      compete(owner);
      await actions.issue();
      await actions.submit(q, answer);
    }
    const dispatched = ['allowed', 'conflict', 'busy', 'lost again'].includes(scenario);
    assert.equal(transport.mock.callCount(), dispatched ? 3 : 2);
    assert.deepEqual(posts, Array(dispatched ? 2 : 1).fill(original.submission.body));
  });
}

for (const operation of ['explain', 'hint', 'message', 'lost message']) {
  test('pending and unresolved ' + operation + ' excludes issuance', async t => {
    const owner = create();
    t.after(() => owner.dispose());
    const calls = t.mock.method(globalThis, 'fetch', async () => {
      if (operation === 'lost message') throw new TypeError();
      return Response.json({});
    });
    const work = operation.includes('message') ? owner.conversation!.send('Why?')
      : owner.start(concept.conceptId, operation === 'hint' ? 1 : undefined);
    await owner.practice!.issue();
    await work;
    await owner.practice!.issue();
    assert.equal(calls.mock.callCount(), 1);
  });
}

test('filtered conflict and malformed recovery keep protection through deliberate session-wide recovery', async t => {
  const owner = create();
  const urls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    urls.push(url);
    if (urls.length === 1) return failure(409, 'BUSY');
    return Response.json(urls.length === 2 ? {} : question);
  });
  const actions = owner.practice!;
  owner.subscribe(() => {
    const s = owner.snapshot();
    if (s.status === 'assessment' && s.phase === 'issuing') {
      void actions.issue();
      compete(owner);
    }
  });
  await actions.issue(objective.objectiveId);
  compete(owner);
  await actions.issue();
  compete(owner);
  await actions.issue();
  compete(owner);
  assert.deepEqual(ready(owner), question);
  assert.equal(urls.length, 3);
  assert.ok(urls[0].includes('?objectiveId='));
  assert.ok(urls.slice(1).every(url => url.endsWith('/questions')));
});

test('only documented unscored text permits a revised logical answer', async t => {
  const owner = create();
  const calls: SubmitAnswerRequest[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/questions')) return Response.json(question);
    calls.push(JSON.parse(String(init.body)));
    return calls.length === 1 ? failure(422, 'CONTENT_UNAVAILABLE', 'Answer could not be graded. Please clarify and retry.') : Response.json(result);
  });
  const actions = owner.practice!;
  await actions.issue();
  const q = ready(owner);
  const pending = actions.submit(q, answer);
  compete(owner);
  await actions.submit(q, answer);
  await pending;
  await actions.submit(q, answer);
  compete(owner);
  await actions.submit(q, { kind: 'text', text: 'Revised' });
  assert.equal(calls.length, 2);
  assert.notEqual(calls[0].clientRequestId, calls[1].clientRequestId);
  assert.equal(calls[0].questionIssueId, calls[1].questionIssueId);
  await actions.issue();
  await actions.submit(q, answer);
  assert.notEqual(ready(owner), q);
  assert.equal(calls.length, 2);
});

for (const [status, code, expected] of [[503,'SERVICE_UNAVAILABLE','unconfirmed'], [422,'CONTENT_UNAVAILABLE','unconfirmed'],
  [409,'SESSION_NOT_ACTIVE','inactive'], [404,'UNKNOWN_ID','closed'], [409,'BUSY','unconfirmed']] as const) {
  test('blocked answer ' + code, async t => {
    const owner = create();
    const calls = t.mock.method(globalThis, 'fetch', async (url: string) =>
      url.endsWith('/questions') ? Response.json(question) : failure(status, code));
    await owner.practice!.issue();
    const q = ready(owner);
    await owner.practice!.submit(q, answer);
    compete(owner);
    await owner.practice!.issue();
    await owner.practice!.submit(q, answer);
    const state = owner.snapshot();
    assert.ok(state.status === 'assessment' && state.phase === expected);
    assert.equal(calls.mock.callCount(), 2);
  });
}

test('arrangement retains frozen complete ordering across draft edits and late disposal', async t => {
  const owner = create();
  const items = ['a','b'].map(itemId => ({ itemId, label: itemId }));
  const calls = t.mock.method(globalThis, 'fetch', async (url: string) => url.endsWith('/questions')
    ? Response.json({ ...question, answerKind: 'arrangement', arrangementItems: items }) : Response.json(result));
  await owner.practice!.issue();
  const q = ready(owner);
  for (const itemIds of [['a'], ['a','a'], ['a','z']]) await owner.practice!.submit(q, { kind: 'arrangement', itemIds });
  const itemIds = ['b','a'];
  const work = owner.practice!.submit(q, { kind: 'arrangement', itemIds });
  itemIds.reverse();
  const state = owner.snapshot();
  assert.ok(state.status === 'assessment' && state.phase === 'submitting');
  const retained = state.submission.request.answer;
  assert.ok(retained.kind === 'arrangement' && Object.isFrozen(retained.itemIds));
  assert.deepEqual(retained.itemIds, ['b','a']);
  owner.dispose();
  await work;
  assert.equal(owner.snapshot().status, 'unavailable');
  assert.equal(calls.mock.callCount(), 2);
});

for (const end of [9999, 10000, 10001]) {
  test('a valid grade still requires timely body completion at ' + end + ' ms', async t => {
    let now = 0;
    t.mock.method(performance, 'now', () => now);
    const owner = create();
    t.after(() => owner.dispose());
    let finish!: (value: typeof result) => void;
    const body = new Promise<typeof result>(resolve => { finish = resolve; });
    const transport = t.mock.method(globalThis, 'fetch', async (url: string) => url.endsWith('/questions')
      ? Response.json(question) : { status: 200, json: () => body });
    const actions = owner.practice!;
    await actions.issue();
    const work = actions.submit(ready(owner), answer);
    await Promise.resolve();
    compete(owner);
    now = end;
    finish(result);
    await work;
    const state = owner.snapshot();
    assert.ok(state.status === 'assessment');
    assert.equal(state.phase, end < 10000 ? 'graded' : 'unconfirmed');
    await actions.retry();
    assert.equal(transport.mock.callCount(), 2);
  });
}

test('recovery rejection cannot release a lost submission or start a new issue', async t => {
  const owner = create();
  t.after(() => owner.dispose());
  let posts = 0;
  const transport = t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.endsWith('/questions')) return Response.json(question);
    if (++posts === 1) throw new TypeError();
    return failure(400, 'INVALID_REQUEST');
  });
  const actions = owner.practice!;
  await actions.issue();
  const q = ready(owner);
  await actions.submit(q, answer);
  const original = owner.snapshot();
  assert.ok(original.status === 'assessment' && original.phase === 'lost');
  await actions.retry();
  await actions.submit(q, answer);
  await actions.issue();
  compete(owner);
  const state = owner.snapshot();
  assert.ok(state.status === 'assessment' && state.phase === 'closed');
  assert.equal(state.submission, original.submission);
  assert.equal(transport.mock.callCount(), 3);
});

for (const outcome of ['grade', 'loss']) {
  for (const elapsed of [9999, 10000, 10001]) {
    test('AP28 combined answer preparation and body ' + outcome + ' at ' + elapsed + ' ms', async t => {
      let now = 0;
      t.mock.method(performance, 'now', () => now);
      const owner = create();
      t.after(() => owner.dispose());
      const transport = t.mock.method(globalThis, 'fetch', async (url: string) => url.endsWith('/questions')
        ? Response.json(question) : { status: 200, json: async () => {
          now += elapsed - 6000;
          if (outcome === 'loss') throw new TypeError();
          return result;
        } });
      const actions = owner.practice!;
      await actions.issue();
      const q = ready(owner);
      const encode = TextEncoder.prototype.encode;
      t.mock.method(TextEncoder.prototype, 'encode', function(this: TextEncoder, input: string) {
        now += 6000;
        return encode.call(this, input);
      });
      const work = actions.submit(q, answer);
      const original = owner.snapshot();
      assert.ok(original.status === 'assessment' && original.phase === 'submitting');
      await work;
      const state = owner.snapshot();
      assert.ok(state.status === 'assessment');
      assert.equal(state.phase, elapsed >= 10000 ? 'unconfirmed' : outcome === 'loss' ? 'lost' : 'graded');
      if (state.phase === 'unconfirmed' || state.phase === 'lost') {
        assert.equal(state.submission, original.submission);
        assert.equal(state.submission.started, 0);
        if (state.phase === 'unconfirmed') await actions.retry();
        await actions.submit(q, answer);
        compete(owner);
      }
      assert.equal(transport.mock.callCount(), 2);
    });
  }
}

test('AP28 recovery preparation exhausts ten seconds inside the original 45 seconds', async t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const owner = create();
  t.after(() => owner.dispose());
  const transport = t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.endsWith('/questions')) return Response.json(question);
    throw new TypeError();
  });
  const actions = owner.practice!;
  await actions.issue();
  const q = ready(owner);
  await actions.submit(q, answer);
  const original = owner.snapshot();
  assert.ok(original.status === 'assessment' && original.phase === 'lost');
  now = 20000;
  const encode = TextEncoder.prototype.encode;
  t.mock.method(TextEncoder.prototype, 'encode', function(this: TextEncoder, input: string) {
    now += 10000;
    return encode.call(this, input);
  });
  await actions.retry();
  const state = owner.snapshot();
  assert.ok(state.status === 'assessment' && state.phase === 'closed');
  assert.equal(state.submission, original.submission);
  await actions.retry();
  await actions.submit(q, answer);
  compete(owner);
  assert.equal(transport.mock.callCount(), 2);
});
