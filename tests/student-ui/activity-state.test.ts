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

function compete(owner: Owner) {
  void owner.start(concept.conceptId);
  void owner.start(concept.conceptId, 1);
  void owner.conversation!.send('Why?');
  void owner.conversation!.retry();
  void owner.practice!.issue();
  void owner.practice!.retry();
  void owner.activity!.start();
}

for (const operation of ['start', 'complete'] as const) {
  const budget = operation === 'start' ? 8000 : 12000;
  for (const scenario of ['early', 'equal', 'later', 'setup', 'late body', 'late error', 'early loss', 'late loss', 'error loss', 'dispose']) {
    test(operation + ' continuous budget and fetch count: ' + scenario, async t => {
      let now = 0;
      t.mock.method(performance, 'now', () => now);
      const owner = create();
      t.after(() => owner.dispose());
      const actions = owner.activity!;
      const transport = t.mock.method(globalThis, 'fetch', async (url: string) => {
        if (operation === 'complete' && url.endsWith('/start')) return Response.json(run);
        const error = scenario === 'late error' || scenario === 'error loss';
        return { status: error ? 422 : 200, json: async () => {
          if (scenario.startsWith('late ')) now += 1000;
          if (scenario.endsWith('loss')) throw new TypeError();
          if (error) return { error: { code: 'CONTENT_UNAVAILABLE', message: 'Activity answer could not be graded. Please clarify and retry.' } };
          return structuredClone(operation === 'start' ? run : result);
        } };
      });
      if (operation === 'complete') { await actions.start(); fill(owner); }
      const before = transport.mock.callCount();
      const encode = TextEncoder.prototype.encode;
      t.mock.method(TextEncoder.prototype, 'encode', function(this: TextEncoder, value: string) {
        now += budget + (scenario === 'equal' ? 0 : scenario === 'later' ? 1 : scenario.startsWith('late ') ? -1000 : -1);
        return encode.call(this, value);
      });
      const delays: number[] = [];
      const schedule = setTimeout;
      t.mock.method(globalThis, 'setTimeout', (fn: () => void, delay: number) => {
        delays.push(delay);
        if (scenario === 'setup') now++;
        return schedule(fn, delay);
      });
      owner.subscribe(() => {
        const state = owner.snapshot();
        if (state.status !== 'activity' || !['starting','completing'].includes(state.phase)) return;
        if (scenario === 'dispose') owner.dispose();
        else { compete(owner); void actions.finish(state); void actions.recoverStart(); }
      });
      if (operation === 'start') await actions.start();
      else await actions.finish(snapshot(owner));
      const stopped = ['equal','later','setup','dispose'].includes(scenario);
      assert.equal(transport.mock.callCount() - before, stopped ? 0 : 1);
      if (scenario === 'dispose') { assert.equal(owner.snapshot().status, 'unavailable'); return; }
      if (['equal','later'].includes(scenario)) assert.deepEqual(delays, []);
      else assert.equal(delays[0], scenario.startsWith('late ') ? 1000 : 1);
      const state = snapshot(owner);
      if (stopped) assert.equal(state.phase, operation === 'start' ? 'rejected' : 'active');
      else if (scenario === 'early') assert.equal(state.phase, operation === 'start' ? 'active' : 'terminal');
      else {
        assert.equal(state.phase, operation === 'start' ? 'unknown' : scenario === 'early loss' ? 'lost' : 'closed');
        if (scenario.startsWith('late ')) assert.ok('reason' in state && state.reason === 'timeout');
        compete(owner);
        assert.equal(transport.mock.callCount() - before, 1);
      }
    });
  }
}

test('start loss then blocked recovery keeps original request, excludes replacement and permits deliberate recovery', async t => {
  const owner = create();
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const actions = owner.activity!;
  let first = true;
  const calls = t.mock.method(globalThis, 'fetch', async () => {
    if (first) { first = false; throw new TypeError(); }
    return Response.json(run);
  });
  await actions.start();
  const original = snapshot(owner);
  assert.ok(original.phase === 'unknown');
  const encode = TextEncoder.prototype.encode;
  const mock = t.mock.method(TextEncoder.prototype, 'encode', function(this: TextEncoder, value: string) {
    now += 8000;
    return encode.call(this, value);
  });
  await actions.recoverStart();
  mock.mock.restore();
  const retained = snapshot(owner);
  assert.ok(retained.phase === 'unknown');
  assert.equal(retained.request, original.request);
  compete(owner);
  assert.equal(calls.mock.callCount(), 1);
  await actions.recoverStart();
  assert.equal(snapshot(owner).phase, 'active');
  assert.equal(calls.mock.callCount(), 2);
});

for (const scenario of ['39999','40000','40001','subscriber','wall','prepare','attempt','dispose','lost again','conflict','busy','inactive','malformed']) {
  test('exact completion recovery: ' + scenario, async t => {
    let now = 0;
    let wall = 0;
    t.mock.method(performance, 'now', () => now);
    t.mock.method(Date, 'now', () => wall);
    const owner = create();
    t.after(() => owner.dispose());
    const actions = owner.activity!;
    const attempts: string[] = [];
    const transport = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
      if (url.endsWith('/start')) return Response.json(run);
      attempts.push(url + init.body);
      if (attempts.length === 1 || scenario === 'lost again') throw new TypeError();
      if (scenario === 'malformed') return Response.json({});
      if (scenario === '39999') return Response.json(result);
      const code = scenario === 'conflict' ? 'IDEMPOTENCY_CONFLICT' : scenario === 'busy' ? 'BUSY' : 'SESSION_NOT_ACTIVE';
      return Response.json({ error: { code, message: 'Unavailable.' } }, { status: 409 });
    });
    await actions.start();
    await actions.finish(fill(owner));
    const original = snapshot(owner);
    assert.ok(original.phase === 'lost');
    now = Number(scenario) || (scenario === 'attempt' ? 15000 : 39999);
    owner.subscribe(() => {
      const s = owner.snapshot();
      if (s.status !== 'activity' || s.phase !== 'recovering') return;
      compete(owner);
      void actions.finish(s);
      void actions.retry();
      if (scenario === 'subscriber') now++;
      if (scenario === 'wall') wall = 40000;
      if (scenario === 'dispose') owner.dispose();
      if (scenario === 'prepare' || scenario === 'attempt') {
        const encode = TextEncoder.prototype.encode;
        t.mock.method(TextEncoder.prototype, 'encode', function(this: TextEncoder, value: string) {
          now += scenario === 'attempt' ? 12000 : 1;
          return encode.call(this, value);
        });
      }
    });
    await actions.retry();
    await actions.retry();
    if (scenario === '39999') assert.equal(snapshot(owner).phase, 'terminal');
    else if (scenario === 'dispose') assert.equal(owner.snapshot().status, 'unavailable');
    else {
      const final = snapshot(owner);
      assert.ok(final.phase === 'closed');
      assert.equal(final.submission, original.submission);
      compete(owner);
      await actions.finish(final);
      await actions.recoverStart();
    }
    const sent = ['39999','lost again','conflict','busy','inactive','malformed'].includes(scenario);
    assert.equal(transport.mock.callCount(), sent ? 3 : 2);
    assert.deepEqual(attempts, Array(sent ? 2 : 1).fill(attempts[0]));
  });
}

for (const earlier of ['explain','hint','send','message loss','question','question loss','answer','answer loss']) {
  test('shared owner excludes start during ' + earlier, async t => {
    const owner = create();
    t.after(() => owner.dispose());
    const calls = t.mock.method(globalThis, 'fetch', async (url: string) => {
      if (url.endsWith('/questions') && earlier !== 'question loss') return Response.json({
        ...question, questionIssueId: 'issue:00000000-0000-4000-8000-000000000003' });
      if (earlier.endsWith('loss')) throw new TypeError();
      return Response.json({});
    });
    const work = earlier === 'explain' || earlier === 'hint' ? owner.start(concept.conceptId, earlier === 'hint' ? 1 : undefined)
      : earlier === 'send' || earlier === 'message loss' ? owner.conversation!.send('Why?') : owner.practice!.issue();
    await owner.activity!.start();
    await work;
    if (earlier.startsWith('answer')) {
      const ready = owner.snapshot();
      assert.ok(ready.status === 'assessment' && ready.phase === 'ready');
      const post = owner.practice!.submit(ready.question, { kind: 'text', text: 'A' });
      await owner.activity!.start();
      await post;
    }
    await owner.activity!.start();
    assert.equal(calls.mock.callCount(), earlier.startsWith('answer') ? 2 : 1);
  });
}

test('ordered, frozen answers survive draft edits and duplicate finish; next run has no drafts', async t => {
  const owner = create();
  const actions = owner.activity!;
  const order = { ...question, questionId: 'demo:question:two' as const, answerKind: 'arrangement',
    arrangementItems: ['a', 'b'].map(itemId => ({ itemId, label: itemId })) };
  let id = run.activityRunId;
  const calls = t.mock.method(globalThis, 'fetch', async (url: string) => url.endsWith('/start')
    ? Response.json({ ...run, activityRunId: id, questions: [question, order] })
    : Response.json({ ...result, score: { earned: 1, possible: 2 } }));
  await actions.start();
  const original = snapshot(owner);
  assert.ok(original.phase === 'active');
  const itemIds = ['b','a'];
  actions.edit(original.run, order.questionId, { kind: 'arrangement', itemIds });
  await actions.finish(snapshot(owner));
  assert.equal(calls.mock.callCount(), 1);
  const ready = fill(owner);
  const pending = actions.finish(ready);
  const s = snapshot(owner);
  assert.ok(s.phase === 'completing');
  itemIds.reverse();
  actions.edit(original.run, question.questionId, 'changed');
  const { responses, clientRequestId } = s.submission.request;
  assert.match(clientRequestId, /^[a-f0-9-]{14}4[a-f0-9-]{21}$/);
  assert.deepEqual(responses.map(r => r.questionId), [question.questionId, order.questionId]);
  const answer = responses[1].answer;
  assert.ok(answer.kind === 'arrangement' && Object.isFrozen(answer.itemIds));
  assert.deepEqual(answer.itemIds, ['b','a']);
  assert.ok([s.submission,s.submission.request,responses,...responses,...responses.map(r => r.answer)].every(Object.isFrozen));
  await actions.finish(ready);
  await pending;
  assert.equal(calls.mock.callCount(), 2);
  id = 'run:00000000-0000-4000-8000-000000000002';
  await actions.start();
  actions.edit(original.run, question.questionId, 'stale');
  const next = snapshot(owner);
  assert.ok(next.phase === 'active' && next.drafts.size === 0);
});

test('only documented uncertainty permits revision with a fresh UUID', async t => {
  const owner = create();
  const actions = owner.activity!;
  const keys: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/start')) return Response.json(run);
    keys.push(JSON.parse(String(init.body)).clientRequestId);
    return keys.length === 1 ? Response.json({ error: { code: 'CONTENT_UNAVAILABLE',
      message: 'Activity answer could not be graded. Please clarify and retry.' } }, { status: 422 }) : Response.json(result);
  });
  await actions.start();
  await actions.finish(fill(owner));
  const clarify = snapshot(owner);
  assert.ok(clarify.phase === 'clarify');
  await actions.finish(clarify);
  compete(owner);
  assert.equal(keys.length, 1);
  actions.edit(clarify.run, question.questionId, 'Revised');
  await actions.finish(snapshot(owner));
  assert.equal(keys.length, 2);
  assert.notEqual(keys[0], keys[1]);
  assert.equal(snapshot(owner).phase, 'terminal');
});

test('oversized Unicode collection preserves editable run without a completion POST', async t => {
  const owner = create();
  const actions = owner.activity!;
  const calls = t.mock.method(globalThis, 'fetch', async () => Response.json({ ...run,
    questions: [1,2,3].map(i => ({ ...question, questionId: 'demo:question:q' + i })) }));
  await actions.start();
  const active = snapshot(owner);
  assert.ok(active.phase === 'active');
  for (const q of active.run.questions) actions.edit(active.run, q.questionId, 'म'.repeat(1000));
  await actions.finish(snapshot(owner));
  const state = snapshot(owner);
  assert.ok(state.phase === 'active' && state.reason === 'size' && state.drafts.size === 3);
  assert.equal(calls.mock.callCount(), 1);
});

test('public long question ID retains ownership and cannot be replaced or submitted', async t => {
  const owner = create();
  const calls = t.mock.method(globalThis, 'fetch', async () => Response.json({ ...run,
    questions: [{ ...question, questionId: 'demo:question:' + 'x'.repeat(121) }] }));
  await owner.activity!.start();
  const state = snapshot(owner);
  assert.ok(state.phase === 'unsupported' && state.run.activityRunId === run.activityRunId);
  compete(owner);
  await owner.activity!.confirmIncomplete(state);
  assert.equal(calls.mock.callCount(), 1);
});

test('disposal during an outstanding request suppresses late publication', async t => {
  const owner = create();
  const transport = t.mock.method(globalThis, 'fetch', async () => Response.json(run));
  const work = owner.activity!.start();
  owner.dispose();
  await work;
  await owner.activity!.start();
  assert.equal(owner.snapshot().status, 'unavailable');
  assert.equal(transport.mock.callCount(), 1);
});

test('a verified unscored exact retry allows revision on the same run, never automatic replay', async t => {
  const owner = create();
  t.after(() => owner.dispose());
  const actions = owner.activity!;
  const bodies: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/start')) return Response.json(run);
    bodies.push(String(init.body));
    if (bodies.length === 1) throw new TypeError();
    if (bodies.length === 2) return Response.json({ error: { code: 'CONTENT_UNAVAILABLE',
      message: 'Activity answer could not be graded. Please clarify and retry.' } }, { status: 422 });
    return Response.json(result);
  });
  await actions.start();
  await actions.finish(fill(owner));
  assert.equal(bodies.length, 1);
  await actions.retry();
  const revised = snapshot(owner);
  assert.ok(revised.phase === 'clarify');
  assert.equal(bodies[0], bodies[1]);
  await actions.finish(revised);
  assert.equal(bodies.length, 2);
  actions.edit(revised.run, question.questionId, 'Different observation');
  await actions.finish(snapshot(owner));
  assert.notEqual(JSON.parse(bodies[2]).clientRequestId, JSON.parse(bodies[0]).clientRequestId);
  assert.equal(snapshot(owner).phase, 'terminal');
});
