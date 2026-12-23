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
