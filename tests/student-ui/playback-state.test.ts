import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRequire } from 'node:module';
import { createCatalogPlaybackGuard, navigateStudent } from '../../src/student/StudentApp';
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
    catalogStatus: 200,
    speech: async () => wav(),
    create: () => {},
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
      case 'catalog?language=en':
      case 'catalog':
        if (calls.catalogStatus !== 200) return new Response(null, { status: calls.catalogStatus });
        return Response.json({ subjects: [{ subjectId: lamp.subjectId, label: 'Science', chapters: [chapter] }] });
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
    calls.create();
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

for (const elapsed of [4999, 5000, 5001, 'stop'] as const) test('PB-F01 speech dispatch handoff ' + elapsed, async t => {
  const { audio, playback, client } = await setup(t);
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  t.mock.method(Date, 'now', () => 0);
  const speech = t.mock.method(client, 'speech');
  const open = audio.open;
  let settled = false;
  t.mock.method(audio, 'open', (...args: Parameters<typeof open>) => {
    const handle = open(...args);
    const activate = handle.activate;
    handle.activate = async () => {
      await activate();
      settled = true;
      if (elapsed === 'stop') playback.stop();
      else now = elapsed;
    };
    return handle;
  });
  await playback.listen(turnId);
  assert.ok(settled);
  assert.equal(speech.mock.callCount(), elapsed === 4999 ? 1 : 0);
});

test('PB-F04 cleanup cannot overwrite reentrant requesting', async t => {
  const { audio, playback, calls } = await setup(t);
  // Throw before the factory returns a context. Release then frees the adapter synchronously.
  calls.create = () => { calls.create = () => {}; throw new Error('creation'); };
  let attempted = false;
  let retry: Promise<void> | undefined;
  let releases = 0;
  audio.subscribe(() => { releases++; });
  playback.subscribe(() => {
    if (!attempted && audio.available()) {
      attempted = true;
      playback.stop();
      retry = playback.listen(turnId);
    }
  });
  await playback.listen(turnId);
  assert.ok(attempted);
  assert.equal(releases, 1);
  assert.equal(playback.snapshot().phase, audio.available() ? 'failed' : 'requesting');
  await retry;
  if (audio.available()) await playback.listen(turnId);
  assert.equal(playback.snapshot().phase, 'playing');
  playback.stop();
  playback.stop();
  await tick();
  assert.ok(audio.available());
});

test('late activation cannot publish over a fresh deliberate Listen', async t => {
  const { playback, calls, events } = await setup(t);
  const gate = deferred<void>();
  calls.activate = () => gate.promise;
  const old = playback.listen(turnId);
  playback.stop();
  await old;
  calls.activate = async () => {};
  await playback.listen(turnId);
  gate.resolve();
  await tick();
  assert.equal(playback.snapshot().phase, 'playing');
  assert.equal(events.filter(item => item === 'fetch:speech').length, 1);
});

for (const status of [401, 403]) test('catalog denial survives navigation, retry and fresh teaching ' + status, async t => {
  const { playback, sessions, teaching, calls, audio, events, client } = await setup(t);
  const guard = createCatalogPlaybackGuard();
  const detach = guard.attach(playback);
  const original = teaching.snapshot();
  assert.ok(navigateStudent('Subjects', true, false, undefined, playback));
  const require = createRequire(import.meta.url);
  const api: typeof import('../../src/student/api/educationClient') = require('../../src/student/api/educationClient.ts');
  const catalog: typeof import('../../src/student/catalog/CatalogExplorer') = require('../../src/student/catalog/CatalogExplorer.tsx');
  const reader = api.createEducationClient('synthetic', new AbortController().signal);
  const effects: React.EffectCallback[] = [];
  t.mock.method(React, 'useEffect', (effect: React.EffectCallback) => { effects.push(effect); });
  renderToStaticMarkup(React.createElement(catalog.CatalogExplorer, {
    page: { level: 'catalog' }, navigate() {}, home() {}, connection: 'connected', client: reader,
    onAccessLost: guard.onAccessLost,
  }));
  const read = t.mock.method(reader, 'catalog');
  for (const code of [status, 200]) {
    calls.catalogStatus = code;
    const cleanup = effects.map(effect => effect());
    await tick();
    for (const dispose of cleanup) dispose?.();
  }
  assert.equal(read.mock.callCount(), 2);
  assert.ok((await read.mock.calls[1].result)?.subjects.length);
  assert.equal(teaching.snapshot(), original);
  playback.setVisible(true);
  assert.equal(playback.snapshot().disabled, true);
  await playback.listen(turnId);
  calls.turn = 'turn:00000000-0000-4000-8000-000000000005';
  await teaching.start(conceptId);
  await playback.listen(calls.turn);
  detach();
  playback.dispose();
  const same = createPlayback(client, sessions, teaching, audio, true);
  guard.attach(same);
  same.setVisible(true);
  await same.listen(calls.turn);
  assert.ok(!events.includes('fetch:speech'));
  guard.dispose();
  same.dispose();
  const next = await setup(t);
  const fresh = createCatalogPlaybackGuard();
  fresh.attach(next.playback);
  guard.onAccessLost();
  await next.playback.listen(turnId);
  assert.equal(next.playback.snapshot().phase, 'playing');
  fresh.dispose();
});

for (const stage of ['speech', 'decode', 'playing']) test('catalog guard releases ' + stage, async t => {
  const { playback, calls, events, audio } = await setup(t);
  const guard = createCatalogPlaybackGuard();
  guard.attach(playback);
  const gate = deferred<void>();
  const decode = calls.decode;
  if (stage === 'speech') calls.speech = async () => { await gate.promise; return wav(); };
  if (stage === 'decode') calls.decode = async () => { await gate.promise; return decode(); };
  const pending = playback.listen(turnId);
  await tick();
  guard.onAccessLost();
  if (stage === 'speech') assert.ok(events.includes('abort:delivered'));
  if (stage === 'decode') assert.ok(!audio.available());
  if (stage === 'playing') assert.ok(events.includes('disconnect'));
  gate.resolve();
  await pending;
  await tick();
  assert.equal(playback.snapshot().disabled, true);
  assert.equal(events.includes('play'), stage === 'playing');
  assert.ok(audio.available());
});

test('repeated synchronous creation failures admit no queued Listen and preserve Stop on fresh work', async t => {
  const { playback, audio, calls, events } = await setup(t);
  let attempts = 0;
  calls.create = () => { if (++attempts <= 3) throw new Error('creation'); };
  const active: string[] = [];
  let reentries = 0;
  playback.subscribe(() => {
    const state = playback.snapshot();
    if (state.phase === 'failed') {
      reentries++;
      void playback.listen(turnId);
      playback.stop();
    } else if (['requesting', 'decoding', 'playing'].includes(state.phase)) {
      active.push(state.turn === turnId && !state.disabled ? state.phase : 'Stop unavailable');
    }
  });
  for (let count = 1; count <= 3; count++) {
    await playback.listen(turnId);
    await tick();
    assert.equal(attempts, count);
    assert.equal(reentries, count);
    assert.equal(playback.snapshot().phase, 'failed');
    assert.ok(audio.available());
  }
  await playback.listen(turnId);
  assert.deepEqual(active.slice(-3), ['requesting', 'decoding', 'playing']);
  playback.stop();
  await tick();
  for (const name of ['activate', 'decode', 'play', 'disconnect', 'close']) {
    assert.equal(events.filter(event => event === name).length, 1);
  }
  assert.ok(audio.available());
});

test('PB-F04-R1 A disposal during failed publication is final', async t => {
  const { playback, calls, client, audio } = await setup(t);
  const speech = t.mock.method(client, 'speech');
  calls.create = () => { throw new Error('creation'); };
  let releases = 0;
  audio.subscribe(() => { releases++; });
  const phases: string[] = [];
  playback.subscribe(() => {
    const { phase } = playback.snapshot();
    phases.push(phase);
    if (phase === 'failed') playback.dispose();
  });
  await playback.listen(turnId);
  assert.ok(phases.includes('failed'));
  const final = playback.snapshot();
  assert.deepEqual(final, { phase: 'disposed' });
  playback.dispose();
  playback.setVisible(false);
  playback.setVisible(true);
  await playback.listen(turnId);
  assert.equal(playback.snapshot(), final);
  assert.equal(releases, 1);
  assert.equal(speech.mock.callCount(), 0);
});

test('PB-F04-R1 B access denial during failed publication disables Listen', async t => {
  const { playback, calls, client, teaching } = await setup(t);
  const guard = createCatalogPlaybackGuard();
  guard.attach(playback);
  const speech = t.mock.method(client, 'speech');
  calls.create = () => { throw new Error('creation'); };
  const failures: boolean[] = [];
  playback.subscribe(() => {
    const snapshot = playback.snapshot();
    if (snapshot.phase !== 'failed') return;
    failures.push(!!snapshot.disabled);
    guard.onAccessLost();
    playback.accessLost();
    playback.stop();
  });
  await playback.listen(turnId);
  assert.equal(failures[0], false);
  assert.equal(playback.snapshot().disabled, true);
  assert.match(playback.snapshot().message ?? '', /Student access has ended/);
  assert.deepEqual(failures, [false, true]);
  calls.create = () => {};
  await playback.listen(turnId);
  playback.setVisible(false);
  playback.setVisible(true);
  calls.turn = 'turn:00000000-0000-4000-8000-000000000005';
  await teaching.start(conceptId);
  await playback.listen(calls.turn);
  assert.equal(playback.snapshot().disabled, true);
  assert.equal(speech.mock.callCount(), 0);
  guard.dispose();
});

for (const change of ['hidden', 'assessment', 'session', 'denied then disposed'] as const) {
  test('PB-F04-R1 final failure reconciles ' + change, async t => {
    const { playback, calls, sessions, teaching, events, audio } = await setup(t);
    const guard = createCatalogPlaybackGuard();
    guard.attach(playback);
    calls.create = () => { throw new Error('creation'); };
    const notices: string[] = [];
    let issuance: Promise<unknown> | undefined;
    playback.subscribe(() => {
      const snapshot = playback.snapshot();
      notices.push(snapshot.phase);
      if (snapshot.phase === 'requesting' || snapshot.phase === 'decoding' || snapshot.phase === 'playing') return;
      if (snapshot.phase === 'failed') {
        if (change === 'hidden') playback.setVisible(false);
        if (change === 'session') sessions.dispose();
        if (change === 'assessment') issuance = teaching.practice!.issue();
        if (change === 'denied then disposed') {
          if (snapshot.disabled) playback.dispose();
          else guard.onAccessLost();
        }
      }
      playback.stop();
      void playback.listen(turnId);
      throw new Error('subscriber failure');
    });
    await playback.listen(turnId);
    const terminal = change === 'session' || change === 'denied then disposed';
    assert.deepEqual(playback.snapshot(), { phase: terminal ? 'disposed' : 'unavailable' });
    assert.deepEqual(notices, ['requesting', 'failed', ...(change === 'denied then disposed' ? ['failed'] : []),
      terminal ? 'disposed' : 'unavailable']);
    if (change === 'assessment') {
      assert.ok(events.includes('fetch:questions'));
      await issuance;
      assert.equal(teaching.snapshot().status, 'assessment');
      assert.deepEqual(playback.snapshot(), { phase: 'unavailable' });
    }
    await tick();
    assert.ok(audio.available());
    assert.ok(!events.includes('fetch:speech'));
    if (change === 'hidden') {
      calls.create = () => {};
      playback.setVisible(true);
      assert.equal(playback.snapshot().phase, 'ready');
      await playback.listen(turnId);
      assert.equal(playback.snapshot().phase, 'playing');
    }
    guard.dispose();
  });
}

test('PB-F04-R1 disposal during Stop detaches before late close and completion', async t => {
  const { playback, teaching, nodes, events, audio, sessions } = await setup(t);
  await playback.listen(turnId);
  const obsolete = nodes[0].onended!;
  const phases: string[] = [];
  playback.subscribe(() => {
    const phase = playback.snapshot().phase;
    phases.push(phase);
    if (phase === 'ready') playback.dispose();
  });
  playback.stop();
  const final = playback.snapshot();
  assert.deepEqual(final, { phase: 'disposed' });
  obsolete();
  await tick();
  assert.ok(audio.available());
  await teaching.start(conceptId);
  sessions.dispose();
  playback.dispose();
  assert.equal(playback.snapshot(), final);
  assert.deepEqual(phases, ['ready', 'disposed']);
  for (const event of ['stop:delivered', 'disconnect', 'close']) {
    assert.equal(events.filter(item => item === event).length, 1);
  }
});

test('PB-F04-R1 visibility oscillation terminates with the latest snapshot', async t => {
  const { playback, calls, events } = await setup(t);
  calls.create = () => { throw new Error('creation'); };
  const observed: string[] = [];
  let visible = true;
  let before = playback.snapshot();
  let after = playback.snapshot();
  playback.subscribe(() => { before = playback.snapshot(); });
  const detachDriver = playback.subscribe(() => {
    const phase = playback.snapshot().phase;
    if (phase === 'requesting') return;
    observed.push(phase);
    if (observed.length > 6) return;
    visible = !visible;
    playback.setVisible(visible);
    playback.setVisible(visible);
    playback.stop();
    void playback.listen(turnId);
  });
  playback.subscribe(() => { after = playback.snapshot(); });
  await playback.listen(turnId);
  assert.deepEqual(observed, ['failed', 'unavailable', 'ready']);
  assert.equal(visible, false);
  assert.deepEqual(playback.snapshot(), { phase: 'unavailable' });
  assert.deepEqual(before, playback.snapshot());
  assert.deepEqual(after, playback.snapshot());
  await tick();
  assert.ok(!events.includes('fetch:speech'));
  // The cycle guard must expire with the reset, even for the same driver.
  playback.setVisible(true);
  assert.ok(observed.length > 3 && observed.length <= 5);
  detachDriver();
  calls.create = () => {};
  playback.setVisible(true);
  await playback.listen(turnId);
  assert.equal(playback.snapshot().phase, 'playing');
  assert.equal(events.filter(item => item === 'fetch:speech').length, 1);
});

test('PB-F04-R1 access loss during source release survives close and throwing cleanup', async t => {
  const { playback, calls, audio, events } = await setup(t);
  const guard = createCatalogPlaybackGuard();
  guard.attach(playback);
  await playback.listen(turnId);
  const states: string[] = [];
  playback.subscribe(() => states.push(playback.snapshot().phase));
  calls.cleanup = () => {
    guard.onAccessLost();
    playback.stop();
    throw new Error('stop failure');
  };
  playback.stop();
  assert.equal(playback.snapshot().disabled, true);
  assert.match(playback.snapshot().message ?? '', /Student access has ended/);
  await tick();
  assert.ok(audio.available());
  assert.ok(states.length > 0 && states.every(phase => phase === 'failed'));
  assert.equal(playback.snapshot().disabled, true);
  await playback.listen(turnId);
  assert.equal(events.filter(value => value === 'fetch:speech').length, 1);
  assert.equal(events.filter(value => value === 'disconnect').length, 1);
  guard.dispose();
});

for (const scenario of ['finite visibility', 'access feedback'] as const) {
  for (const order of ['before', 'after', 'both'] as const) {
    test('PB-F05 ' + scenario + ' passive ' + order, async t => {
      const { playback, calls, client, teaching } = await setup(t);
      const guard = createCatalogPlaybackGuard();
      guard.attach(playback);
      const speech = t.mock.method(client, 'speech');
      const denied = scenario === 'access feedback';
      const readers: Array<() => ReturnType<typeof playback.snapshot>> = [];
      function observe() {
        let last = playback.snapshot();
        playback.subscribe(() => { last = playback.snapshot(); });
        readers.push(() => last);
      }
      if (order !== 'after') observe();
      let changes = 0;
      playback.subscribe(() => {
        const { phase } = playback.snapshot();
        if (changes === 0 && phase === (denied ? 'failed' : 'unavailable')) {
          changes++;
          playback.setVisible(!denied);
        } else if (changes === 1 && phase === (denied ? 'unavailable' : 'ready')) {
          changes++;
          playback.setVisible(denied);
        }
      });
      if (order !== 'before') observe();
      if (denied) guard.onAccessLost();
      else playback.setVisible(false);
      assert.equal(changes, 2);
      const final = playback.snapshot();
      assert.deepEqual(final, denied ? { phase: 'failed', disabled: true, turn: turnId,
        message: 'Student access has ended. Reopen the student application.' } : { phase: 'unavailable' });
      for (const read of readers) assert.deepEqual(read(), final);
      if (denied) {
        await playback.listen(turnId);
        navigateStudent('Subjects', true, false, undefined, playback);
        playback.setVisible(true);
        calls.turn = 'turn:00000000-0000-4000-8000-000000000005';
        await teaching.start(conceptId);
        await playback.listen(calls.turn);
        assert.equal(playback.snapshot().disabled, true);
        assert.equal(playback.snapshot().turn, calls.turn);
        for (const read of readers) assert.deepEqual(read(), playback.snapshot());
      }
      assert.equal(speech.mock.callCount(), 0);
      guard.dispose();
    });
  }
}

test('PB-F05 removal, exceptions and terminal delivery during denial', async t => {
  const { playback, events, nodes, audio } = await setup(t);
  await playback.listen(turnId);
  const obsolete = nodes[0].onended!;
  const guard = createCatalogPlaybackGuard();
  guard.attach(playback);
  let before = playback.snapshot();
  let after = playback.snapshot();
  let removedCalls = 0;
  let terminalCalls = 0;
  playback.subscribe(() => {
    before = playback.snapshot();
    if (before.phase === 'disposed') terminalCalls++;
  });
  playback.subscribe(() => {
    remove();
    if (playback.snapshot().phase === 'failed') playback.dispose();
    throw new Error('subscriber');
  });
  const remove = playback.subscribe(() => { removedCalls++; });
  playback.subscribe(() => { after = playback.snapshot(); });
  guard.onAccessLost();
  const final = playback.snapshot();
  assert.deepEqual(final, { phase: 'disposed' });
  assert.equal(before, final);
  assert.equal(after, final);
  assert.equal(removedCalls, 0);
  playback.dispose();
  playback.stop();
  obsolete();
  await tick();
  assert.ok(audio.available());
  assert.equal(terminalCalls, 1);
  assert.equal(playback.snapshot(), final);
  for (const event of ['stop:delivered', 'disconnect', 'close']) {
    assert.equal(events.filter(item => item === event).length, 1);
  }
  guard.dispose();
});

test('PB-F05 repeated invalidation preserves stable delivery and later subscriptions', async t => {
  const { playback, client } = await setup(t);
  const speech = t.mock.method(client, 'speech');
  let attempts = 0;
  let observed = playback.snapshot();
  const remove = playback.subscribe(() => {
    attempts++;
    playback.stop();
    playback.stop();
    void playback.listen(turnId);
    playback.accessLost();
    throw new Error('subscriber failure');
  });
  playback.subscribe(() => { observed = playback.snapshot(); });
  playback.accessLost();
  const final = playback.snapshot();
  assert.equal(observed, final);
  assert.equal(final.disabled, true);
  playback.accessLost();
  playback.setVisible(true);
  assert.equal(playback.snapshot(), final);
  assert.equal(attempts, 1);
  remove();
  let later = playback.snapshot();
  playback.subscribe(() => { later = playback.snapshot(); });
  playback.setVisible(false);
  playback.setVisible(true);
  await tick();
  assert.equal(attempts, 1);
  assert.deepEqual(later, final);
  assert.equal(later, playback.snapshot());
  assert.equal(speech.mock.callCount(), 0);
});
