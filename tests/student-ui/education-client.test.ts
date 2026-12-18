import type { StartActivityResponse, CompleteActivityRequest } from '../../shared/education/contracts.v1';
import { lamp } from '../../src/student/activities/gameRenderers';
import type { Established } from '../../src/student/classroom/teachingState';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createEducationClient, ReadError } from '../../src/student/api/educationClient';
import { observeStudentConnection } from '../../src/student/api/studentConnection';

const lifetime = new AbortController().signal;
const client = createEducationClient('test-only', lifetime);
const chapter = { chapterId: 'demo:chapter:one_1', subjectId: 'demo:subject:one', title: 'Chapter', topics: [] } as const;
const topic = { topicId: 'demo:topic:one-2', chapterId: chapter.chapterId, title: 'Topic', concepts: [], objectives: [], references: [], lessonIds: [] } as const;

test('reads only canonical catalog, chapter and topic routes', async t => {
  const calls: string[] = [];
  const bodies = [{ subjects: [] }, chapter, topic];
  t.mock.method(globalThis, 'fetch', (path: string, init: RequestInit) => {
    calls.push(path);
    assert.equal(init.method, 'GET'); assert.equal(init.mode, 'same-origin'); assert.equal(init.redirect, 'error');
    assert.equal(init.cache, 'no-store'); assert.ok(new Headers(init.headers).get('x-myra-student-launch') === 'test-only');
    return Promise.resolve(Response.json(bodies.shift()));
  });
  assert.deepEqual(await client.catalog({ language: 'mr' }, lifetime), { subjects: [] });
  assert.deepEqual(await client.chapter(chapter, lifetime), chapter);
  assert.deepEqual(await client.topic(topic, lifetime), topic);
  for (const id of ['demo:chapter:../bad', 'demo:chapter:x%2fy', 'https://example.invalid', 'demo:chapter:x?y']) {
    await assert.rejects(client.chapter({ chapterId: id as typeof chapter.chapterId }, lifetime), { kind: 'invalid' });
  }
  assert.deepEqual(calls, ['/api/education/v1/catalog?language=mr', '/api/education/v1/chapters/demo:chapter:one_1',
    '/api/education/v1/topics/demo:topic:one-2']);
});

test('safe errors distinguish denial, missing items, disabled API, server and invalid data', async t => {
  const responses = [
    Response.json({}, { status: 400 }), Response.json({}, { status: 504 }), Response.json({}, { status: 403 }), Response.json({ error: { code: 'UNKNOWN_ID' } }, { status: 404 }),
    Response.json({ error: { code: 'NOT_FOUND' } }, { status: 404 }), Response.json({}, { status: 503 }),
    new Response('private diagnostic', { status: 500 }), new Response('<html>'),
    Response.json({ subjects: [{ label: 'Incomplete' }] }),
  ];
  t.mock.method(globalThis, 'fetch', async () => {
    if (!responses.length) throw new Error('private diagnostic');
    return responses.shift();
  });
  for (const kind of ['invalid', 'timeout', 'access', 'missing', 'unavailable', 'unavailable', 'server', 'invalid', 'invalid', 'network']) {
    await assert.rejects(client.catalog({}, lifetime), e =>
      e instanceof ReadError && e.kind === kind && !e.message.includes('private diagnostic'));
  }
});

test('a mismatched resource ID or malformed nested topic is rejected', async t => {
  const bodies = [{ ...chapter, chapterId: 'demo:chapter:other' }, { ...topic, objectives: [{}] }];
  t.mock.method(globalThis, 'fetch', async () => Response.json(bodies.shift()));
  await assert.rejects(client.chapter(chapter, lifetime), { kind: 'invalid' });
  await assert.rejects(client.topic(topic, lifetime), { kind: 'invalid' });
});

test('deadline and caller cancellation abort an in-flight read', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(globalThis, 'fetch', (_: string, init: RequestInit) =>
    new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(new Error()))));
  const timeout = assert.rejects(client.catalog({}, lifetime), { kind: 'timeout' });
  t.mock.timers.tick(5000); await timeout;
  const caller = new AbortController();
  const cancelled = assert.rejects(client.catalog({}, caller.signal), { kind: 'cancelled' });
  caller.abort(); await cancelled;
});

test('one bootstrap grants catalog access only after synthetic smoke succeeds', async t => {
  const host = Object.assign(new EventTarget(), { setTimeout, clearTimeout, __MYRA_STUDENT_BOOTSTRAP__: { capability: 'test-only' } });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: host });
  t.after(() => { Reflect.deleteProperty(globalThis, 'window'); });
  const paths: string[] = [];
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    assert.ok(new Headers(init.headers).get('x-myra-student-launch') === 'test-only');
    paths.push(path);
    return Response.json(path.endsWith('/smoke') ? { status: 'ok', fixture: 'synthetic' } : { subjects: [] });
  });
  let ready!: (c: typeof client) => void;
  const connected = new Promise<typeof client>(resolve => { ready = resolve; });
  const dispose = observeStudentConnection((state, granted) => { if (state === 'connected' && granted) ready(granted); });
  const granted = await connected;
  assert.equal(Object.hasOwn(host, '__MYRA_STUDENT_BOOTSTRAP__'), false);
  host.dispatchEvent(new Event('myra-student-ready'));
  await granted.catalog({}, lifetime);
  dispose();
  await assert.rejects(granted.catalog({}, lifetime), { kind: 'cancelled' });
  assert.deepEqual(paths, ['/api/education/internal/smoke', '/api/education/v1/catalog']);
});

const summary = { chapterId: chapter.chapterId, label: chapter.title };
const subject = { subjectId: chapter.subjectId, label: 'Subject', chapters: [summary] };
const topicSummary = { topicId: topic.topicId, title: topic.title, objectiveIds: [] };
const verified = {
  referenceId: 'demo:reference:r', chapterId: chapter.chapterId,
  source: { title: 'Source', edition: 'First', sourceKind: 'other' },
  location: { section: 'Introduction' }, verificationStatus: 'verified',
  reviewedByRole: 'curriculum_reviewer', reviewedAt: '2026-01-01T00:00:00Z',
};
const invalid = { kind: 'invalid', message: 'This curriculum item could not be read.' };

test('selectable IDs are unique within lists and across catalog parents', async t => {
  let body: unknown;
  t.mock.method(globalThis, 'fetch', async () => Response.json(body));
  for (const subjects of [
    [subject, { ...subject, label: 'Another subject', chapters: [] }],
    [{ ...subject, chapters: [summary, { ...summary, label: 'Another chapter' }] }],
    [subject, { ...subject, subjectId: 'demo:subject:other' }],
  ]) {
    body = { subjects };
    await assert.rejects(client.catalog({}, lifetime), invalid);
  }
  body = { ...chapter, topics: [topicSummary, { ...topicSummary, title: 'Another topic' }] };
  await assert.rejects(client.chapter(chapter, lifetime), invalid);
});

test('globally addressed chapter and topic retain their observed parents across reads', async t => {
  const reader = createEducationClient('test-only', lifetime);
  let body: unknown = { subjects: [subject] };
  t.mock.method(globalThis, 'fetch', async () => Response.json(body));
  await reader.catalog({}, lifetime);
  body = { ...chapter, subjectId: 'demo:subject:other' };
  await assert.rejects(reader.chapter(chapter, lifetime), invalid);
  body = { ...chapter, topics: [topicSummary] };
  await reader.chapter(chapter, lifetime);
  const otherChapter = { ...chapter, chapterId: 'demo:chapter:other' as const, topics: [topicSummary] };
  body = otherChapter;
  await assert.rejects(reader.chapter(otherChapter, lifetime), invalid);
  body = { ...topic, chapterId: otherChapter.chapterId };
  await assert.rejects(reader.topic(topic, lifetime), invalid);
  body = topic;
  assert.deepEqual(await reader.topic(topic, lifetime), topic);
});

test('labels, titles, objective descriptions and concept labels must contain text', async t => {
  let body: unknown;
  t.mock.method(globalThis, 'fetch', async () => Response.json(body));
  for (const label of ['', '  \t']) {
    for (const row of [{ ...subject, label }, { ...subject, chapters: [{ ...summary, label }] }]) {
      body = { subjects: [row] }; await assert.rejects(client.catalog({}, lifetime), invalid);
    }
    for (const row of [{ ...chapter, title: label }, { ...chapter, topics: [{ ...topicSummary, title: label }] }]) {
      body = row; await assert.rejects(client.chapter(chapter, lifetime), invalid);
    }
    for (const row of [{ ...topic, title: label },
      { ...topic, concepts: [{ topicId: topic.topicId, conceptId: 'demo:concept:c', label }] },
      { ...topic, objectives: [{ topicId: topic.topicId, objectiveId: 'demo:objective:o', description: label }] }]) {
      body = row; await assert.rejects(client.topic(topic, lifetime), invalid);
    }
  }
});

test('reviewed and synthetic references respect the public variants', async t => {
  let body: unknown;
  t.mock.method(globalThis, 'fetch', async () => Response.json(body));
  const synthetic = { ...verified, verificationStatus: 'synthetic', reviewedAt: undefined, reviewedByRole: undefined };
  for (const changes of [
    { source: { ...verified.source, title: '' } }, { source: { ...verified.source, edition: ' ' } },
    { location: {} }, { location: { page: ' ' } }, { location: { page: '2', section: ' ' } },
    { reviewedAt: undefined }, { reviewedAt: '  ' }, { reviewedAt: '2026-01-01' },
    { reviewedAt: '2026-99-01T00:00:00Z' }, { reviewedByRole: undefined },
    { chapterId: 'demo:chapter:wrong' }, { verificationStatus: 'synthetic' },
  ]) {
    body = { ...topic, references: [{ ...verified, ...changes }] };
    await assert.rejects(client.topic(topic, lifetime), invalid);
  }
  for (const ref of [synthetic, verified, { ...verified, location: { page: '2–4' } }]) {
    body = { ...topic, references: [ref] };
    assert.deepEqual(await client.topic(topic, lifetime), JSON.parse(JSON.stringify(body)));
  }
  body = { subjects: [{ ...subject, chapters: [] }] };
  assert.deepEqual(await client.catalog({}, lifetime), body);
});

test('canonical ID boundaries apply to response data and before outgoing fetch', async t => {
  let body: unknown;
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json(body));
  const suffix = 'x'.repeat(120);
  const max = 'n'.repeat(31) + ':chapter:' + suffix;
  assert.equal(max.length, 160);
  for (const chapterId of ['n:chapter:' + suffix, max] as const) {
    body = { ...chapter, chapterId };
    assert.deepEqual(await client.chapter({ chapterId: chapterId as typeof chapter.chapterId }, lifetime), body);
  }
  for (const chapterId of ['n:chapter:' + suffix + 'x', 'n' + max, 'demo:topic:wrong', 'demo:chapter:../bad']) {
    const before = request.mock.callCount();
    await assert.rejects(client.chapter({ chapterId: chapterId as typeof chapter.chapterId }, lifetime), invalid);
    assert.equal(request.mock.callCount(), before);
    body = { subjects: [{ ...subject, chapters: [{ ...summary, chapterId }] }] };
    await assert.rejects(client.catalog({}, lifetime), invalid);
  }
});

const handoffs = [
  ['catalog', 'caller'], ['catalog', 'disposal'], ['catalog', 'timeout'],
  ['chapter', 'caller'], ['topic', 'caller'],
] as const;

for (const [resource, ending] of handoffs) {
  test(`${resource} membership stays unclaimed when ${ending} interrupts the body-to-commit handoff`, async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const launch = new AbortController();
    const caller = new AbortController();
    const reader = createEducationClient('test-only', launch.signal);
    function bodyForParent(alternate: boolean) {
      const subjectId = alternate ? 'demo:subject:second' : subject.subjectId;
      if (resource === 'catalog') return { subjects: [{ ...subject, subjectId }] };
      if (resource === 'chapter') return { ...chapter, subjectId, topics: [topicSummary] };
      return { ...topic, chapterId: alternate ? 'demo:chapter:second' : topic.chapterId };
    }
    const first = bodyForParent(false);
    const second = bodyForParent(true);
    function read(signal: AbortSignal) {
      if (resource === 'catalog') return reader.catalog({}, signal);
      if (resource === 'chapter') return reader.chapter(chapter, signal);
      return reader.topic(topic, signal);
    }
    let resolveBody!: (body: unknown) => void;
    const pendingBody = new Promise(resolve => { resolveBody = resolve; });
    let reading!: () => void;
    const readingBody = new Promise<void>(resolve => { reading = resolve; });
    const response = { ok: true, status: 200, json() { reading(); return pendingBody; } };
    const request = t.mock.method(globalThis, 'fetch', async () => response);
    const pending = read(caller.signal);
    await readingBody;
    resolveBody(first);
    // Let JSON error handling and the validated-body continuation run before cancellation.
    queueMicrotask(() => queueMicrotask(() => {
      if (ending === 'caller') caller.abort();
      if (ending === 'disposal') launch.abort();
      if (ending === 'timeout') t.mock.timers.tick(5000);
    }));
    await assert.rejects(pending, { kind: ending === 'timeout' ? 'timeout' : 'cancelled' });
    if (ending === 'disposal') {
      await assert.rejects(read(lifetime), { kind: 'cancelled' });
      assert.equal(request.mock.callCount(), 1);
      return;
    }
    request.mock.mockImplementation(async () => Response.json(second));
    assert.deepEqual(await read(lifetime), second);
    assert.deepEqual(await read(lifetime), second);
    request.mock.mockImplementation(async () => Response.json(first));
    await assert.rejects(read(lifetime), invalid);
  });
}

test('a conflicting last entry does not commit the valid prefix of a batch', async t => {
  const reader = createEducationClient('test-only', lifetime);
  let body = { subjects: [subject] };
  t.mock.method(globalThis, 'fetch', async () => Response.json(body));
  await reader.catalog({}, lifetime);
  const fresh = { ...summary, chapterId: 'demo:chapter:fresh' as typeof summary.chapterId };
  const other = { ...subject, subjectId: 'demo:subject:other' as typeof subject.subjectId };
  body = { subjects: [{ ...other, chapters: [fresh, summary] }] };
  await assert.rejects(reader.catalog({}, lifetime), invalid);
  body = { subjects: [{ ...subject, chapters: [fresh, summary] }] };
  assert.deepEqual(await reader.catalog({}, lifetime), body);
});

const sessionInput = { topicId: topic.topicId, requestedLanguage: 'en' } as const;
const created = { ...sessionInput, state: 'active', startedAt: '2026-01-01T12:00:00.000Z',
  sessionId: 'session:00000000-0000-4000-8000-000000000001' };

test('session creation sends exactly one fixed authenticated JSON POST', async t => {
  const send = t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    assert.equal(path, '/api/education/v1/sessions');
    assert.deepEqual([init.method, init.mode, init.redirect, init.cache], ['POST', 'same-origin', 'error', 'no-store']);
    assert.deepEqual(JSON.parse(String(init.body)), sessionInput);
    const headers = new Headers(init.headers);
    assert.equal(headers.get('Content-Type'), 'application/json');
    assert.equal(headers.get('x-myra-student-launch'), 'test-only');
    return Response.json(created, { status: 201 });
  });
  assert.deepEqual(await client.createSession(sessionInput, lifetime), created);
  assert.equal(send.mock.callCount(), 1);
});

test('local validation and prior disposal reject before dispatch', async t => {
  const send = t.mock.method(globalThis, 'fetch', () => { throw Error(); });
  for (const fields of [{ topicId: 'bad' }, { requestedLanguage: 'unknown' }, { lessonId: 'demo:lesson:x' }, { learnerId: 'x' }]) {
    await assert.rejects(client.createSession({ ...sessionInput, ...fields } as typeof sessionInput, lifetime), { kind: 'local' });
  }
  await assert.rejects(client.createSession(sessionInput, AbortSignal.abort()), { kind: 'local' });
  const disposed = createEducationClient('test-only', AbortSignal.abort());
  await assert.rejects(disposed.createSession(sessionInput, lifetime), { kind: 'local' });
  assert.equal(send.mock.callCount(), 0);
});

test('session outcomes distinguish proven pre-insert failures from ambiguous responses', async t => {
  const responses = [
    Response.json({ error: { code: 'INVALID_REQUEST', message: 'Invalid request.' } }, { status: 400 }),
    Response.json({}, { status: 201 }), Response.json({ ...created, topicId: 'demo:topic:other' }, { status: 201 }),
    Response.json({ ...created, requestedLanguage: 'mr' }, { status: 201 }),
    Response.json({ ...created, startedAt: '2026-02-31T00:00:00.000Z' }, { status: 201 }),
    Response.json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Unavailable.' } }, { status: 503 }),
  ];
  const send = t.mock.method(globalThis, 'fetch', async () => {
    const res = responses.shift();
    if (!res) throw Error('lost connection');
    return res;
  });
  for (const kind of ['rejected', ...Array(6).fill('unconfirmed')]) {
    await assert.rejects(client.createSession(sessionInput, lifetime), { kind });
  }
  assert.equal(send.mock.callCount(), 7);
});

for (const reason of ['deadline', 'cancel', 'dispose']) {
  test('incomplete POST body remains unconfirmed on ' + reason, async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const connection = new AbortController();
    const caller = new AbortController();
    const reader = createEducationClient('test-only', connection.signal);
    let started!: () => void;
    const reading = new Promise<void>(resolve => { started = resolve; });
    const send = t.mock.method(globalThis, 'fetch', async (_: string, init: RequestInit) => ({
      status: 201, json: () => new Promise((_, reject) => {
        init.signal!.addEventListener('abort', () => reject(Error()));
        started();
      }),
    }));
    const result = assert.rejects(reader.createSession(sessionInput, caller.signal), { kind: 'unconfirmed' });
    await reading;
    if (reason === 'deadline') t.mock.timers.tick(5000);
    else (reason === 'cancel' ? caller : connection).abort();
    await result;
    assert.equal(send.mock.callCount(), 1);
  });
}

const teachingSession = { ...created, ...sessionInput, sessionId: 'session:00000000-0000-4000-8000-000000000001', state: 'active' } as const;
const explain = { conceptId: 'demo:concept:one', intent: 'explain' } as const;
const delivery = { schemaVersion: 1, ...sessionInput, sessionId: teachingSession.sessionId,
  turnId: 'turn:00000000-0000-4000-8000-000000000002', responseLanguage: 'en', languageFallback: false,
  intent: 'explain', state: 'ready', explanation: 'Observe the model.', explanationReview: 'unreviewed_ai', verifiedRefs: [] };

test('explain sends only the bounded canonical teaching request', async t => {
  const send = t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    assert.equal(path, '/api/education/v1/sessions/' + teachingSession.sessionId + '/teaching');
    assert.deepEqual(JSON.parse(String(init.body)), explain);
    assert.deepEqual([init.method, init.mode, init.redirect, init.cache], ['POST','same-origin','error','no-store']);
    assert.deepEqual(Object.fromEntries(new Headers(init.headers).entries()), {
      'content-type': 'application/json', 'x-myra-student-launch': 'test-only',
    });
    return Response.json(delivery);
  });
  for (const sessionId of ['session:bad', teachingSession.sessionId + '/teaching']) {
    await assert.rejects(client.teach({ ...teachingSession, sessionId: sessionId as typeof teachingSession.sessionId }, explain, lifetime), { kind: 'local' });
  }
  for (const change of [{ conceptId: 'invalid' }, { intent: 'unsupported' }, { clientRequestId: 'x' }, { hintLevel: 1 }]) {
    await assert.rejects(client.teach(teachingSession, { ...explain, ...change } as typeof explain, lifetime), { kind: 'local' });
  }
  await assert.rejects(client.teach(teachingSession, explain, AbortSignal.abort()), { kind: 'local' });
  assert.deepEqual(await client.teach(teachingSession, explain, lifetime), delivery);
  assert.equal(send.mock.callCount(), 1);
});

test('explain validates public variants, context, nested data and bounds', async t => {
  let value: unknown;
  t.mock.method(globalThis, 'fetch', async () => Response.json(value));
  for (const change of [{ explanation: 'x'.repeat(8000) }, { intent: 'redirect', state: 'content_unavailable', explanationReview: 'system_fallback' },
    { intent: 'hint', state: 'uncertain', hint: { level: 1, text: 'Look again.' } },
    { intent: 'check', responseLanguage: 'mr', languageFallback: true, followUp: { prompt: 'काय दिसते?' },
      recommendedAssetId: null, recommendedActivityId: 'demo:activity:one' }]) {
    value = { ...delivery, ...change };
    assert.deepEqual(await client.teach(teachingSession, explain, lifetime), value);
  }
  for (const change of [{ schemaVersion: 2 }, { sessionId: 'session:other' }, { topicId: 'demo:topic:other' },
    { turnId: 'bad' }, { requestedLanguage: 'mr' }, { responseLanguage: 'mr' }, { intent: 'study' }, { state: 'ok' },
    { explanationReview: 'private' }, { explanation: 'x'.repeat(8001) }, { hint: { level: 4, text: 'x' } },
    { hint: { level: 1, text: 'x'.repeat(2001) } }, { followUp: { prompt: 'x'.repeat(701) } },
    { followUp: { prompt: 'x', questionId: 'bad' } }, { verifiedRefs: [{}] }, { recommendedAssetId: 'bad' },
    { unexpected: true }]) {
    value = { ...delivery, ...change };
    await assert.rejects(client.teach(teachingSession, explain, lifetime), { kind: 'unconfirmed' });
  }
});

test('teaching errors require recognized status and code, without retries', async t => {
  let response: Response | undefined;
  const send = t.mock.method(globalThis, 'fetch', async () => { if (!response) throw Error(); return response; });
  await assert.rejects(client.teach(teachingSession, explain, lifetime), { kind: 'unconfirmed' });
  for (const [status, code, kind] of [[409,'SESSION_NOT_ACTIVE','inactive'],[409,'BUSY','withheld'],
    [400,'INVALID_REQUEST','rejected'],[503,'SERVICE_UNAVAILABLE','unconfirmed'],[200,'BUSY','unconfirmed']] as const) {
    response = Response.json({ error: { code, message: 'Unavailable.' } }, { status });
    await assert.rejects(client.teach(teachingSession, explain, lifetime), { kind });
  }
  assert.equal(send.mock.callCount(), 6);
});

for (const end of ['timeout', 'dispose', 'validation deadline']) {
  test('teaching acceptance remains guarded through body and validation on ' + end, async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let now = 0;
    t.mock.method(performance, 'now', () => now);
    const connection = new AbortController();
    const reader = createEducationClient('test-only', connection.signal);
    let reading!: () => void;
    const started = new Promise<void>(resolve => { reading = resolve; });
    let finish!: (v: unknown) => void;
    const send = t.mock.method(globalThis, 'fetch', async (_: string, init: RequestInit) => ({
      status: 200, json: () => new Promise((resolve, reject) => {
        reading(); finish = resolve;
        init.signal!.addEventListener('abort', () => reject(Error()));
      }),
    }));
    const result = assert.rejects(reader.teach(teachingSession, explain, lifetime), { kind: 'unconfirmed' });
    await started;
    if (end === 'timeout') t.mock.timers.tick(35_000);
    else if (end === 'dispose') connection.abort();
    else { now = 35_001; finish(delivery); }
    await result;
    assert.equal(send.mock.callCount(), 1);
  });
}

test('returned question and recommendation IDs observe their respective catalog boundaries', async t => {
  let extra: Record<string, unknown> = {};
  t.mock.method(globalThis, 'fetch', async () => Response.json({ ...delivery, ...extra }));
  const request = () => client.teach(teachingSession, explain, lifetime);
  const question = (questionId: unknown) => ({ followUp: { questionId, prompt: 'What do you observe?' } });
  const prefix = 'demo:question:';
  for (const size of [120, 121, 160 - prefix.length]) {
    const questionId = prefix + 'a'.repeat(size);
    extra = question(questionId);
    assert.equal((await request()).followUp?.questionId, questionId);
  }
  for (const invalid of [prefix + 'a'.repeat(161 - prefix.length), 'demo:asset:x', ':question:x', prefix,
    'other:question:x', 'DEMO:question:x', prefix + 'A', prefix + '_x', prefix + '-x', prefix + '../x', 2, null]) {
    extra = question(invalid);
    await assert.rejects(request(), { kind: 'unconfirmed' });
  }
  for (const [field, kind] of [['recommendedAssetId','asset'], ['recommendedActivityId','activity']] as const) {
    const final = 'A_'.repeat(60);
    const namespace = 'n'.repeat(160 - kind.length - 2 - final.length);
    for (const valid of [null, namespace + ':' + kind + ':' + final]) {
      extra = { [field]: valid };
      assert.equal((await request())[field], valid);
    }
    for (const invalid of ['demo:' + kind + ':' + final + 'a', namespace + 'x:' + kind + ':' + final,
      'demo:question:x', 'demo:' + kind + ':../x', 1]) {
      extra = { [field]: invalid };
      await assert.rejects(request(), { kind: 'unconfirmed' });
    }
  }
  extra = {};
  const plain = await request();
  assert.equal(plain.recommendedAssetId, undefined);
  assert.equal(plain.recommendedActivityId, undefined);
});

const messageRequest = { message: '  प्रकाश का बदलतो?\nWhy?  ', clientRequestId: '00000000-0000-4000-8000-000000000003' };
test('messages preserve Unicode, exact body and authenticated transport, with bounded local validation', async t => {
  const calls: string[] = [];
  const body = { ...delivery, state: 'uncertain', explanationReview: 'system_fallback',
    followUp: { prompt: 'What changed?', questionId: 'demo:question:' + 'a'.repeat(121) } };
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, '/api/education/v1/sessions/' + teachingSession.sessionId + '/messages');
    assert.deepEqual([init.method, init.mode, init.redirect, init.cache], ['POST','same-origin','error','no-store']);
    assert.deepEqual(Object.fromEntries(new Headers(init.headers)), { 'content-type': 'application/json', 'x-myra-student-launch': 'test-only' });
    calls.push(String(init.body));
    return Response.json(body);
  });
  for (const change of [{ message: '   ' }, { message: 'x'.repeat(2001) }, { message: '\u0001'.repeat(1500) },
    { clientRequestId: 'invalid' }, { clientRequestId: '00000000-0000-0000-8000-000000000003' }, { language: 'mr' }]) {
    await assert.rejects(client.message(teachingSession, { ...messageRequest, ...change }, lifetime), { kind: 'local' });
  }
  await assert.rejects(client.message(teachingSession, messageRequest, AbortSignal.abort()), { kind: 'local' });
  await assert.rejects(client.message({ ...teachingSession, sessionId: 'session:../x' }, messageRequest, lifetime), { kind: 'local' });
  for (const message of [messageRequest.message, 'क'.repeat(2000)]) {
    const input = { ...messageRequest, message };
    assert.deepEqual(await client.message(teachingSession, input, lifetime), body);
    assert.equal(calls.at(-1), JSON.stringify(input));
  }
  assert.equal(calls.length, 2);
});

test('message delivery rejects mismatches and classifies only recognized public errors', async t => {
  let res: Response;
  const send = t.mock.method(globalThis, 'fetch', async () => res);
  for (const change of [{ sessionId: 'session:other' }, { topicId: 'demo:topic:other' }, { hint: { level: 4 } },
    { followUp: { prompt: 'Question?', questionId: 'bad' } }]) {
    res = Response.json({ ...delivery, ...change });
    await assert.rejects(client.message(teachingSession, messageRequest, lifetime), { kind: 'unconfirmed' });
  }
  for (const [status, code, kind] of [[409,'SESSION_NOT_ACTIVE','inactive'],[409,'BUSY','withheld'],
    [409,'IDEMPOTENCY_CONFLICT','conflict'],[503,'MODEL_UNAVAILABLE','unconfirmed'],[401,'ACCESS_DENIED','rejected']] as const) {
    res = Response.json({ error: { code, message: 'Unavailable.' } }, { status });
    await assert.rejects(client.message(teachingSession, messageRequest, lifetime), { kind });
  }
  res = { status: 409, json: async () => { throw new TypeError('body lost'); } } as unknown as Response;
  await assert.rejects(client.message(teachingSession, messageRequest, lifetime), { kind: 'unconfirmed' });
  assert.equal(send.mock.callCount(), 10);
});

for (const reason of ['timeout','dispose','validation']) {
  test('message acceptance covers body reading and final publication on ' + reason, async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let now = 0;
    t.mock.method(performance, 'now', () => now);
    const connection = new AbortController();
    const reader = createEducationClient('test-only', connection.signal);
    let started!: () => void;
    const reading = new Promise<void>(resolve => { started = resolve; });
    let finish!: (value: unknown) => void;
    const send = t.mock.method(globalThis, 'fetch', async (_: string, init: RequestInit) => ({
      status: 200, json: () => new Promise((resolve, reject) => {
        finish = resolve; started();
        init.signal!.addEventListener('abort', reject);
      }),
    }));
    const result = assert.rejects(reader.message(teachingSession, messageRequest, lifetime), { kind: 'unconfirmed' });
    await reading;
    if (reason === 'dispose') connection.abort();
    else if (reason === 'timeout') t.mock.timers.tick(35000);
    else { now = 35000; finish(delivery); }
    await result;
    assert.equal(send.mock.callCount(), 1);
  });
}

test('hint levels and omitted default use exact canonical teaching JSON; bad shapes never dispatch', async t => {
  const bodies: unknown[] = [];
  const response = { ...delivery, intent: 'hint', hint: { level: 1, text: 'Look again.' } };
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, '/api/education/v1/sessions/' + teachingSession.sessionId + '/teaching');
    assert.equal(new Headers(init.headers).get('x-myra-student-launch'), 'test-only');
    bodies.push(JSON.parse(String(init.body)));
    return Response.json(response);
  });
  const hint = { conceptId: explain.conceptId, intent: 'hint' } as const;
  for (const level of [undefined, 1, 2, 3] as const) {
    const input = level === undefined ? hint : { ...hint, hintLevel: level };
    assert.deepEqual(await client.teach(teachingSession, input, lifetime), response);
    assert.deepEqual(bodies.at(-1), input);
  }
  for (const change of [{ hintLevel: 0 }, { hintLevel: 4 }, { hintLevel: '1' }, { hintLevel: null },
    { intent: 'explain', hintLevel: 1 }, { conceptId: 'x'.repeat(8193) }, { clientRequestId: 'extra' }]) {
    await assert.rejects(client.teach(teachingSession, { ...hint, ...change } as typeof hint, lifetime), { kind: 'local' });
  }
  assert.equal(bodies.length, 4);
});

const assessmentTopic = { topicId: teachingSession.topicId, title: 'Light', chapterId: 'demo:chapter:a' as const,
  objectives: [{ objectiveId: 'demo:objective:a' as const, topicId: teachingSession.topicId, description: 'Observe' }],
  concepts: [], references: [], lessonIds: [] };
const issued = { questionId: 'demo:question:one' as const, questionIssueId: 'issue:00000000-0000-4000-8000-000000000123' as const,
  objectiveId: assessmentTopic.objectives[0].objectiveId, prompt: 'Observe?', answerKind: 'text' as const };
const query = { sessionId: teachingSession.sessionId };
const submission = { questionId: issued.questionId, questionIssueId: issued.questionIssueId,
  answer: { kind: 'text' as const, text: '  प्रकाश?\nLight  ' }, clientRequestId: crypto.randomUUID() };
const graded = { questionId: issued.questionId, correct: false, feedback: 'Try comparing.', progressRevision: 0 };

test('authenticated filtered issuance and exact Unicode submission enforce the two fixed routes', async t => {
  const send = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const post = init.method === 'POST';
    assert.equal(url, '/api/education/v1/sessions/' + query.sessionId +
      (post ? '/answers' : '/questions?objectiveId=demo%3Aobjective%3Aa'));
    assert.equal(init.body, post ? JSON.stringify(submission) : undefined);
    assert.equal(new Headers(init.headers).get('x-myra-student-launch'), 'test-only');
    assert.deepEqual([init.mode, init.cache, init.redirect], ['same-origin', 'no-store', 'error']);
    return Response.json(post ? { ...graded, hintLevel: 3 } : issued);
  });
  const q = await client.question(teachingSession, assessmentTopic, { ...query, objectiveId: issued.objectiveId }, lifetime);
  const submit = (input: typeof submission) => client.answer(teachingSession, assessmentTopic, q, input, lifetime);
  assert.deepEqual(await submit(submission), { ...graded, hintLevel: 3 });
  for (const change of [{ extra: 1 }, { sessionId: 'session:bad' }, { objectiveId: 'demo:objective:outside' }]) {
    await assert.rejects(client.question(teachingSession, assessmentTopic, { ...query, ...change } as typeof query, lifetime), { kind: 'local' });
  }
  for (const change of [{ clientRequestId: 'bad' }, { questionIssueId: 'issue:bad' }, { score: 5 },
    { answer: { ...submission.answer, extra: 1 } }, { answer: { kind: 'text', text: ' ' } },
    { answer: { kind: 'text', text: 'a'.repeat(1001) } }]) {
    await assert.rejects(submit({ ...submission, ...change } as typeof submission), { kind: 'local' });
  }
  t.mock.method(TextEncoder.prototype, 'encode', () => new Uint8Array(8193));
  await assert.rejects(submit(submission), { kind: 'local' });
  assert.equal(send.mock.callCount(), 2);
});

test('question projection, public identifier compatibility and grading fields fail closed', async t => {
  let value: unknown;
  t.mock.method(globalThis, 'fetch', async () => Response.json(value));
  const get = () => client.question(teachingSession, assessmentTopic, query, lifetime);
  const options = [{ optionId: 'a', label: 'A' }, { optionId: 'b', label: 'B' }];
  for (const change of [{ expected: 'private' }, { prompt: 'x'.repeat(701) }, { questionIssueId: 'issue:invalid' },
    { objectiveId: 'demo:objective:z' }, { options }, { answerKind: 'choice', options: [options[0], options[0]] },
    { answerKind: 'choice', options: [options[0], { ...options[1], extra: true }] },
    { answerKind: 'arrangement', arrangementItems: Array(2).fill({ itemId: 'dup', label: 'a' }) }]) {
    value = { ...issued, ...change };
    await assert.rejects(get(), { kind: 'unconfirmed' });
  }
  value = { ...issued, questionId: 'demo:question:' + 'a'.repeat(121) };
  const long = await get();
  await assert.rejects(client.answer(teachingSession, assessmentTopic, long,
    { ...submission, questionId: long.questionId }, lifetime), { kind: 'local' });
  for (const change of [{ questionId: 'demo:question:other' }, { correct: 1 }, { feedback: ' ' },
    { feedback: 'a'.repeat(501) }, { progressRevision: -1 }, { progressRevision: 1.5 }, { hintLevel: null },
    { hintLevel: 4 }, { privateRule: true }]) {
    value = { ...graded, ...change };
    await assert.rejects(client.answer(teachingSession, assessmentTopic, issued, submission, lifetime), { kind: 'unconfirmed' });
  }
});

for (const end of ['abort', 'deadline', 'late']) {
  test('question body acceptance closes on ' + end, async t => {
    let now = 0;
    t.mock.method(performance, 'now', () => now);
    const caller = new AbortController();
    t.mock.method(globalThis, 'fetch', async () => ({ status: 200, json: async () => {
      if (end === 'abort') caller.abort();
      else now = end === 'deadline' ? 10000 : 10001;
      return issued;
    } }));
    await assert.rejects(client.question(teachingSession, assessmentTopic, query, caller.signal), { kind: 'unconfirmed' });
  });
}

for (const operation of ['question', 'answer'] as const) {
  for (const elapsed of [9999, 10000, 10001]) {
    test('AP28 ' + operation + ' preparation at ' + elapsed + ' ms', async t => {
      let now = 0;
      t.mock.method(performance, 'now', () => now);
      const filtered = { ...query, get objectiveId() { now = elapsed; return issued.objectiveId; } };
      const encode = TextEncoder.prototype.encode;
      t.mock.method(TextEncoder.prototype, 'encode', function(this: TextEncoder, input: string) {
        now = elapsed;
        return encode.call(this, input);
      });
      const timer = t.mock.method(globalThis, 'setTimeout');
      const send = t.mock.method(globalThis, 'fetch', async () => ({
        status: 200, json: async () => operation === 'question' ? issued : graded,
      }));
      const work = operation === 'question'
        ? client.question(teachingSession, assessmentTopic, filtered, lifetime)
        : client.answer(teachingSession, assessmentTopic, issued, submission, lifetime);
      if (elapsed < 10000) {
        assert.deepEqual(await work, operation === 'question' ? issued : graded);
        assert.equal(send.mock.callCount(), 1);
        assert.equal(timer.mock.calls[0].arguments[1], 1);
      } else {
        await assert.rejects(work, { kind: 'local' });
        assert.equal(send.mock.callCount(), 0);
        assert.equal(timer.mock.callCount(), 0);
      }
    });
  }

  test('AP28 ' + operation + ' checks expiry again after timer setup', async t => {
    let now = 0;
    t.mock.method(performance, 'now', () => now);
    const schedule = setTimeout;
    t.mock.method(globalThis, 'setTimeout', (callback: () => void, delay: number) => {
      now = 10000;
      return schedule(callback, delay);
    });
    const send = t.mock.method(globalThis, 'fetch', async () => { throw new TypeError(); });
    const work = operation === 'question'
      ? client.question(teachingSession, assessmentTopic, query, lifetime)
      : client.answer(teachingSession, assessmentTopic, issued, submission, lifetime);
    await assert.rejects(work, { kind: 'local' });
    assert.equal(send.mock.callCount(), 0);
  });
}

test('AP28 question validation shares the preparation and body budget', async t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const filtered = { ...query, get objectiveId() { now = 6000; return issued.objectiveId; } };
  const send = t.mock.method(globalThis, 'fetch', async () => ({ status: 200, json: async () => {
    now += 3999;
    return { ...issued, get prompt() { now += 1; return issued.prompt; } };
  } }));
  await assert.rejects(client.question(teachingSession, assessmentTopic, filtered, lifetime), { kind: 'unconfirmed' });
  assert.equal(send.mock.callCount(), 1);
});

test('AP28 late error validation cannot grant clarification', async t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  t.mock.method(globalThis, 'fetch', async () => ({ status: 422, json: async () => ({
    error: { code: 'CONTENT_UNAVAILABLE', get message() {
      now = 10000;
      return 'Answer could not be graded. Please clarify and retry.';
    } },
  }) }));
  await assert.rejects(client.answer(teachingSession, assessmentTopic, issued, submission, lifetime), { kind: 'unconfirmed' });
});

const emptyProgress = { revision: 0, objectives: [], unlockedActivityIds: [] };
const recorded = { objectiveId: 'demo:objective:light', state: 'practiced' };
const scienceFilter = { subjectId: 'demo:subject:science' } as const;

test('progress sends only the canonical authenticated GET with an optional single subject', async t => {
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    calls.push(path);
    assert.deepEqual([init.method, init.mode, init.redirect, init.cache, init.body],
      ['GET', 'same-origin', 'error', 'no-store', undefined]);
    assert.equal(new Headers(init.headers).get('x-myra-student-launch'), 'test-only');
    return Response.json(emptyProgress);
  });
  assert.deepEqual(await client.progress({}, lifetime), emptyProgress);
  await client.progress(scienceFilter, lifetime);
  for (const bad of [{ learnerId: 'x' }, { sessionId: 'x' }, { language: 'mr' }, { subjectId: ['x','y'] },
    { subjectId: 'demo:subject:a&subjectId=b' }, { subjectId: 'demo:subject:' + 'a'.repeat(121) }, { subjectId: null }])
    await assert.rejects(client.progress(bad as typeof scienceFilter, lifetime), { kind: 'local' });
  assert.deepEqual(calls, ['/api/education/v1/progress', '/api/education/v1/progress?subjectId=demo%3Asubject%3Ascience']);
});

test('progress strictly projects unique rows and public activity IDs including long identifiers', async t => {
  const long = (kind: string) => ('demo:' + kind + ':').padEnd(160, 'a');
  const goals = Array.from({ length: 256 }, (_, i) => ({ ...recorded, objectiveId: 'demo:objective:g' + i }));
  const good = { revision: Number.MAX_SAFE_INTEGER, objectives: [{ ...recorded, objectiveId: long('objective') }],
    unlockedActivityIds: [long('activity')] };
  let body: unknown = good;
  t.mock.method(globalThis, 'fetch', async () => Response.json(body));
  assert.deepEqual(await client.progress({}, lifetime), good);
  body = { ...emptyProgress, objectives: goals };
  assert.deepEqual(await client.progress({}, lifetime), body);
  for (const change of [{ revision: -1 }, { revision: 0.1 }, { revision: 2 ** 53 }, { revision: '0' },
    { revision: undefined }, { objectives: null }, { protectedAnswer: 'hidden' },
    { unlockedActivityIds: undefined }, { unlockedActivityIds: ['demo:activity:a','demo:activity:a'] },
    { unlockedActivityIds: ['demo:topic:t'] }, { objectives: [recorded,recorded] },
    { objectives: [...goals, recorded] }, ...[{ state: 'weak' }, { state: undefined }, { score: 7 },
      { objectiveId: long('objective') + 'x' }, { objectiveId: 'demo:topic:x' }, { objectiveId: 'demo:objective:a/b' }]
      .map(extra => ({ objectives: [{ ...recorded, ...extra }] }))]) {
    body = { ...emptyProgress, ...change };
    await assert.rejects(client.progress({}, lifetime), { kind: 'invalid' });
  }
});

for (const elapsed of [4999, 5000, 5001]) test('progress preparation at ' + elapsed + 'ms', async t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const timer = t.mock.method(globalThis, 'setTimeout');
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json(emptyProgress));
  const result = client.progress({ get subjectId() { now = elapsed; return scienceFilter.subjectId; } }, lifetime);
  if (elapsed === 4999) {
    assert.deepEqual(await result, emptyProgress);
    assert.equal(timer.mock.calls[0].arguments[1], 1);
  } else await assert.rejects(result, { kind: 'timeout' });
  assert.equal(request.mock.callCount(), elapsed < 5000 ? 1 : 0);
});

for (const stage of ['setup','body','validation','error','cancel','authority','lifetime','transport']) {
  test('continuous progress guard at ' + stage + ' without a timer callback', async t => {
    let now = 0;
    const caller = new AbortController();
    const connection = new AbortController();
    const active = createEducationClient('test-only', connection.signal);
    t.mock.method(performance, 'now', () => now);
    let live = true;
    t.mock.method(globalThis, 'setTimeout', () => {
      if (stage === 'setup') now = 5000;
      if (stage === 'cancel') caller.abort();
      if (stage === 'lifetime') connection.abort();
      if (stage === 'authority') live = false;
      return 42;
    });
    const cleared = t.mock.method(globalThis, 'clearTimeout', () => {});
    const request = t.mock.method(globalThis, 'fetch', async () => {
      if (stage === 'transport') { now += 1700; throw new TypeError(); }
      return { status: stage === 'error' ? 503 : 200, json: async () => {
        if (stage === 'body') now += 1700;
        if (stage === 'error') return { error: { get code() { now = 5000; return 'SERVICE_UNAVAILABLE'; } } };
        return { ...emptyProgress, get objectives() { if (stage === 'validation') now = 5000; return []; } };
      }};
    });
    await assert.rejects(active.progress({ get subjectId() { now = 3300; return scienceFilter.subjectId; } },
      caller.signal, () => live), { kind: ['cancel','authority','lifetime'].includes(stage) ? 'cancelled' : 'timeout' });
    assert.equal(request.mock.callCount(), ['setup','cancel','authority','lifetime'].includes(stage) ? 0 : 1);
    assert.equal(cleared.mock.callCount(), 1);
  });
}

test('progress distinguishes service, access, request, malformed and transport failures', async t => {
  let response: Response;
  t.mock.method(globalThis, 'fetch', async () => { if (!response) throw new TypeError(); return response; });
  await assert.rejects(client.progress({}, lifetime), { kind: 'network' });
  response = new Response('bad json');
  await assert.rejects(client.progress({}, lifetime), { kind: 'invalid' });
  for (const [status, code, kind] of [[401,'ACCESS_DENIED','launch'], [403,'ACCESS_DENIED','launch'],
    [403,'SERVICE_UNAVAILABLE','learner'], [400,'INVALID_REQUEST','request'], [404,'UNKNOWN_ID','missing'],
    [404,'NOT_FOUND','unavailable'], [503,'SERVICE_UNAVAILABLE','temporary'], [503,'OTHER','unavailable']] as const) {
    response = Response.json({ error: { code, message: 'Progress is unavailable.' } }, { status });
    await assert.rejects(client.progress({}, lifetime), { kind });
  }
});

test('progress timer aborts a live read and never accepts a late response', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let signal: AbortSignal;
  let finish: (response: Response) => void;
  t.mock.method(globalThis, 'fetch', (_url: string, init: RequestInit) => {
    signal = init.signal!;
    return new Promise<Response>(resolve => { finish = resolve; });
  });
  const pending = client.progress({}, lifetime);
  t.mock.timers.tick(5000);
  assert.ok(signal!.aborted);
  finish!(Response.json(emptyProgress));
  await assert.rejects(pending, { kind: 'timeout' });
});

function activityFixture() {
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
  const start = { sessionId: run.sessionId, activityId: lamp.activityId };
  const request: CompleteActivityRequest = { clientRequestId: crypto.randomUUID(), completion: 'complete',
    responses: [{ questionId: question.questionId, answer: { kind: 'text', text: '  प्रकाश  ' } }] };
  function complete(input = request, source = run, signal = lifetime) {
    const original = { body: JSON.stringify(input), runId: source.activityRunId, started: performance.now(), wallStart: Date.now() };
    return client.completeActivity(room, source, input, signal, () => true, original, false);
  }
  return { room, run, start, request, result, complete };
}

test('exact authenticated activity routes and bodies reject invalid outbound identities and fields', async t => {
  const { room, run, start, request, result, complete } = activityFixture();
  const transport = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const starting = url.endsWith('/start');
    assert.equal(url, '/api/education/v1/activities/' + (starting ? 'start' : run.activityRunId + '/complete'));
    assert.deepEqual([init.method, init.mode, init.cache, init.redirect], ['POST','same-origin','no-store','error']);
    const headers = new Headers(init.headers);
    assert.equal(headers.get('x-myra-student-launch'), 'test-only');
    assert.equal(headers.get('Content-Type'), 'application/json');
    assert.equal(init.body, JSON.stringify(starting ? start : request));
    return Response.json(starting ? run : result);
  });
  const open = (input: typeof start) => client.startActivity(room, input, lifetime, () => true);
  assert.deepEqual(await open(start), run);
  assert.deepEqual(await complete(), result);
  for (const change of [{ sessionId: 'session:other' }, { activityId: 'demo:activity:cards-practice' }, { extra: 1 }]) {
    await assert.rejects(open({ ...start, ...change } as typeof start), { kind: 'local' });
  }
  const item = request.responses[0];
  for (const change of [{ clientRequestId: 'x' }, { completion: 'abandoned' }, { score: 1 }, { responses: [] },
    { responses: [item,item] }, { responses: [{ ...item, questionIssueId: 'x' }] },
    { responses: [{ ...item, questionId: 'demo:question:foreign' }] },
    { responses: [{ ...item, answer: { kind: 'text', text: 'A', extra: 1 } }] },
    { responses: [{ ...item, answer: { kind: 'choice', optionId: 'a' } }] }]) {
    await assert.rejects(complete({ ...request, ...change } as CompleteActivityRequest), { kind: 'local' });
  }
  await assert.rejects(complete(request, { ...run, activityRunId: 'run:invalid' }), { kind: 'local' });
  assert.equal(transport.mock.callCount(), 2);
});

test('activity delivery and settlement fail closed on malformed or incoherent HTTP 200', async t => {
  const { room, run, start, result, request, complete } = activityFixture();
  let response: unknown;
  t.mock.method(globalThis, 'fetch', async () => Response.json(response));
  const q = run.questions[0];
  for (const change of [{ sessionId: 'session:other' }, { activityId: 'demo:activity:other' },
    { gameId: 'demo:game:cards-practice' }, { activityRunId: 'run:AAAAAAAA-0000-4000-8000-000000000001' },
    { state: 'completed' }, { renderer: '2d' }, { questions: [] }, { questions: [q,q] },
    { questions: [{ ...q, expected: 'hidden' }] }, { questions: [{ ...q, objectiveId: 'demo:objective:other' }] }]) {
    response = { ...run, ...change };
    await assert.rejects(client.startActivity(room, start, lifetime, () => true), { kind: 'malformed' });
  }
  for (const change of [{ activityRunId: 'run:other' }, { state: 'incomplete' }, { remainingQuestionIds: [q.questionId] },
    { progressRevision: -1 }, { progressRevision: 1.1 }, { score: { earned: 2, possible: 1 } },
    { score: { earned: -1, possible: 1 } }, { score: { earned: 1, possible: 2 } },
    { score: { ...result.score, extra: 1 } }, { feedback: ' ' }, { feedback: 'a'.repeat(501) }, { correct: true }]) {
    response = { ...result, ...change };
    await assert.rejects(complete(), { kind: 'malformed' });
  }
  response = { ...result, score: undefined, feedback: 'a'.repeat(500) };
  assert.equal((await complete()).score, undefined);
  const partial = { ...request, completion: 'incomplete' as const, responses: [] };
  const ended = { ...result, state: 'incomplete', remainingQuestionIds: [q.questionId] };
  response = ended;
  await assert.rejects(complete(partial), { kind: 'malformed' });
  for (const remainingQuestionIds of [[], [q.questionId,q.questionId], ['demo:question:other']]) {
    response = { ...ended, score: undefined, remainingQuestionIds };
    await assert.rejects(complete(partial), { kind: 'malformed' });
  }
  response = { ...ended, score: undefined };
  assert.equal((await complete(partial)).state, 'incomplete');
});

test('activity errors distinguish ambiguous responses, run authority, definition failures and abort', async t => {
  const { complete, request, run } = activityFixture();
  const caller = new AbortController();
  let reply: () => unknown;
  t.mock.method(globalThis, 'fetch', async () => reply());
  for (const [status, code, kind] of [[422,'CONTENT_UNAVAILABLE','malformed'], [503,'CONTENT_UNAVAILABLE','definition'],
    [503,'SERVICE_UNAVAILABLE','service'], [409,'ACTIVITY_ALREADY_COMPLETED','completed'], [409,'BUSY','busy'],
    [404,'UNKNOWN_ID','missing'], [409,'SESSION_NOT_ACTIVE','inactive'], [401,'ACCESS_DENIED','access'],
    [415,'INVALID_REQUEST','media'], [413,'INVALID_REQUEST','size'], [409,'IDEMPOTENCY_CONFLICT','conflict']] as const) {
    reply = () => Response.json({ error: { code, message: 'Unavailable.' } }, { status });
    await assert.rejects(complete(), { kind });
  }
  reply = () => ({ status: 200, json: async () => { caller.abort(); throw new TypeError(); } });
  await assert.rejects(complete(request, run, caller.signal), { kind: 'cancelled' });
});

test('received activity bodies cannot turn validation failures into transport loss or late clarification', async t => {
  const { complete, run, request } = activityFixture();
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const caller = new AbortController();
  let status = 200;
  const calls = t.mock.method(globalThis, 'fetch', async () => ({ status, json: async () => {
    if (status === 200) return { get activityRunId() { throw new TypeError(); } };
    return { error: { code: 'CONTENT_UNAVAILABLE', get message() {
      now = 12000;
      return 'Activity answer could not be graded. Please clarify and retry.';
    } } };
  } }));
  await assert.rejects(complete(), { kind: 'malformed' });
  status = 422;
  await assert.rejects(complete(), { kind: 'timeout' });
  caller.abort();
  await assert.rejects(complete(request, run, caller.signal), { kind: 'cancelled' });
  assert.equal(calls.mock.callCount(), 2);
});

const speechInput = { turnId: 'turn:00000000-0000-4000-8000-000000000002' } as const;
function speech(caller = lifetime, current = () => true, api = client) {
  return api.speech(teachingSession.sessionId, speechInput, caller, current);
}
function syntheticWave(length = 46) {
  const bytes = new Uint8Array(length);
  bytes.set(Buffer.from('524946460000000057415645666d742010000000010001002256000044ac0000020010006461746100000000', 'hex'));
  const view = new DataView(bytes.buffer);
  view.setUint32(4, length - 8, true);
  view.setUint32(40, length - 44, true);
  return bytes;
}
const waveHeaders = { 'Content-Type': 'audio/wav', 'Content-Language': 'en-US', 'Cache-Control': 'no-store' };
const waveResponse = () => new Response(syntheticWave(), { headers: waveHeaders });

test('speech sends the exact authenticated turn request once and returns validated bytes', async t => {
  const transport = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, '/api/education/v1/sessions/' + teachingSession.sessionId + '/voice/speech');
    assert.equal(init.method, 'POST');
    assert.equal(init.mode, 'same-origin');
    assert.equal(init.redirect, 'error');
    assert.equal(init.cache, 'no-store');
    assert.deepEqual(init.headers, { 'Content-Type': 'application/json', 'x-myra-student-launch': 'test-only' });
    assert.equal(init.body, JSON.stringify(speechInput));
    return waveResponse();
  });
  assert.equal(transport.mock.callCount(), 0);
  assert.deepEqual(await speech(), syntheticWave());
  assert.equal(transport.mock.callCount(), 1);
});

test('speech rejects invalid session, turn and extra request fields before dispatch', async t => {
  const transport = t.mock.method(globalThis, 'fetch', async () => waveResponse());
  for (const id of ['session:bad', teachingSession.sessionId + '/speech', 'turn:bad', 'session:00000000-0000-4000-0000-000000000001']) {
    await assert.rejects(client.speech(id as typeof teachingSession.sessionId, speechInput, lifetime, () => true), { kind: 'invalid' });
  }
  for (const input of [null, {}, { turnId: 'turn:bad' }, { turnId: teachingSession.sessionId },
    { turnId: speechInput.turnId + '?x' }, { ...speechInput, text: 'arbitrary' }, { ...speechInput, language: 'mr' }]) {
    await assert.rejects(client.speech(teachingSession.sessionId, input as typeof speechInput, lifetime, () => true), { kind: 'invalid' });
  }
  assert.equal(transport.mock.callCount(), 0);
});

test('speech rejects an otherwise valid WAV without Cache-Control', async t => {
  const response = waveResponse();
  response.headers.delete('Cache-Control');
  t.mock.method(globalThis, 'fetch', async () => response);
  await assert.rejects(speech(), { kind: 'media' });
});

test('speech rejects no-store inside quoted field names', async t => {
  const response = waveResponse();
  response.headers.set('Cache-Control', 'no-cache="X-One, no-store, X-Two"');
  t.mock.method(globalThis, 'fetch', async () => response);
  await assert.rejects(speech(), { kind: 'media' });
});

test('speech accepts mixed-case no-store with surrounding whitespace', async t => {
  const response = waveResponse();
  response.headers.set('Cache-Control', '  No-StOrE  ');
  t.mock.method(globalThis, 'fetch', async () => response);
  assert.deepEqual(await speech(), syntheticWave());
});

test('speech rejects incorrect status, MIME, encoding, metadata and malformed audio', async t => {
  const queue = ['text/html', 'application/json', 'application/octet-stream', 'audio/mp3', 'audio/wav; charset=utf-8', '']
    .map(type => new Response(syntheticWave(), { headers: { 'Content-Type': type } }));
  for (const [name, value] of [['Content-Encoding','gzip'], ['Content-Range','bytes 0-45/60'], ['Content-Language','mr'],
    ['Cache-Control','public, max-age=60'], ['Cache-Control','private'], ['Cache-Control','public, no-store'],
    ['Cache-Control','x-no-store'], ['Cache-Control','no-store, no-cache="X-One, X-Two"'],
    ['Content-Length','-1'], ['Content-Length','45'], ['Content-Length','47'], ['Content-Length','4e1']]) {
    queue.push(new Response(syntheticWave(), { headers: { ...waveHeaders, [name]: value } }));
  }
  queue.push(new Response(syntheticWave(), { headers: { 'Content-Type': 'audio/wav' } }));
  queue.push(new Response(null, { headers: waveHeaders }), new Response('invalid', { headers: waveHeaders }));
  t.mock.method(globalThis, 'fetch', async () => queue.shift() ?? new Response(syntheticWave(), { status: 206, headers: waveHeaders }));
  while (queue.length) await assert.rejects(speech(), { kind: 'media' });
  await assert.rejects(speech(), { kind: 'unexpected' });
});

test('speech accepts exactly 2 MiB with and without a length header through split reads', async t => {
  const bytes = syntheticWave(2097152);
  let declared = false;
  t.mock.method(globalThis, 'fetch', async () => {
    const headers = new Headers(waveHeaders);
    if (declared) headers.set('Content-Length', String(bytes.length));
    return new Response(new ReadableStream({ start(c) {
      c.enqueue(bytes.subarray(0, 13)); c.enqueue(bytes.subarray(13)); c.close();
    } }), { headers });
  });
  assert.deepEqual(await speech(), bytes);
  declared = true;
  assert.deepEqual(await speech(), bytes);
});

for (const length of [undefined, '2097152', '2097153']) {
  test('speech cancels oversized stream at maximum plus one, declared ' + length, async t => {
    let reads = 0;
    let cancelled = false;
    const headers = new Headers(waveHeaders);
    if (length) headers.set('Content-Length', length);
    const stream = new ReadableStream({ pull(c) {
      c.enqueue(++reads === 1 ? syntheticWave(2097152) : new Uint8Array(1));
    }, cancel() { cancelled = true; } }, { highWaterMark: 0 });
    t.mock.method(globalThis, 'fetch', async () => new Response(stream, { headers }));
    await assert.rejects(speech(), { kind: 'media' });
    assert.equal(reads, length === '2097153' ? 0 : 2);
    assert.ok(cancelled);
  });
}

test('speech exposes only bounded public error categories and never retries lost responses', async t => {
  let response: Response | undefined;
  const transport = t.mock.method(globalThis, 'fetch', async () => {
    if (!response) throw new TypeError('secret transport detail');
    return response;
  });
  const cases = [[400,'INVALID_REQUEST','invalid'], [401,'ACCESS_DENIED','access'], [403,'SERVICE_UNAVAILABLE','access'],
    [409,'SESSION_NOT_ACTIVE','inactive'], [409,'BUSY','busy'], [503,'CONTENT_UNAVAILABLE','content'],
    [503,'SERVICE_UNAVAILABLE','service'], [504,'TIMEOUT','timeout'], [400,'TIMEOUT','unexpected']] as const;
  for (const [status, code, kind] of cases) {
    response = Response.json({ error: { code, message: 'secret diagnostics' } }, { status });
    await assert.rejects(speech(), { kind, message: kind });
  }
  for (const raw of ['{', ' '.repeat(4097), '{"error":{"code":"BUSY","message":"secret","internal":1}}']) {
    response = new Response(raw, { status: 409, headers: { 'Content-Type': 'application/json' } });
    await assert.rejects(speech(), { kind: 'unexpected', message: 'unexpected' });
  }
  response = undefined;
  await assert.rejects(speech(), { kind: 'transport', message: 'transport' });
  assert.equal(transport.mock.callCount(), cases.length + 4);
});

for (const stage of ['prepare', 'dispatch', 'headers', 'body', 'validate', 'wall']) {
  for (const elapsed of [24999, 25000, 25001]) {
    test('speech absolute deadline during ' + stage + ' at ' + elapsed, async t => {
      let now = 0;
      let wall = 0;
      const response = waveResponse();
      t.mock.method(performance, 'now', () => now);
      t.mock.method(Date, 'now', () => wall);
      const input = { get turnId() {
        now = stage === 'prepare' ? elapsed : 5000;
        return speechInput.turnId;
      } };
      const schedule = globalThis.setTimeout;
      let delay: number | undefined;
      t.mock.method(globalThis, 'setTimeout', (fn: () => void, ms: number) => {
        delay = ms;
        if (stage === 'dispatch') now = elapsed;
        return schedule(fn, ms);
      });
      if (stage === 'validate') {
        const read = DataView.prototype.getUint32;
        t.mock.method(DataView.prototype, 'getUint32', function(this: DataView, i: number, little?: boolean) {
          if (i === 40) now = elapsed;
          return read.call(this, i, little);
        });
      }
      const transport = t.mock.method(globalThis, 'fetch', async () => {
        if (stage === 'headers') now = elapsed;
        if (stage === 'wall') wall = elapsed;
        if (stage === 'body') return new Response(new ReadableStream({ pull(c) {
          now = elapsed;
          c.enqueue(syntheticWave()); c.close();
        } }, { highWaterMark: 0 }), { headers: waveHeaders });
        return response;
      });
      const request = client.speech(teachingSession.sessionId, input, lifetime, () => true);
      if (elapsed < 25000) assert.deepEqual(await request, syntheticWave());
      else await assert.rejects(request, { kind: 'timeout' });
      const stopped = (stage === 'prepare' || stage === 'dispatch') && elapsed >= 25000;
      assert.equal(transport.mock.callCount(), stopped ? 0 : 1);
      if (stage !== 'prepare' || !stopped) assert.equal(delay, stage === 'prepare' ? 1 : 20000);
    });
  }
}

test('speech prevents cancelled and obsolete dispatch and rejects late successful headers', async t => {
  const caller = new AbortController();
  caller.abort();
  let active = true;
  const transport = t.mock.method(globalThis, 'fetch', async () => {
    active = false;
    return waveResponse();
  });
  await assert.rejects(speech(caller.signal), { kind: 'cancelled' });
  await assert.rejects(speech(lifetime, () => false), { kind: 'cancelled' });
  assert.equal(transport.mock.callCount(), 0);
  await assert.rejects(speech(lifetime, () => active), { kind: 'cancelled' });
  assert.equal(transport.mock.callCount(), 1);
});

for (const stage of ['caller', 'dispose', 'deadline', 'obsolete']) {
  test('speech cancels pending body consumption on ' + stage, async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    t.mock.method(performance, 'now', () => 0);
    t.mock.method(Date, 'now', () => 0);
    const caller = new AbortController();
    const context = new AbortController();
    let current = true;
    let cancelled = false;
    let started!: () => void;
    const reading = new Promise<void>(resolve => { started = resolve; });
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({ pull(c) { controller = c; started(); },
      cancel() { cancelled = true; } }, { highWaterMark: 0 });
    t.mock.method(globalThis, 'fetch', async () => new Response(stream, { headers: waveHeaders }));
    const request = speech(caller.signal, () => current, createEducationClient('test-only', context.signal));
    await reading;
    if (stage === 'deadline') t.mock.timers.tick(25000);
    if (stage === 'caller') caller.abort();
    if (stage === 'dispose') context.abort();
    if (stage === 'obsolete') { current = false; controller.enqueue(syntheticWave()); }
    await assert.rejects(request, { kind: stage === 'deadline' ? 'timeout' : 'cancelled' });
    assert.ok(cancelled);
  });
}

test('speech aborts in-flight fetch without exposing cancellation details', async t => {
  const caller = new AbortController();
  t.mock.method(globalThis, 'fetch', (_url: string, init: RequestInit) => new Promise<Response>((_, reject) => {
    init.signal!.addEventListener('abort', () => reject(init.signal!.reason), { once: true });
  }));
  const pending = speech(caller.signal);
  caller.abort(new Error('private'));
  await assert.rejects(pending, { kind: 'cancelled', message: 'cancelled' });
});

test('speech discards a valid wave when ownership changes during validation', async t => {
  let current = true;
  const response = waveResponse();
  t.mock.method(globalThis, 'fetch', async () => response);
  const read = DataView.prototype.getUint32;
  t.mock.method(DataView.prototype, 'getUint32', function(this: DataView, offset: number, little?: boolean) {
    if (offset === 40) current = false;
    return read.call(this, offset, little);
  });
  await assert.rejects(speech(lifetime, () => current), { kind: 'cancelled' });
});

test('speech cancels a streamed error as soon as the public envelope cap is exceeded', async t => {
  let cancelled = false;
  const body = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(4096)); c.enqueue(new Uint8Array(1)); },
    cancel() { cancelled = true; } });
  t.mock.method(globalThis, 'fetch', async () => new Response(body, {
    status: 503, headers: { 'Content-Type': 'application/json' },
  }));
  await assert.rejects(speech(), { kind: 'unexpected' });
  assert.ok(cancelled);
});
