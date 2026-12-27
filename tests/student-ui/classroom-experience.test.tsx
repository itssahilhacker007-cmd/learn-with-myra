import React from 'react';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup as render } from 'react-dom/server';
import { LessonMedia, scheduleSecondStep, ShadowDiagram, shadowStep } from '../../src/student/classroom/presentation/LessonMedia';
import { VoicePresentation, outputStatus } from '../../src/student/classroom/presentation/VoicePresentation';
import { TeacherCharacter } from '../../src/student/classroom/presentation/TeacherCharacter';
import { sampleLesson } from '../../src/student/classroom/presentation/presentationContent';

test('unavailable resources never become URLs or active controls', () => {
  const lesson = { ...sampleLesson, illustration: 'https://invalid.example' as never };
  const html = render(<>
    <LessonMedia lesson={lesson} lang="en"/>
    <LessonMedia lesson={sampleLesson} lang="mr" kind="video"/>
    <LessonMedia lesson={sampleLesson} lang="en" pending/>
    <VoicePresentation lang="en"/>
    <TeacherCharacter lang="mr" presentation="protected" artwork="sample"/>
  </>);
  assert.match(html,/Illustration unavailable.*व्हिडिओ उपलब्ध नाही.*Getting the board ready/s);
  assert.match(html,/disabled.*Not listening.*मार्गदर्शन थांबवले/s);
  assert.doesNotMatch(html,/https:|src=|<video|<audio|<img|Sample teacher illustration/);
  assert.equal(render(<TeacherCharacter lang="en" presentation="hidden"/>),'');
});

test('speaking and cancellation require matching active playback', () => {
  const playing = { phase: 'playing' as const, turn: 'current' };
  assert.equal(outputStatus(playing,'old').active,false);
  assert.equal(outputStatus({...playing,disabled:true},'current').active,false);
  assert.match(outputStatus(playing,'current').label.en,/speaking/);
  for (const phase of ['requesting','decoding'] as const) {
    const state = outputStatus({ ...playing, phase }, 'current');
    assert.equal(state.active,true);
    assert.doesNotMatch(state.label.en,/speaking/);
  }
  for (const phase of ['disposed','failed','ready','unavailable'] as const) {
    assert.equal(outputStatus({ ...playing, phase }, 'current').active,false);
  }
});

// Retain the actual button callbacks across commits, sharing the mounted ref.
function voiceFixture(t: import('node:test').TestContext) {
  const playing = Object.freeze({ phase: 'playing' as const, turn: 'current' });
  const current = { current: null };
  let setup: () => () => void;
  let cleanup: (() => void) | undefined;
  t.mock.method(React, 'useRef', () => current);
  t.mock.method(React, 'useSyncExternalStore', (_subscribe: unknown, read: () => unknown) => read());
  let memo: { deps: readonly unknown[]; value: unknown } | undefined;
  t.mock.method(React, 'useMemo', (create: () => unknown, deps: readonly unknown[]) => {
    if (!memo || deps.some((dep, i) => !Object.is(dep, memo!.deps[i]))) {
      memo = { deps, value: create() };
    }
    return memo.value;
  });
  t.mock.method(React, 'useLayoutEffect', (effect: typeof setup) => { setup = effect; });

  function owner() {
    const output = {
      state: playing,
      snapshot: () => output.state,
      subscribe: () => () => {},
      stop: t.mock.fn(),
    };
    return output;
  }
  function commit(output: ReturnType<typeof owner>, turn = 'current') {
    const view = VoicePresentation({ lang: 'en', output, turn });
    const children = React.Children.toArray(view.props.children);
    const button = children.find(child => React.isValidElement(child) && child.type === 'button');
    assert.ok(React.isValidElement<{ onClick: () => void; disabled: boolean }>(button));
    assert.equal(button.props.disabled, turn !== output.state.turn);
    cleanup?.();
    cleanup = setup();
    return button.props.onClick;
  }
  return { owner, commit, unmount: () => cleanup?.() };
}

test('FCR-F01 R01 matching active presentation can stop playback', t => {
  const { owner, commit } = voiceFixture(t);
  const output = owner();
  commit(output)();
  assert.equal(output.stop.mock.callCount(), 1);
});

test('FCR-F01 R02 turn replacement revokes cancellation with unchanged playback', t => {
  const { owner, commit } = voiceFixture(t);
  const output = owner();
  const stale = commit(output);
  const disabled = commit(output, 'other');
  stale();
  disabled();
  assert.equal(output.stop.mock.callCount(), 0);
});

test('FCR-F01 R03 shared snapshot cannot transfer cancellation across owners', t => {
  const { owner, commit } = voiceFixture(t);
  const first = owner(), second = owner();
  const stale = commit(first);
  commit(second);
  stale();
  assert.equal(first.stop.mock.callCount(), 0);
  assert.equal(second.stop.mock.callCount(), 0);
});

test('FCR-F01 R04 snapshot replacement blocks cancellation before and after commit', t => {
  const { owner, commit } = voiceFixture(t);
  const output = owner();
  const stale = commit(output);
  output.state = { ...output.state };
  stale();
  commit(output);
  stale();
  assert.equal(output.stop.mock.callCount(), 0);
});

test('FCR-F01 R05 cancellation is single-use and unmount revokes pending callbacks', t => {
  const { owner, commit, unmount } = voiceFixture(t);
  const output = owner();
  const cancel = commit(output);
  cancel();
  cancel();
  assert.equal(output.stop.mock.callCount(), 1);
  output.state = { ...output.state };
  const pending = commit(output);
  unmount();
  pending();
  assert.equal(output.stop.mock.callCount(), 1);
});

test('FCR-F01 R06 returning to identical values grants only fresh cancellation', t => {
  const { owner, commit } = voiceFixture(t);
  const output = owner();
  const stale = commit(output);
  commit(output, 'other');
  const fresh = commit(output);
  stale();
  assert.equal(output.stop.mock.callCount(), 0);
  fresh();
  assert.equal(output.stop.mock.callCount(), 1);
});

test('interruption, replacement and replay retire timers and listeners', () => {
  let fire: () => void;
  const page = Object.assign(new EventTarget(), { hidden: false });
  let advanced = 0, stopped = 0, cleared = 0;
  Object.assign(globalThis, { document: page, window: {
    setTimeout(callback: () => void) { fire = callback; return 1; },
    clearTimeout() { cleared++; },
  } });
  try {
    const start = () => scheduleSecondStep(() => advanced++, () => stopped++);
    const retire = start();
    const stale = fire!;
    retire();
    start();
    stale();
    page.hidden = true;
    page.dispatchEvent(new Event('visibilitychange'));
    fire!();
    assert.deepEqual([advanced,stopped,cleared],[0,1,2]);
    page.hidden = false;
    start();
    fire!();
    fire!();
    assert.deepEqual([advanced,stopped,cleared],[1,1,3]);
  } finally {
    Reflect.deleteProperty(globalThis,'window');
    Reflect.deleteProperty(globalThis,'document');
  }
});

const startFrame = { stage:0, remaining:4000, deadline:0 };

test('shadow controls stop at boundaries, toggle the block and replay only on request', () => {
  const step = shadowStep;
  assert.equal(step(startFrame,'previous',0),startFrame);
  const blocked = step(startFrame,'toggle',0);
  assert.equal(blocked.stage,1);
  assert.deepEqual(step(blocked,'toggle',0),startFrame);
  const end = step(blocked,'next',0);
  assert.equal(end.stage,2);
  assert.equal(step(end,'next',0),end);
  assert.deepEqual(step(end,'previous',0),blocked);
  const replay = step(end,'play',100);
  assert.equal(replay.stage,0);
  assert.equal(step(replay,'play',101),replay);
  const middle = step(replay,'elapsed',4100);
  assert.equal(middle.stage,1);
  assert.deepEqual(step(middle,'elapsed',8100),end);
  assert.equal(step(end,'elapsed',12100),end);
});

test('shadow pause retains the remaining time and reset ignores expired events', () => {
  const playing = shadowStep(startFrame,'play',500);
  const paused = shadowStep(playing,'pause',1500);
  assert.equal(paused.remaining,3000);
  assert.equal(shadowStep(paused,'elapsed',4500),paused);
  const resumed = shadowStep(paused,'play',9000);
  assert.equal(resumed.deadline,12000);
  const reset = shadowStep(resumed,'reset',9500);
  assert.deepEqual(reset,startFrame);
  assert.equal(shadowStep(reset,'elapsed',12000),reset);
  assert.equal(shadowStep(resumed,'next',9500).deadline,0);
});

test('shadow captions translate the same paused geometry without changing playback', () => {
  const frame = {stage:1, remaining:2500, deadline:0};
  const en = render(<ShadowDiagram lang="en" frame={frame}/>);
  const mr = render(<ShadowDiagram lang="mr" frame={frame}/>);
  assert.match(en,/Step 2 \/ 3.*opaque block/);
  assert.match(mr,/टप्पा 2 \/ 3.*अपारदर्शक ठोकळा/);
  for (const html of [en,mr]) {
    assert.match(html,/data-rays="paused"/);
    assert.match(html,/M50 84H190/);
    assert.match(html,/M350 39V129/);
  }
  const idle = render(<LessonMedia lesson={sampleLesson} lang="mr"/>);
  assert.match(idle,/मान्यता प्रलंबित.*data-rays="still".*सुरू करा.*मागील टप्पा.*पुढील टप्पा.*तिन्ही टप्पे/s);
});
