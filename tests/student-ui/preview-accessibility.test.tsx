import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup as render } from 'react-dom/server';
import { focusDestination, StudentDashboard } from '../../src/student/learning/StudentDashboard';
import { ExamPreparation } from '../../src/student/learning/ExamPreparation';
import { RevisionCentre } from '../../src/student/learning/Study';
import { first } from '../../src/student/learning/topics';
import { ProgressPresentation } from '../../src/student/learning/ProgressPresentation';
import { ClassroomPresentation } from '../../src/student/classroom/presentation/ClassroomPresentation';
import { ShadowDiagram } from '../../src/student/classroom/presentation/LessonMedia';
import { sampleLesson } from '../../src/student/classroom/presentation/presentationContent';

test('return focus prefers enabled destination, then heading, then mounted landmark', () => {
  const calls: string[] = [];
  const target = (name: string) => ({ focus: () => calls.push(name) });
  const nodes = new Map([
    ['[data-page="revision"]:not(:disabled)',target('revision')],
    ['[data-heading]',target('title')],
  ]);
  const root = {...target('main'),querySelector:(selector: string) => nodes.get(selector)} as unknown as HTMLElement;
  focusDestination(root,'revision');
  focusDestination(root,'practice');
  nodes.clear();
  focusDestination(root);
  focusDestination(null);
  assert.deepEqual(calls,['revision','title','main']);
});

test('localized dashboard links and classroom heading provide destination context', () => {
  const home = render(<StudentDashboard initialLanguage="mr"/>);
  assert.match(home,/aria-label="विज्ञान · उजळणी केंद्र/);
  const board = render(<ClassroomPresentation lesson={sampleLesson} condition="ready" initialLanguage="mr"/>);
  assert.match(board,/<h1 [^>]*tabindex="-1" data-heading=""/i);
  assert.match(board,/aria-disabled="true"[^>]*>मागील टप्पा/);
  assert.match(board,/<aside .*मिस मायरा/s);
});

test('practice and revision identify material, question prompt and unavailable state', () => {
  const props = { lang:'mr' as const, availability:'ready' as const, selection:first, change:()=>{} };
  const exam = render(<ExamPreparation {...props}/>);
  const id = exam.match(/<h2 [^>]*aria-describedby="([^"]+)"/)?.[1];
  assert.ok(id && exam.includes('<legend id="'+id+'">'));
  assert.match(exam,/aria-disabled="true">मागील/);
  assert.match(render(<RevisionCentre {...props}/>),/role="group" aria-label="अभ्यासाचे साहित्य निवडा"/);
  assert.match(render(<ExamPreparation {...props} availability="loading"/>),/role="status" lang="mr"/);
});

test('loading progress describes the indicator and paused diagrams announce playback status', () => {
  const html = render(<ProgressPresentation lang="en" owner={{
    snapshot:()=>({status:'loading',subjects:[]}),subscribe:()=>()=>{},
  }}/>);
  const id = html.match(/<p id="([^"]+)" role="status"/)?.[1];
  assert.ok(id && html.includes('aria-describedby="'+id+'"'));
  for (const lang of ['mr','en'] as const) {
    const diagram = render(<ShadowDiagram lang={lang} frame={{stage:1,deadline:0,remaining:1300}}/>);
    assert.match(diagram,lang === 'mr' ? /aria-live="polite".*थांबवले/s : /aria-live="polite".*Paused/s);
  }
});
