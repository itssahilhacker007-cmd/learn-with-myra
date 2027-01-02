import { lamp } from '../../src/student/activities/gameRenderers';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { createEducationClient } from '../../src/student/api/educationClient';
import { createProgressOwner } from '../../src/student/progress/progressState';
import { createTeachingOwner, type Established } from '../../src/student/classroom/teachingState';

const subject = (key: string) => ({ subjectId: 'demo:subject:' + key, label: key === 'a' ? 'Science' : 'History',
  chapters: [{ chapterId: 'demo:chapter:' + key, label: key }] });
const row = (key: string, state = 'practiced') => ({ objectiveId: 'demo:objective:' + key, state });
const data = (revision = 0, ...objectives: ReturnType<typeof row>[]) => ({ revision, objectives, unlockedActivityIds: [] });
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const history = 'demo:subject:b';
function setup(t: TestContext) {
  const calls: string[] = [];
  const env = {
    key: 'a',
    activity: async (_path: string, _body: string): Promise<Response> => { throw new Error('Unexpected activity'); },
    objective: '',
    grade: async () => grade(1),
    bodies: [] as string[],
    answer: async (_signal: AbortSignal) => Response.json(data()),
    adjust: (_path: string, _body: any) => {},
  };
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const path = url.split('/v1/')[1];
    calls.push(path);
    if (path.startsWith('activities/')) return env.activity(path, String(init.body));
    if (path.startsWith('progress')) return env.answer(init.signal!);
    if (path.endsWith('/questions')) return Response.json({ questionId: 'demo:question:a', objectiveId: env.objective || row(env.key).objectiveId,
      questionIssueId: 'issue:00000000-0000-4000-8000-000000000002', prompt: 'Observe', answerKind: 'text' });
    if (path.endsWith('/answers')) {
      env.bodies.push(String(init.body));
      return env.grade();
    }
    const key = path.slice(-1);
    const chapterId = 'demo:chapter:' + key;
    const topicId = 'demo:topic:' + key;
    const goals = [key, key + '2'].map(k => ({ objectiveId: row(k).objectiveId, topicId, description: k }));
    const body = path === 'catalog' ? { subjects: [subject('a'), subject('b')] }
      : path.startsWith('chapters/') ? { chapterId, subjectId: subject(key).subjectId, title: key,
        topics: [{ topicId, title: key, objectiveIds: goals.map(g => g.objectiveId) }] }
      : { topicId, chapterId, title: key, objectives: goals, concepts: [], references: [], lessonIds: [] };
    await env.adjust(path, body);
    return Response.json(body);
  });
  const create = () => createProgressOwner(createEducationClient('test-only', new AbortController().signal));
  const client = createEducationClient('test-only', new AbortController().signal);
  const owner = createProgressOwner(client);
  t.after(() => owner.dispose());
  return { env, owner, create, calls, client };
}

test('deliberate entry publishes a complete verified inventory with missing records, scoped reads only', async t => {
  const { owner, calls } = setup(t);
  assert.deepEqual(calls, []);
  const pending = owner.open();
  assert.equal(owner.snapshot().status, 'loading');
  await pending;
  const state = owner.snapshot();
  assert.ok(state.status === 'ready');
  assert.equal(state.view.hasRecords, false);
  assert.equal(state.view.chapters[0].topics[0].goals.length, 2);
  assert.deepEqual(calls, ['catalog','chapters/demo:chapter:a','topics/demo:topic:a','progress?subjectId=demo%3Asubject%3Aa']);
  await owner.select('demo:subject:unknown');
  assert.equal(calls.length, 4);
});

for (const violation of ['subject','chapter','topic','duplicate','missing','foreign','owner','duplicate rows']) {
  test('reject inconsistent curriculum or progress: ' + violation, async t => {
    const { env, owner } = setup(t);
    if (violation === 'owner') await owner.open();
    env.adjust = (path, body) => {
      if (path.startsWith('chapters')) {
        if (violation === 'subject') body.subjectId = history;
        if (violation === 'duplicate') body.topics[0].objectiveIds[1] = row('a').objectiveId;
        if (violation === 'owner') body.topics[0].objectiveIds[0] = row('a').objectiveId;
      }
      if (path.startsWith('topics')) {
        if (violation === 'chapter') body.chapterId = 'demo:chapter:b';
        if (violation === 'topic') body.objectives[0].topicId = 'demo:topic:other';
        if (violation === 'missing') body.objectives.pop();
        if (violation === 'owner') body.objectives[0].objectiveId = row('a').objectiveId;
      }
    };
    if (violation === 'foreign') env.answer = async () => Response.json(data(1,row('b')));
    if (violation === 'duplicate rows') env.answer = async () => Response.json(data(1,row('a'),row('a')));
    await (violation === 'owner' ? owner.select(history) : owner.open());
    assert.equal(owner.snapshot().status, 'unavailable');
  });
}

test('same-scope equivalence is ordered by identity, revisions are learner-wide across scopes and visits', async t => {
  const { env, owner, create } = setup(t);
  const queue = [data(2,row('a'),row('a2')),data(2,row('a2'),row('a')),data(2,row('a','mastered')),
    data(2,row('b')),data(3,row('b')),data(2),data(1),data(0)];
  env.answer = async () => Response.json(queue.shift());
  await owner.open();
  await owner.refresh();
  assert.equal(owner.snapshot().status, 'ready');
  await owner.refresh();
  const mismatch = owner.snapshot();
  assert.ok(mismatch.status === 'unavailable' && mismatch.reason === 'inconsistent' && mismatch.view);
  await owner.select(history);
  assert.equal(owner.snapshot().status, 'ready');
  await owner.refresh();
  assert.equal(owner.snapshot().status, 'ready');
  await owner.select('demo:subject:a');
  const stale = owner.snapshot();
  assert.ok(stale.status === 'unavailable' && stale.reason === 'stale' && !stale.view);
  owner.leave();
  await owner.open();
  assert.equal(owner.snapshot().status, 'unavailable');
  owner.dispose();
  const next = create();
  await next.open();
  assert.equal(next.snapshot().status, 'ready');
  next.dispose();
});

for (const end of ['success','failure','leave','dispose']) test('ignored abort suppresses late ' + end, async t => {
  const { env, owner, calls } = setup(t);
  await owner.open();
  const entered = deferred<AbortSignal>();
  const held = deferred<Response>();
  env.answer = signal => { entered.resolve(signal); return held.promise; };
  const earlier = owner.refresh();
  const signal = await entered.promise;
  assert.equal(owner.snapshot().status, 'refreshing');
  await owner.refresh();
  assert.equal(calls.length, 8);
  env.answer = async () => Response.json(data(1,row('b')));
  if (end === 'leave') owner.leave();
  else if (end === 'dispose') owner.dispose();
  else await owner.select(history);
  assert.ok(signal.aborted);
  const latest = owner.snapshot();
  if (end === 'failure') held.reject(new TypeError());
  else held.resolve(Response.json(data(5,row('a'))));
  await earlier;
  assert.equal(owner.snapshot(), latest);
  assert.equal(latest.status, end === 'leave' ? 'idle' : end === 'dispose' ? 'disposed' : 'ready');
});

test('disposal during loading notification prevents transport', async t => {
  const { owner, calls } = setup(t);
  owner.subscribe(() => { if (owner.snapshot().status === 'loading') owner.dispose(); });
  await owner.open();
  assert.deepEqual(calls, []);
});

test('access loss immediately removes the retained view and subject inventory', async t => {
  const { owner, env } = setup(t);
  await owner.open();
  env.answer = async () => Response.json({ error: { code: 'SERVICE_UNAVAILABLE' } }, { status: 403 });
  await owner.refresh();
  assert.deepEqual(owner.snapshot(), { status: 'unavailable', subjects: [], reason: 'learner' });
});

test('long public objective identity survives both metadata joins and progress projection', async t => {
  const { owner, env } = setup(t);
  const id = 'demo:objective:'.padEnd(160,'a');
  env.adjust = (path, body) => {
    if (path.startsWith('chapters')) body.topics[0].objectiveIds[0] = id;
    if (path.startsWith('topics')) body.objectives[0].objectiveId = id;
  };
  env.answer = async () => Response.json(data(1,{ objectiveId: id, state: 'in_progress' }));
  await owner.open();
  const state = owner.snapshot();
  assert.ok(state.status === 'ready');
  assert.deepEqual(state.view.chapters[0].topics[0].goals[0], { objectiveId: id, state: 'in_progress', description: 'a' });
});

const grade = (progressRevision: number) => Response.json({
  questionId: 'demo:question:a', correct: true, feedback: 'Recorded', progressRevision,
});

async function practice(t: TestContext, key: 'a' | 'b' = 'a') {
  const context = setup(t);
  context.env.key = key;
  const topicId = `demo:topic:${key}` as const;
  const sessionId = 'session:00000000-0000-4000-8000-000000000001' as const;
  const chapter = { chapterId: `demo:chapter:${key}` as const, label: 'Chapter' };
  const topic = { topicId, title: 'Topic', objectiveIds: [] };
  const room: Established = { status: 'established',
    session: { topicId, sessionId, state: 'active', requestedLanguage: 'en', startedAt: '2026-01-01T00:00:00.000Z' },
    context: { page: { level: 'topic', topic, chapter, subject: { subjectId: `demo:subject:${key}`, label: subject(key).label, chapters: [chapter] } },
      detail: { ...topic, chapterId: chapter.chapterId, concepts: [], lessonIds: [], references: [],
        objectives: [{ topicId, objectiveId: `demo:objective:${key}`, description: 'Observe' }] } } };
  const teaching = createTeachingOwner(room, context.client);
  const detach = context.owner.observeProgress(teaching);
  t.after(() => { detach(); teaching.dispose(); });
  await teaching.practice!.issue();
  const ready = teaching.snapshot();
  assert.ok(ready.status === 'assessment' && ready.phase === 'ready');
  const submit = () => teaching.practice!.submit(ready.question, { kind: 'text', text: 'Observation' });
  function graded(revision: number) {
    const state = teaching.snapshot();
    assert.ok(state.status === 'assessment' && state.phase === 'graded');
    assert.equal(state.result.progressRevision, revision);
  }
  return { ...context, teaching, submit, graded, detach };
}

test('a newer dashboard revision leaves the original lost answer, recovery clock and question untouched', async t => {
  const { owner, env, teaching, submit } = await practice(t);
  env.grade = async () => { throw new TypeError(); };
  await submit();
  const lost = teaching.snapshot();
  assert.ok(lost.status === 'assessment' && lost.phase === 'lost');
  env.answer = async () => Response.json(data(7,row('a')));
  await owner.open();
  assert.equal(owner.snapshot().status, 'ready');
  owner.leave();
  assert.equal(teaching.snapshot(), lost);
});

test('verified subject with no objectives is distinct from missing progress and metadata errors', async t => {
  const { owner, env } = setup(t);
  env.adjust = (path, body) => {
    if (path.startsWith('chapters')) body.topics[0].objectiveIds = [];
    if (path.startsWith('topics')) body.objectives = [];
  };
  await owner.open();
  const state = owner.snapshot();
  assert.ok(state.status === 'ready' && !state.view.hasGoals && !state.view.hasRecords);
  env.adjust = (path, body) => { if (path === 'catalog') body.subjects.shift(); };
  await owner.refresh();
  const missing = owner.snapshot();
  assert.ok(missing.status === 'unavailable' && missing.reason === 'missing' && !missing.view);
});

test('lower revision leaves the verified same-scope view explicitly retained', async t => {
  const { owner, env } = setup(t);
  env.answer = async () => Response.json(data(4,row('a','not_started')));
  await owner.open();
  const current = owner.snapshot();
  assert.ok(current.status === 'ready');
  const goals = current.view.chapters[0].topics[0].goals;
  assert.deepEqual(goals.map(g => g.state), ['not_started', undefined]);
  env.answer = async () => Response.json(data(3));
  await owner.refresh();
  const older = owner.snapshot();
  assert.ok(older.status === 'unavailable' && older.reason === 'stale' && older.view === current.view);
});

test('navigation during dependent metadata reads prevents progress dispatch', async t => {
  const { owner, env, calls } = setup(t);
  env.adjust = path => { if (path.startsWith('topics')) owner.leave(); };
  await owner.open();
  assert.equal(owner.snapshot().status, 'idle');
  assert.equal(calls.some(path => path.startsWith('progress')), false);
});

test('shared client A: accepted grade outruns a held empty progress response', async t => {
  const { owner, env, submit, graded, calls } = await practice(t);
  const answer = deferred<Response>();
  const get = deferred<Response>();
  const started = deferred<void>();
  env.grade = () => answer.promise;
  env.answer = () => { started.resolve(); return get.promise; };
  const states: string[] = [];
  owner.subscribe(() => states.push(owner.snapshot().status));
  const submitting = submit();
  const loading = owner.open();
  await started.promise;
  answer.resolve(grade(1));
  await submitting;
  graded(1);
  get.resolve(Response.json(data()));
  await loading;
  const stale = owner.snapshot();
  assert.ok(stale.status === 'unavailable' && stale.reason === 'stale' && !stale.view);
  assert.ok(!states.includes('ready'));
  assert.equal(env.bodies.length, 1);
  assert.equal(calls.filter(p => p.startsWith('progress')).length, 1);
  graded(1);
});

test('shared client B: visible empty record becomes previous until deliberate refresh', async t => {
  const { owner, env, submit, graded, calls, teaching } = await practice(t);
  const answer = deferred<Response>();
  env.grade = () => answer.promise;
  const submitting = submit();
  const pending = teaching.snapshot();
  await owner.open();
  assert.equal(teaching.snapshot(), pending);
  const before = owner.snapshot();
  assert.ok(before.status === 'ready' && !before.view.hasRecords);
  const requests = calls.length;
  answer.resolve(grade(1));
  await submitting;
  graded(1);
  const stale = owner.snapshot();
  assert.ok(stale.status === 'unavailable' && stale.reason === 'stale' && stale.view === before.view);
  assert.equal(stale.view.chapters[0].topics[0].goals[0].state, undefined);
  assert.equal(calls.length, requests);
  env.answer = async () => Response.json(data(1, row('a')));
  await owner.refresh();
  const current = owner.snapshot();
  assert.ok(current.status === 'ready');
  assert.equal(current.view.chapters[0].topics[0].goals[0].state, 'practiced');
  assert.equal(env.bodies.length, 1);
});

for (const key of ['a', 'b'] as const) {
  const other = key === 'a' ? 'b' : 'a';
  test(subject(key).label + ' grade protects ' + subject(other).label + ' across visits', async t => {
    const { owner, submit, graded, env } = await practice(t, key);
    await owner.open();
    if (other === 'b') await owner.select(history);
    owner.leave();
    await submit();
    graded(1);
    await owner.open();
    const stale = owner.snapshot();
    assert.equal(stale.selected, subject(other).subjectId);
    assert.ok(stale.status === 'unavailable' && stale.reason === 'stale');
    env.answer = async () => Response.json(data(1, row(other)));
    await owner.refresh();
    assert.equal(owner.snapshot().status, 'ready');
    env.answer = async () => Response.json(data(1, row(key)));
    await owner.select(subject(key).subjectId);
    assert.equal(owner.snapshot().status, 'ready');
  });
}

test('equal grade preserves the current record and same-revision consistency checks', async t => {
  const { owner, submit, graded, env } = await practice(t);
  env.answer = async () => Response.json(data(1, row('a'), row('a2')));
  await owner.open();
  const before = owner.snapshot();
  assert.equal(before.status, 'ready');
  await submit();
  graded(1);
  assert.equal(owner.snapshot(), before);
  env.answer = async () => Response.json(data(1, row('a2'), row('a')));
  await owner.refresh();
  assert.equal(owner.snapshot().status, 'ready');
  env.answer = async () => Response.json(data(1, row('a', 'mastered')));
  await owner.refresh();
  const conflict = owner.snapshot();
  assert.ok(conflict.status === 'unavailable' && conflict.reason === 'inconsistent');
});

test('exact committed answer replay at 3 cannot lower a dashboard floor of 5', async t => {
  const { owner, submit, graded, teaching, env } = await practice(t);
  env.grade = async () => { throw new TypeError(); };
  await submit();
  const lost = teaching.snapshot();
  assert.ok(lost.status === 'assessment' && lost.phase === 'lost');
  env.answer = async () => Response.json(data(5, row('a')));
  await owner.open();
  const before = owner.snapshot();
  assert.equal(before.status, 'ready');
  assert.equal(teaching.snapshot(), lost);
  env.grade = async () => grade(3);
  await teaching.practice!.retry();
  graded(3);
  assert.deepEqual(env.bodies, [lost.submission.body, lost.submission.body]);
  assert.equal(owner.snapshot(), before);
  env.answer = async () => Response.json(data(3));
  await owner.refresh();
  const stale = owner.snapshot();
  assert.ok(stale.status === 'unavailable' && stale.reason === 'stale');
});

test('replacement context accepts zero despite old data and late accepted grade', async t => {
  const { owner, submit, graded, env, create } = await practice(t);
  env.answer = async () => Response.json(data(5, row('a')));
  await owner.open();
  assert.equal(owner.snapshot().status, 'ready');
  const held = deferred<Response>();
  env.grade = () => held.promise;
  const pending = submit();
  owner.dispose();
  env.answer = async () => Response.json(data());
  const next = create();
  t.after(() => next.dispose());
  await next.open();
  const before = next.snapshot();
  assert.ok(before.status === 'ready' && !before.view.hasRecords);
  held.resolve(grade(8));
  await pending;
  graded(8);
  assert.equal(next.snapshot(), before);
  assert.deepEqual(owner.snapshot(), { status: 'disposed', subjects: [], selected: undefined });
  await next.refresh();
  assert.equal(next.snapshot().status, 'ready');
});

for (const mode of ['invalid', 'rejected', 'expired', 'disposed', 'detached']) {
  test(mode + ' assessment cannot invalidate zero or raise the floor', async t => {
    const { owner, teaching, submit, graded, detach, env } = await practice(t);
    await owner.open();
    const before = owner.snapshot();
    let now = 0;
    t.mock.method(performance, 'now', () => now);
    const answer = deferred<Response>();
    env.grade = () => answer.promise;
    const pending = submit();
    if (mode === 'disposed') teaching.dispose();
    if (mode === 'detached') detach();
    if (mode === 'expired') now = 10_000;
    answer.resolve(mode === 'invalid' ? grade(1.5) : mode === 'rejected'
      ? new Response(await grade(8).text(), { status: 400 }) : grade(8));
    await pending;
    const state = teaching.snapshot();
    if (mode === 'detached') graded(8);
    else assert.ok(state.status !== 'assessment' || state.phase !== 'graded');
    assert.equal(owner.snapshot(), before);
    await owner.refresh();
    assert.equal(owner.snapshot().status, 'ready');
  });
}

test('invalid revision and foreign objective do not poison the floor', async t => {
  const { owner, env } = setup(t);
  for (const invalid of [data(4.5), data(9, row('b'))]) {
    env.answer = async () => Response.json(invalid);
    await owner.open();
    assert.equal(owner.snapshot().status, 'unavailable');
    owner.leave();
  }
  env.answer = async () => Response.json(data());
  await owner.open();
  assert.equal(owner.snapshot().status, 'ready');
});

test('grade during topic retrieval guards the subsequent progress publication', async t => {
  const { owner, env, submit, graded, calls } = await practice(t);
  const older = Response.json(data());
  const started = deferred<void>();
  const topic = deferred<void>();
  env.answer = async () => older;
  env.adjust = async path => {
    if (path.startsWith('topics')) {
      started.resolve();
      await topic.promise;
    }
  };
  const loading = owner.open();
  await started.promise;
  await submit();
  graded(1);
  assert.ok(!calls.some(p => p.startsWith('progress')));
  topic.resolve();
  await loading;
  const stale = owner.snapshot();
  assert.ok(stale.status === 'unavailable' && stale.reason === 'stale');
  assert.equal(calls.filter(p => p.startsWith('progress')).length, 1);
});

test('synchronous navigation and reentry see the raised floor before later grade observers', async t => {
  const { owner, teaching, submit, env, calls } = await practice(t);
  await owner.open();
  let reopened: Promise<void> | undefined;
  let observed: string | undefined;
  let notifications = 0;
  const unsubscribe = owner.subscribe(() => {
    if (owner.snapshot().status !== 'unavailable') return;
    notifications++;
    unsubscribe();
    owner.leave();
    reopened = owner.open();
  });
  teaching.subscribe(() => {
    const state = teaching.snapshot();
    if (state.status === 'assessment' && state.phase === 'graded') observed = owner.snapshot().status;
  });
  await submit();
  assert.equal(observed, 'loading');
  await reopened;
  const stale = owner.snapshot();
  assert.ok(stale.status === 'unavailable' && stale.reason === 'stale');
  assert.equal(notifications, 1);
  assert.equal(calls.filter(p => p.startsWith('progress')).length, 2);
  assert.equal(env.bodies.length, 1);
});

function combined(t: TestContext) {
  const context = setup(t);
  const { client, env, owner } = context;
  const chapter = { chapterId: lamp.chapterId, label: 'Lamp' };
  const topic = { topicId: lamp.topicId, title: 'Lamp', objectiveIds: [lamp.objectiveId] };
  const room: Established = { status: 'established',
    session: { sessionId: 'session:00000000-0000-4000-8000-000000000001', topicId: lamp.topicId,
      requestedLanguage: 'en', state: 'active', startedAt: '2026-01-01T00:00:00.000Z' },
    context: { page: { level: 'topic', topic, chapter, subject: { subjectId: lamp.subjectId, label: 'Science', chapters: [chapter] } },
      detail: { ...topic, chapterId: chapter.chapterId, concepts: [], lessonIds: [], references: [],
        objectives: [{ topicId: lamp.topicId, objectiveId: lamp.objectiveId, description: 'Observe' }] } } };
  const teaching = createTeachingOwner(room, client);
  const detach = owner.observeProgress(teaching);
  t.after(() => { detach(); teaching.dispose(); });
  const activity = teaching.activity!;
  const questionId = 'demo:question:one';
  const activityRunId = 'run:00000000-0000-4000-8000-000000000001';
  const bodies: string[] = [];
  const run = { sessionId: room.session.sessionId, activityRunId, gameId: lamp.gameId, activityId: lamp.activityId,
    questions: [{ questionId, objectiveId: lamp.objectiveId, prompt: 'Observe', answerKind: 'text' }], state: 'active' };
  const result = (progressRevision: number, incomplete = false) => Response.json({ activityRunId, progressRevision,
    state: incomplete ? 'incomplete' : 'completed', feedback: 'Recorded', remainingQuestionIds: incomplete ? [questionId] : [],
    ...(!incomplete && { score: { earned: 1, possible: 1 } }) });
  const transport = { start: async () => Response.json(run), finish: async () => result(1) };
  env.objective = lamp.objectiveId;
  env.activity = async (path, body) => {
    if (path === 'activities/start') return transport.start();
    bodies.push(body);
    return transport.finish();
  };
  async function edit() {
    await activity.start();
    const opened = teaching.snapshot();
    assert.ok(opened.status === 'activity' && opened.phase === 'active');
    activity.edit(opened.run, questionId, 'Light');
    const draft = teaching.snapshot();
    assert.ok(draft.status === 'activity' && draft.phase === 'active');
    return draft;
  }
  async function complete(revision: number, incomplete = false) {
    transport.finish = async () => result(revision, incomplete);
    if (incomplete) {
      await activity.start();
      const state = teaching.snapshot();
      assert.ok(state.status === 'activity' && state.phase === 'active');
      await activity.confirmIncomplete(state);
    } else await activity.finish(await edit());
    const settled = teaching.snapshot();
    assert.ok(settled.status === 'activity' && settled.phase === 'terminal');
    assert.equal(settled.result.progressRevision, revision);
    assert.equal(settled.result.state, incomplete ? 'incomplete' : 'completed');
  }
  async function assess(revision: number) {
    env.grade = async () => grade(revision);
    await teaching.practice!.issue();
    const state = teaching.snapshot();
    assert.ok(state.status === 'assessment' && state.phase === 'ready');
    await teaching.practice!.submit(state.question, { kind: 'text', text: 'Observation' });
    const settled = teaching.snapshot();
    assert.ok(settled.status === 'assessment' && settled.phase === 'graded');
    assert.equal(settled.result.progressRevision, revision);
  }
  return { ...context, activity, teaching, transport, result, bodies, edit, complete, assess };
}

test('activity advances the floor before a pending older dashboard GET resolves', async t => {
  const { owner, env, complete } = combined(t);
  const pending = deferred<Response>();
  const started = deferred<void>();
  env.answer = () => { started.resolve(); return pending.promise; };
  const read = owner.open();
  await started.promise;
  await complete(4);
  pending.resolve(Response.json(data(3)));
  await read;
  const stale = owner.snapshot();
  assert.ok(stale.status === 'unavailable' && stale.reason === 'stale');
});

for (const incomplete of [false, true]) {
  test('terminal activity invalidates visible records synchronously, incomplete=' + incomplete, async t => {
    const { owner, teaching, complete, env, calls } = combined(t);
    await owner.open();
    let observed = false;
    teaching.subscribe(() => {
      const state = teaching.snapshot();
      if (state.status === 'activity' && state.phase === 'terminal') observed = owner.snapshot().status === 'unavailable';
    });
    await complete(3, incomplete);
    assert.ok(observed);
    const stale = owner.snapshot();
    assert.ok(stale.status === 'unavailable' && stale.reason === 'stale' && stale.view && !stale.view.hasRecords);
    assert.equal(calls.filter(p => p.startsWith('progress')).length, 1);
    env.answer = async () => Response.json(data(2));
    await owner.select(history);
    const other = owner.snapshot();
    assert.ok(other.status === 'unavailable' && other.reason === 'stale');
  });
}
for (const activityFirst of [true, false]) {
  test('grade and activity share a learner floor, activity first=' + activityFirst, async t => {
    const { owner, env, complete, assess } = combined(t);
    const [first, second] = activityFirst ? [complete, assess] : [assess, complete];
    await first(4);
    env.answer = async () => Response.json(data(4));
    await owner.open();
    assert.equal(owner.snapshot().status, 'ready');
    await second(5);
    await owner.refresh();
    const stale = owner.snapshot();
    assert.ok(stale.status === 'unavailable' && stale.reason === 'stale');
  });
}
for (const revision of [0, 5]) {
  test('equal activity revision preserves verified view and ignores score ' + revision, async t => {
    const { owner, env, complete } = combined(t);
    env.answer = async () => Response.json(data(revision));
    await owner.open();
    const view = owner.snapshot();
    assert.equal(view.status, 'ready');
    await complete(revision);
    assert.equal(owner.snapshot(), view);
  });
}

test('dashboard visits preserve unresolved start, drafts, exact recovery and the higher floor', async t => {
  const { teaching, activity, owner, env, transport, result, bodies, calls } = combined(t);
  const start = transport.start;
  transport.start = async () => { throw new TypeError(); };
  await activity.start();
  const unknown = teaching.snapshot();
  assert.ok(unknown.status === 'activity' && unknown.phase === 'unknown');
  await owner.open();
  owner.leave();
  assert.equal(teaching.snapshot(), unknown);
  transport.start = start;
  await activity.recoverStart();
  const active = teaching.snapshot();
  assert.ok(active.status === 'activity' && active.phase === 'active');
  activity.edit(active.run, active.run.questions[0].questionId, 'Light');
  const draft = teaching.snapshot();
  assert.ok(draft.status === 'activity' && draft.phase === 'active');
  await owner.open();
  owner.leave();
  assert.equal(teaching.snapshot(), draft);
  assert.equal(draft.drafts.get(active.run.questions[0].questionId), 'Light');
  transport.finish = async () => { throw new TypeError(); };
  await activity.finish(draft);
  const lost = teaching.snapshot();
  assert.ok(lost.status === 'activity' && lost.phase === 'lost');
  assert.ok(Object.isFrozen(lost.submission.request));
  env.answer = async () => Response.json(data(9));
  await owner.open();
  const newer = owner.snapshot();
  assert.equal(newer.status, 'ready');
  assert.equal(teaching.snapshot(), lost);
  assert.equal(calls.filter(p => p.startsWith('activities/')).length, 3);
  transport.finish = async () => result(6);
  await activity.retry();
  const replay = teaching.snapshot();
  assert.ok(replay.status === 'activity' && replay.phase === 'terminal' && replay.result.progressRevision === 6);
  assert.deepEqual(bodies, [lost.submission.body, lost.submission.body]);
  assert.equal(owner.snapshot(), newer);
  env.answer = async () => Response.json(data(8));
  await owner.refresh();
  const stale = owner.snapshot();
  assert.ok(stale.status === 'unavailable' && stale.reason === 'stale');
});

for (const kind of ['malformed', 'unsafe', 'rejected', 'obsolete', 'expired']) {
  test('non-authoritative activity cannot advance freshness: ' + kind, async t => {
    const { owner, activity, teaching, edit, transport, result } = combined(t);
    await owner.open();
    const view = owner.snapshot();
    const draft = await edit();
    const pending = deferred<Response>();
    transport.finish = () => pending.promise;
    let now = 0;
    t.mock.method(performance, 'now', () => now);
    const finishing = activity.finish(draft);
    if (kind === 'obsolete') teaching.dispose();
    if (kind === 'expired') now = 12000;
    pending.resolve(kind === 'rejected' ? Response.json({ error: { code: 'INVALID_REQUEST' } }, { status: 400 })
      : result(kind === 'malformed' ? -1 : kind === 'unsafe' ? Number.MAX_SAFE_INTEGER + 1 : 100));
    await finishing;
    const state = teaching.snapshot();
    assert.ok(state.status !== 'activity' || state.phase !== 'terminal');
    assert.equal(owner.snapshot(), view);
    await owner.refresh();
    assert.equal(owner.snapshot().status, 'ready');
  });
}

test('a new authenticated context has an independent floor and disposed observers stay detached', async t => {
  const { owner, complete, create } = combined(t);
  await complete(8);
  owner.dispose();
  const next = create();
  await next.open();
  assert.equal(next.snapshot().status, 'ready');
  assert.equal(owner.snapshot().status, 'disposed');
  next.dispose();
});

for (const elapsed of [39999, 40000]) {
  test('dashboard navigation preserves the original activity recovery cutoff at ' + elapsed, async t => {
    const { activity, edit, teaching, owner, bodies, transport, result } = combined(t);
    let now = 100;
    t.mock.method(performance, 'now', () => now);
    transport.finish = async () => { throw new TypeError(); };
    await activity.finish(await edit());
    const lost = teaching.snapshot();
    assert.ok(lost.status === 'activity' && lost.phase === 'lost');
    now += 20000;
    await owner.open();
    owner.leave();
    assert.equal(teaching.snapshot(), lost);
    now = lost.submission.started + elapsed;
    transport.finish = async () => result(4);
    await activity.retry();
    const state = teaching.snapshot();
    assert.ok(state.status === 'activity');
    assert.equal(state.phase, elapsed === 40000 ? 'closed' : 'terminal');
    assert.deepEqual(bodies, Array(elapsed === 40000 ? 1 : 2).fill(lost.submission.body));
  });
}
