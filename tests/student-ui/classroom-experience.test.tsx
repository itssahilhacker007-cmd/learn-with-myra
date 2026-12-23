import React from 'react';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup as render } from 'react-dom/server';
import { LessonMedia, scheduleSecondStep } from '../../src/student/classroom/presentation/LessonMedia';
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
