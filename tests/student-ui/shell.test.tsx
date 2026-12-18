import React from 'react';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { observeStudentConnection } from '../../src/student/api/studentConnection';
import { createCatalogPlaybackGuard, navigateStudent, RetainedScreen, StudentApp } from '../../src/student/StudentApp';

const html = renderToStaticMarkup(<StudentApp />);
test('the shell uses the student document main and names its navigation', () => {
  const entry = readFileSync(new URL('../../student.html', import.meta.url), 'utf8');
  assert.equal((entry + html).match(/<main\b/g)?.length, 1);
  assert.match(html, /<nav aria-label="Student navigation"/);
  assert.match(html, /aria-current="page"[^>]*>[\s\S]*?Home/);
  assert.equal((html.match(/ disabled=""/g) ?? []).length, 5);
  assert.match(html, /role="status">Connecting to the student backend/);
});
test('Home labels synthetic material and the language preview', () => {
  for (const copy of ['Learn with MYRA', 'Welcome to your learning space', 'Subject previews', 'Science', 'History',
    'Internal synthetic development', 'Synthetic teacher placeholder', 'Coming later']) assert.ok(html.includes(copy), copy);
  assert.match(html, /role="img" aria-label="Temporary illustration of MISS. MYRA/);
  assert.match(html, /lang="mr">शिकूया एकत्र/);
  assert.doesNotMatch(html, /\d+%|streak|points earned|chapters completed/i);
});

for (const ending of ['timeout', 'unmount'] as const) {
  test(`a stalled connection aborts on ${ending} after consuming one bootstrap`, async t => {
    const events = new EventTarget();
    let deadline: (() => void) | undefined;
    const host = Object.assign(events, {
      __MYRA_STUDENT_BOOTSTRAP__: { capability: 'unit-test-only' },
      setTimeout(callback: () => void, delay: number) {
        assert.equal(delay, 5000);
        deadline = callback;
        return 1;
      },
      clearTimeout() { deadline = undefined; },
    });
    Object.defineProperty(globalThis, 'window', { configurable: true, value: host });
    t.after(() => { Reflect.deleteProperty(globalThis, 'window'); });
    let signal: AbortSignal | null | undefined;
    const request = t.mock.method(globalThis, 'fetch', (_url: string, init: RequestInit) => {
      signal = init.signal;
      assert.equal(init.cache, 'no-store');
      return new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    });
    const states: string[] = [];
    const cleanup = observeStudentConnection(state => states.push(state));
    assert.equal(host.__MYRA_STUDENT_BOOTSTRAP__, undefined);
    events.dispatchEvent(new Event('myra-student-ready'));
    assert.equal(request.mock.callCount(), 1);
    if (ending === 'timeout') deadline!();
    cleanup();
    await Promise.resolve();
    assert.equal(signal?.aborted, true);
    assert.equal(deadline, undefined);
    assert.deepEqual(states, ending === 'timeout' ? ['unavailable'] : []);
  });
}

for (const outcome of ['success', 'timeout'] as const) {
  test(`delayed bootstrap restores connecting until ${outcome}`, async t => {
    let deadline: (() => void) | undefined;
    const host = Object.assign(new EventTarget(), {
      __MYRA_STUDENT_BOOTSTRAP__: undefined as Window['__MYRA_STUDENT_BOOTSTRAP__'],
      setTimeout(callback: () => void, delay: number) {
        assert.equal(delay, 5000);
        deadline = callback;
        return 1;
      },
      clearTimeout() { deadline = undefined; },
    });
    Object.defineProperty(globalThis, 'window', { configurable: true, value: host });
    t.after(() => { Reflect.deleteProperty(globalThis, 'window'); });
    const states: string[] = [];
    let resolveRequest!: (response: Response) => void;
    let signal: AbortSignal | null | undefined;
    const request = t.mock.method(globalThis, 'fetch', (url: string, init: RequestInit) => {
      assert.equal(url, '/api/education/internal/smoke');
      assert.equal(init.cache, 'no-store');
      assert.ok(new Headers(init.headers).get('x-myra-student-launch') === 'unit-test-only');
      signal = init.signal;
      return new Promise<Response>(resolve => { resolveRequest = resolve; });
    });
    const cleanup = observeStudentConnection(state => states.push(state));
    assert.equal(request.mock.callCount(), 0);
    assert.ok(deadline);
    deadline();
    assert.deepEqual(states, ['unavailable']);
    host.__MYRA_STUDENT_BOOTSTRAP__ = { capability: 'unit-test-only' };
    host.dispatchEvent(new Event('myra-student-ready'));
    host.dispatchEvent(new Event('myra-student-ready'));
    assert.equal(request.mock.callCount(), 1);
    assert.equal(Object.hasOwn(host, '__MYRA_STUDENT_BOOTSTRAP__'), false);
    assert.deepEqual(states, ['unavailable', 'connecting']);
    if (outcome === 'timeout') {
      deadline();
      assert.equal(signal?.aborted, true);
      assert.equal(states.at(-1), 'unavailable');
    }
    resolveRequest(Response.json({ status: 'ok', fixture: 'synthetic' }));
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.deepEqual(states, ['unavailable', 'connecting', outcome === 'success' ? 'connected' : 'unavailable']);
    assert.equal(deadline, undefined);
    cleanup();
    host.dispatchEvent(new Event('myra-student-ready'));
    assert.equal(request.mock.callCount(), 1);
  });
}

test('the initial shell leaves progress disabled and renders no dashboard', () => {
  assert.match(html, /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>)[\s\S])*My Progress/);
  assert.doesNotMatch(html, /progress-title|Loading your learning record/);
});

test('retained learning screens render only the selected visited screen and stay silent on dashboard entry', t => {
  const request = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected transport'); });
  const visited = { Classroom: true, Practice: true, Activities: true };
  const screens = ['Classroom', 'Practice', 'Activities'] as const;
  function render(page: typeof screens[number] | 'My Progress') {
    return screens.map(screen => renderToStaticMarkup(
      <RetainedScreen screen={screen} visited={visited} sessionId="synthetic" page={page}>
        <section>{screen}</section>
      </RetainedScreen>)).join('');
  }
  for (const page of screens) assert.equal(render(page), '<section>' + page + '</section>');
  assert.equal(render('My Progress'), '');
  visited.Activities = false;
  assert.equal(render('Activities'), '');
  assert.equal(request.mock.callCount(), 0);
});

test('accepted navigation cancels speech before dashboard retrieval and unavailable destinations do nothing', () => {
  const events: string[] = [];
  const speech = { setVisible: (visible: boolean) => events.push(visible ? 'show' : 'hide') };
  const progress = { open: () => { events.push('get'); return undefined; } };
  for (const target of ['Settings','Activities','Practice','My Progress'] as const) {
    assert.equal(navigateStudent(target, false, false, undefined, speech), false);
  }
  assert.ok(navigateStudent('Classroom', true, true, progress, speech));
  assert.deepEqual(events, []);
  for (const target of ['Home','Subjects','Practice','Activities','My Progress'] as const) {
    events.length = 0;
    assert.ok(navigateStudent(target, true, true, progress, speech));
    assert.deepEqual(events, target === 'My Progress' ? ['hide','get'] : ['hide']);
  }
});

test('Back to topic preserves the selected catalog page through guarded navigation', () => {
  const source = readFileSync(new URL('../../src/student/StudentApp.tsx', import.meta.url), 'utf8');
  assert.ok(source.includes("back={() => go('Subjects', session.context.page)}"));
  assert.ok(source.includes("if (!navigateStudent(target, established, activities, progress, playback.current)) return;"));
  assert.ok(!source.includes("setPage('Subjects')"));
});

test('catalog guard belongs to one connection and ignores disposed callbacks', () => {
  const app = readFileSync(new URL('../../src/student/StudentApp.tsx', import.meta.url), 'utf8');
  assert.ok(app.includes('onAccessLost={connection.catalogGuard?.onAccessLost}'));
  assert.ok(app.includes('connection.catalogGuard?.attach(speech)'));
  const old = createCatalogPlaybackGuard();
  let losses = 0;
  const speech = { accessLost() { losses++; } };
  old.attach(speech);
  old.dispose();
  const current = createCatalogPlaybackGuard();
  old.onAccessLost();
  assert.equal(losses, 0);
  current.onAccessLost();
  const detach = current.attach(speech);
  assert.equal(losses, 1);
  detach();
  current.attach(speech);
  assert.equal(losses, 2);
  current.dispose();
});
