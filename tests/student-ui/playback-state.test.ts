import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { createEducationClient } from '../../src/student/api/educationClient';
import { createSessionOwner } from '../../src/student/classroom/sessionState';
import { createTeachingOwner } from '../../src/student/classroom/teachingState';
import { createProgressOwner } from '../../src/student/progress/progressState';
import { lamp } from '../../src/student/activities/gameRenderers';
import { createPlayback, explanation } from '../../src/student/voice/playbackState';
import { createWebAudio } from '../../src/student/voice/webAudio';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
const sessionId = 'session:00000000-0000-4000-8000-000000000001';
const turnId = 'turn:00000000-0000-4000-8000-000000000002';
const conceptId = 'demo:concept:light';
const questionId = 'demo:question:lamp';
const activityRunId = 'run:00000000-0000-4000-8000-000000000003';
const question = { questionId, objectiveId: lamp.objectiveId, prompt: 'Observe', answerKind: 'text' };
const chapter = { chapterId: lamp.chapterId, label: 'Lamp' };
const topic = { topicId: lamp.topicId, title: 'Light', objectiveIds: [lamp.objectiveId] };
const delivered = { schemaVersion: 1, sessionId, topicId: lamp.topicId, turnId, requestedLanguage: 'en',
  responseLanguage: 'en', languageFallback: false, intent: 'explain', state: 'uncertain', explanation: 'Light travels.',
  explanationReview: 'unreviewed_ai', verifiedRefs: [] };
const wav = () => new Response(Buffer.from('524946462600000057415645666d742010000000010001002256000044ac00000200100064617461020000000000','hex'),
  { headers: { 'Content-Type': 'audio/wav', 'Content-Language': 'en-US', 'Cache-Control': 'no-store' } });

async function setup(t: TestContext) {
  const events: string[] = [];
  const bodies: Record<string, string[]> = {};
  const lose = new Set<string>();
  const calls = {
    turn: String(turnId),
    speech: async () => wav(),
    activate: async () => {},
    decode: async () => ({ length: 1, sampleRate: 22050, numberOfChannels: 1, duration: 1 / 22050 } as AudioBuffer),
    cleanup: () => {},
  };
  let phase = () => 'initial';
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const path = url.split('/').pop()!;
    events.push('fetch:' + path);
    (bodies[path] ??= []).push(String(init.body));
    if (lose.delete(path)) throw new TypeError();
    switch (path) {
      case 'sessions': return Response.json({ sessionId, topicId: lamp.topicId, requestedLanguage: 'en', state: 'active',
        startedAt: '2026-01-01T00:00:00.000Z' }, { status: 201 });
      case 'teaching': case 'messages': return Response.json({ ...delivered, turnId: calls.turn });
      case 'speech':
        init.signal!.addEventListener('abort', () => events.push('abort:' + phase()), { once: true });
        return calls.speech();
      case 'questions': return Response.json({ ...question, questionIssueId: 'issue:00000000-0000-4000-8000-000000000004' });
      case 'answers': return Response.json({ questionId, correct: true, feedback: 'Recorded', progressRevision: 5 });
      case 'start': return Response.json({ sessionId, activityRunId, activityId: lamp.activityId, gameId: lamp.gameId,
        state: 'active', questions: [question] });
      case 'complete': {
        const complete = JSON.parse(String(init.body)).completion === 'complete';
        return Response.json({ activityRunId, state: complete ? 'completed' : 'incomplete',
          feedback: 'Recorded', progressRevision: 5, remainingQuestionIds: complete ? [] : [questionId] });
      }
      case 'catalog': return Response.json({ subjects: [{ subjectId: lamp.subjectId, label: 'Science', chapters: [chapter] }] });
      case lamp.chapterId: return Response.json({ chapterId: lamp.chapterId, subjectId: lamp.subjectId, title: 'Lamp', topics: [topic] });
      case lamp.topicId: return Response.json(room.status === 'established' ? room.context.detail : {});
      case 'progress?subjectId=demo%3Asubject%3Ascience': return Response.json({ revision: 0, objectives: [], unlockedActivityIds: [] });
      default: throw new Error(path);
    }
  });
  const client = createEducationClient('synthetic', new AbortController().signal);
  const sessions = createSessionOwner(client);
  await sessions.start({ page: { level: 'topic', chapter, topic,
    subject: { subjectId: lamp.subjectId, label: 'Science', chapters: [chapter] } },
    detail: { ...topic, chapterId: chapter.chapterId, concepts: [{ conceptId, topicId: topic.topicId, label: 'Light' }],
      objectives: [{ topicId: topic.topicId, objectiveId: lamp.objectiveId, description: 'Observe' }], references: [], lessonIds: [] } });
  const room = sessions.snapshot();
  assert.ok(room.status === 'established');
  const teaching = createTeachingOwner(room, client);
  phase = () => {
    const state = teaching.snapshot();
    return 'phase' in state ? state.phase : state.status === 'message' ? state.outcome : state.status;
  };
  const nodes: { onended: (() => void) | null }[] = [];
  const audio = createWebAudio(() => {
    events.push('activate');
    const ctx = {
      state: 'suspended', sampleRate: 22050,
      async resume() { await calls.activate(); ctx.state = 'running'; },
      async close() { events.push('close'); ctx.state = 'closed'; },
      decodeAudioData() { events.push('decode'); return calls.decode(); },
      createBufferSource() {
        const node = { onended: null as (() => void) | null, connect() {}, start() { events.push('play'); },
          stop() { events.push('stop:' + phase()); calls.cleanup(); }, disconnect() { events.push('disconnect'); } };
        nodes.push(node);
        return node;
      },
    };
    return ctx as unknown as AudioContext;
  });
  const playback = createPlayback(client, sessions, teaching, audio, true);
  const progress = createProgressOwner(client);
  progress.observeProgress(teaching);
  playback.setVisible(true);
  const transitions: string[] = [];
  playback.subscribe(() => transitions.push(playback.snapshot().phase));
  teaching.subscribe(() => events.push('published:' + phase()));
  t.after(() => { playback.dispose(); progress.dispose(); teaching.dispose(); sessions.dispose(); });
  await teaching.start(conceptId);
  assert.equal(playback.snapshot().phase, 'ready');
  return { client, sessions, room, teaching, playback, audio, events, bodies, lose, nodes, progress, calls, transitions };
}

test('only deliberate Listen retrieves audio, completion and stale callbacks never mutate learning', async t => {
  const { playback, events, teaching, nodes, bodies, transitions, progress } = await setup(t);
  await progress.open();
  const view = progress.snapshot();
  assert.equal(view.status, 'ready');
  const delivered = teaching.snapshot();
  assert.ok(!events.includes('activate'));
  await Promise.all([playback.listen(turnId), playback.listen(turnId)]);
  assert.deepEqual(transitions, ['unavailable','ready','requesting','decoding','playing']);
  assert.deepEqual(bodies.speech, [JSON.stringify({ turnId })]);
  const old = nodes[0].onended!;
  old();
  await tick();
  assert.equal(playback.snapshot().phase, 'ready');
  await playback.listen(turnId);
  old();
  assert.equal(playback.snapshot().phase, 'playing');
  playback.stop();
  playback.stop();
  assert.equal(events.filter(e => e === 'play').length, 2);
  assert.equal(bodies.speech.length, 2);
  assert.equal(progress.snapshot(), view);
  assert.equal(teaching.snapshot(), delivered);
});

for (const stage of ['activate','speech','decode','play']) test('Stop discards late work at ' + stage, async t => {
  const { playback, events, calls } = await setup(t);
  const gate = deferred<void>();
  if (stage === 'activate') calls.activate = () => gate.promise;
  if (stage === 'speech') calls.speech = async () => { await gate.promise; return wav(); };
  if (stage === 'decode') {
    const decode = calls.decode;
    calls.decode = async () => { await gate.promise; return decode(); };
  }
  const pending = playback.listen(turnId);
  await tick();
  assert.equal(playback.snapshot().phase, stage === 'play' ? 'playing' : stage === 'decode' ? 'decoding' : 'requesting');
  playback.stop();
  playback.stop();
  gate.resolve();
  await pending;
  await tick();
  assert.equal(playback.snapshot().phase, 'ready');
  assert.equal(events.includes('play'), stage === 'play');
  assert.equal(events.includes('fetch:speech'), stage !== 'activate');
  if (stage === 'speech') assert.ok(events.includes('abort:delivered'));
});

test('replacement owner cannot bypass a cancelled native decode', async t => {
  const { playback, audio, client, sessions, teaching, calls, events } = await setup(t);
  const gate = deferred<AudioBuffer>();
  const decode = calls.decode;
  calls.decode = () => gate.promise;
  const pending = playback.listen(turnId);
  await tick();
  assert.equal(playback.snapshot().phase, 'decoding');
  playback.dispose();
  await pending;
  const replacement = createPlayback(client, sessions, teaching, audio, true);
  replacement.setVisible(true);
  await replacement.listen(turnId);
  assert.equal(events.filter(e => e === 'activate').length, 1);
  gate.resolve(await decode());
  await tick();
  assert.ok(!events.includes('play'));
  calls.decode = decode;
  await replacement.listen(turnId);
  assert.equal(replacement.snapshot().phase, 'playing');
  replacement.dispose();
});

test('synthetic uncertainty is explicit and unsupported states, languages and identities are excluded', async t => {
  const { teaching, room } = await setup(t);
  const state = teaching.snapshot();
  assert.ok(state.status === 'delivered');
  assert.equal(explanation(room, state, false), undefined);
  assert.equal(explanation(room, state, true), state.response);
  for (const change of [{ responseLanguage: 'mr' }, { responseLanguage: 'mixed' }, { intent: 'check' }, { intent: 'redirect' },
    { intent: 'hint' }, { state: 'content_unavailable' }, { explanationReview: 'system_fallback' }, { explanationReview: 'reviewed' },
    { explanation: ' ' }, { explanation: 'a'.repeat(2001) }, { turnId: 'turn:x' }, { sessionId: 'session:other' }, { topicId: 'demo:topic:x' }]) {
    const response = { ...state.response, ...change } as typeof state.response;
    assert.equal(explanation(room, { ...state, response }, true), undefined);
  }
  for (const explanationReview of ['reviewed','unreviewed_ai'] as const) {
    const response = { ...state.response, state: 'ready' as const, explanationReview, requestedLanguage: 'mr' as const, languageFallback: true };
    assert.equal(explanation(room, { ...state, response }, false), response);
  }
  await teaching.start(conceptId, 1);
  assert.equal(explanation(room, teaching.snapshot(), true), undefined);
});

for (const stage of ['teaching','messages','questions','start']) for (const pending of [true,false]) {
  test('synchronous invalidation before ' + stage + ' fetch, pending=' + pending, async t => {
    const { events, calls, playback, teaching } = await setup(t);
    const gate = deferred<Response>();
    if (pending) calls.speech = () => gate.promise;
    const playing = playback.listen(turnId);
    await tick();
    calls.cleanup = () => { throw new Error('stop failure'); };
    events.length = 0;
    if (stage === 'teaching') await teaching.start(conceptId);
    if (stage === 'messages') await teaching.conversation!.send('Explain the light');
    if (stage === 'questions') await teaching.practice!.issue();
    if (stage === 'start') await teaching.activity!.start();
    const phase = stage === 'questions' ? 'issuing' : stage === 'start' ? 'starting' : 'pending';
    const before = events.indexOf((pending ? 'abort:' : 'stop:') + phase);
    const dispatch = events.indexOf('fetch:' + stage);
    assert.ok(before >= 0 && before < dispatch && events.indexOf('published:' + phase) > before, events.join(','));
    if (!pending) assert.ok(events.indexOf('disconnect') < dispatch);
    gate.resolve(wav());
    await playing;
    assert.ok(!events.includes('play'));
    if (stage !== 'teaching') assert.equal(playback.snapshot().phase, 'unavailable');
  });
}

for (const kind of ['messages','answers','complete','incomplete']) {
  for (const expired of [false,true]) test('protected recovery preserves identity and cutoff: ' + kind + ' expired=' + expired, async t => {
    const { playback, teaching, bodies, lose, progress, events } = await setup(t);
    await progress.open();
    assert.equal(progress.snapshot().status, 'ready');
    await playback.listen(turnId);
    const path = kind === 'incomplete' ? 'complete' : kind;
    const cutoff = path === 'messages' ? 55000 : path === 'answers' ? 45000 : 40000;
    let now = 100;
    t.mock.method(performance, 'now', () => now);
    t.mock.method(Date, 'now', () => 0);
    lose.add(path);
    if (kind === 'messages') await teaching.conversation!.send('Explain the light');
    else if (kind === 'answers') {
      await teaching.practice!.issue();
      const issued = teaching.snapshot();
      assert.ok(issued.status === 'assessment' && issued.phase === 'ready');
      await teaching.practice!.submit(issued.question, { kind: 'text', text: 'Light' });
    } else {
      lose.add('start');
      const activity = teaching.activity!;
      await activity.start();
      const unknown = teaching.snapshot();
      assert.ok(unknown.status === 'activity' && unknown.phase === 'unknown');
      await activity.recoverStart();
      assert.deepEqual(bodies.start, [bodies.start[0], bodies.start[0]]);
      const active = teaching.snapshot();
      assert.ok(active.status === 'activity' && active.phase === 'active');
      if (kind === 'incomplete') await activity.confirmIncomplete(active);
      else {
        activity.edit(active.run, questionId, 'Light');
        const draft = teaching.snapshot();
        assert.ok(draft.status === 'activity' && draft.phase === 'active');
        await activity.finish(draft);
      }
    }
    const lost = teaching.snapshot();
    assert.ok(lost.status === 'message' ? lost.outcome === 'lost' : 'phase' in lost && lost.phase === 'lost');
    const original = lost.status === 'message' ? lost.exchange : 'submission' in lost ? lost.submission : undefined;
    assert.ok(original && Object.isFrozen(original.request));
    playback.setVisible(false);
    playback.setVisible(true);
    await playback.listen(turnId);
    assert.equal(teaching.snapshot(), lost);
    now = original.started + cutoff - (expired ? 0 : 1);
    if (path === 'messages') await teaching.conversation!.retry();
    else if (path === 'answers') await teaching.practice!.retry();
    else await teaching.activity!.retry();
    assert.deepEqual(bodies[path], Array(expired ? 1 : 2).fill(JSON.stringify(original.request)));
    assert.equal(playback.snapshot().phase, 'unavailable');
    assert.equal(bodies.speech.length, 1);
    assert.ok(events.indexOf('disconnect') < events.indexOf('fetch:' + path));
    if (!expired && path !== 'messages') {
      const view = progress.snapshot();
      assert.ok(view.status === 'unavailable' && view.reason === 'stale');
      const terminal = teaching.snapshot();
      if (terminal.status === 'activity' && terminal.phase === 'terminal') {
        assert.equal(terminal.result.state, kind === 'complete' ? 'completed' : 'incomplete');
      } else assert.ok(terminal.status === 'assessment' && terminal.phase === 'graded');
    }
  });
}

for (const reason of ['access','inactive','content','busy','decode','activation']) {
  test('safe failure, no automatic retry and current turn authority: ' + reason, async t => {
    const { calls, playback, events, teaching } = await setup(t);
    const original = teaching.snapshot();
    const before = { ...calls };
    const fail = async (): Promise<never> => { throw new Error('private details'); };
    if (reason === 'decode') calls.decode = fail;
    else if (reason === 'activation') calls.activate = fail;
    else calls.speech = async () => Response.json({ error: { message: 'private details',
      code: reason === 'access' ? 'ACCESS_DENIED' : reason === 'inactive' ? 'SESSION_NOT_ACTIVE'
        : reason === 'busy' ? 'BUSY' : 'CONTENT_UNAVAILABLE' } },
      { status: reason === 'access' ? 401 : reason === 'content' ? 503 : 409 });
    await playback.listen(turnId);
    await tick();
    assert.equal(playback.snapshot().phase, 'failed');
    assert.doesNotMatch(playback.snapshot().message!, /private/);
    assert.equal(teaching.snapshot(), original);
    assert.equal(events.filter(e => e === 'activate').length, 1);
    Object.assign(calls, before);
    playback.setVisible(false);
    playback.setVisible(true);
    await playback.listen(turnId);
    assert.equal(events.includes('play'), ['busy','decode','activation'].includes(reason));
  });
}

for (const reason of ['learner','session','access','hidden']) test('loss of playback authority: ' + reason, async t => {
  const { playback, sessions, events } = await setup(t);
  await playback.listen(turnId);
  if (reason === 'learner') playback.dispose();
  if (reason === 'session') sessions.dispose();
  if (reason === 'access') playback.accessLost();
  if (reason === 'hidden') playback.setVisible(false);
  assert.ok(events.includes('disconnect'));
  playback.setVisible(true);
  assert.equal(events.filter(e => e === 'play').length, 1);
  if (reason !== 'hidden') {
    await playback.listen(turnId);
    assert.equal(events.filter(e => e === 'play').length, 1);
  }
});

for (const stage of ['activate', 'decode']) test('watchdog invalidates late ' + stage + ' and never starts obsolete work', async t => {
  const { playback, calls, events, audio } = await setup(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const gate = deferred<void>();
  const decode = calls.decode;
  if (stage === 'activate') calls.activate = () => gate.promise;
  else calls.decode = async () => { await gate.promise; return decode(); };
  const pending = playback.listen(turnId);
  await tick();
  t.mock.timers.tick(5000);
  await pending;
  assert.equal(playback.snapshot().phase, 'failed');
  if (stage === 'decode') assert.ok(!audio.available());
  gate.resolve();
  await tick();
  assert.ok(!events.includes('play'));
  assert.equal(events.includes('fetch:speech'), stage === 'decode');
  assert.ok(audio.available());
});

test('protected work retires the old turn even when hidden, only a fresh delivery can enable Listen', async t => {
  const { playback, teaching, calls, events } = await setup(t);
  playback.setVisible(false);
  await teaching.practice!.issue();
  const issued = teaching.snapshot();
  assert.ok(issued.status === 'assessment' && issued.phase === 'ready');
  playback.setVisible(true);
  await teaching.practice!.submit(issued.question, { kind: 'text', text: 'Light' });
  await teaching.start(conceptId);
  await playback.listen(turnId);
  assert.equal(playback.snapshot().phase, 'unavailable');
  assert.ok(!events.includes('fetch:speech'));
  calls.turn = 'turn:00000000-0000-4000-8000-000000000005';
  await teaching.start(conceptId);
  assert.equal(playback.snapshot().phase, 'ready');
  await playback.listen(turnId);
  assert.ok(!events.includes('fetch:speech'));
  await playback.listen(calls.turn);
  assert.equal(playback.snapshot().phase, 'playing');
});

test('document hiding invalidates an outstanding decode even after Classroom becomes visible again', async t => {
  const { playback, events, calls } = await setup(t);
  const gate = deferred<AudioBuffer>();
  const decode = calls.decode;
  calls.decode = () => gate.promise;
  const pending = playback.listen(turnId);
  await tick();
  playback.setVisible(false);
  playback.setVisible(true);
  gate.resolve(await decode());
  await pending;
  await tick();
  assert.ok(!events.includes('play'));
  assert.equal(events.filter(e => e === 'fetch:speech').length, 1);
});

test('actual session replacement disposes prior speech before a replacement can own the context', async t => {
  const { playback, sessions, teaching, room, audio, client, events } = await setup(t);
  await playback.listen(turnId);
  sessions.dispose();
  assert.equal(playback.snapshot().phase, 'disposed');
  assert.ok(events.includes('disconnect'));
  const next = createSessionOwner(client);
  await next.start(room.context);
  const replacement = next.snapshot();
  assert.ok(replacement.status === 'established' && replacement !== room);
  const active = createTeachingOwner(replacement, client);
  const speech = createPlayback(client, next, active, audio, true);
  speech.setVisible(true);
  assert.equal(speech.snapshot().phase, 'unavailable');
  await playback.listen(turnId);
  assert.equal(events.filter(e => e === 'play').length, 1);
  assert.notEqual(active, teaching);
  speech.dispose();
  active.dispose();
  next.dispose();
});
