import React from 'react';
import { renderToStaticMarkup as render } from 'react-dom/server';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StudentDashboard } from '../../src/student/learning/StudentDashboard';
import { RevisionCentre } from '../../src/student/learning/Study';
import { ExamPreparation, updateDraft } from '../../src/student/learning/ExamPreparation';
import { ProgressPresentation } from '../../src/student/learning/ProgressPresentation';
import { first, material, select, subjects } from '../../src/student/learning/topics';
import { ClassroomPresentation } from '../../src/student/classroom/presentation/ClassroomPresentation';
import { pair, sampleLesson } from '../../src/student/classroom/presentation/presentationContent';
import type { ProgressState } from '../../src/student/progress/progressState';

test('changing subject or chapter clears dependent selections', () => {
  const moon = select(first,'topic',1);
  assert.equal(material(moon)?.title.en,'The Moon and Earth');
  const motion = select(moon,'chapter',1);
  assert.deepEqual(motion,{subject:0,chapter:1,topic:0});
  const past = select(motion,'subject',1);
  assert.deepEqual(past,{subject:1,chapter:0,topic:0});
  assert.equal(material(past)?.chapter.en,'What is History?');
  assert.deepEqual(select(past,'subject',0),first);
  assert.equal(select(first,'topic',-1),first);
});

const outsideScope = /Mathematics|fractions?|One half|गणित|अपूर्णांक|Light and shadows|प्रकाश आणि सावल्या|myra-ray/i;

test('Grade 5 catalogue follows the two textbook contents pages in order', () => {
  const catalogue = subjects.map(group => group.map(chapter => chapter[0].chapter.en));
  assert.deepEqual(catalogue,[
    ['Our Earth and Our Solar System','Motions of the Earth'],
    ['What is History?','History and the Concept of ‘Time’'],
  ]);
  const labels = [pair('Science','विज्ञान'),pair('History','इतिहास')];
  for (const lang of ['en','mr'] as const) {
    const home = render(<StudentDashboard initialLanguage={lang}/>);
    assert.doesNotMatch(home,outsideScope);
    subjects.forEach((group,i) => group.forEach(chapter => chapter.forEach(lesson => {
      assert.deepEqual(lesson.subject,labels[i]);
      assert.equal(lesson.chapter,chapter[0].chapter);
      assert.ok(home.includes(lesson.chapter[lang]));
      assert.ok(home.includes(lesson.subject[lang]));
      assert.notEqual(lesson,sampleLesson);
      assert.equal(lesson.illustration,undefined);
    })));
  }
});

test('each sample has bilingual notes and practice with no submission path', () => {
  subjects.forEach((group,subject) => group.forEach((list,chapter) => list.forEach((lesson,topic) => {
    for (const lang of ['en','mr'] as const) {
      const props = { lang, selection:{subject,chapter,topic}, availability:'ready' as const, change:() => {} };
      const notes = render(<RevisionCentre {...props}/>);
      assert.ok(notes.includes(lesson.explanation[0][lang]));
      assert.match(notes,/<details/);
      const practice = render(<ExamPreparation {...props}/>);
      assert.match(practice,lang === 'en' ? /Ungraded practice/ : /गुण न देणारा सराव/);
      const board = render(<ClassroomPresentation condition="ready" lesson={lesson} initialLanguage={lang} sampleTeacher/>);
      for (const html of [board,notes,practice]) {
        assert.ok(html.includes(lesson.chapter[lang]));
        assert.ok(html.includes(lesson.subject[lang]));
        assert.doesNotMatch(html,outsideScope);
      }
      assert.match(practice,lang === 'en' ? /Draft questions awaiting approval/ : /प्रश्नांना अद्याप मान्यता/);
      assert.equal(practice.match(/type="radio"/g)?.length,2);
      assert.doesNotMatch(practice,/<form|type="submit"|correct|score|questionIssueId/i);
    }
  })));
});

test('review retains choices and skips without accepting invalid actions', () => {
  const prompt = pair('Sample','नमुना');
  const items = Array(2).fill({ prompt, choices:[prompt,prompt] });
  const start = {page:0,picks:[]};
  const picked = updateDraft(items,start,'pick',1);
  const review = updateDraft(items,picked,'page',2);
  assert.equal(review.picks[1],undefined);
  assert.equal(updateDraft(items,review,'pick',1),review);
  assert.equal(updateDraft(items,review,'page',3),review);
  assert.equal(updateDraft(items,review,'page',0).picks[0],1);
  assert.deepEqual(start.picks,[]);
});

test('unavailable material hides questions and panels', () => {
  for (const availability of ['empty','loading','unavailable'] as const) {
    const props = {lang:'mr' as const,selection:first,availability,change:()=>{}};
    const html = render(<><RevisionCentre {...props}/><ExamPreparation {...props}/></>);
    assert.match(html,/role="status"/);
    assert.doesNotMatch(html,/<input|<select|<article/);
  }
});

test('dashboard discloses sample and never creates a student history', () => {
  const html = render(<StudentDashboard/>);
  assert.match(html,/Sample dashboard.*Revision Centre.*Exam preparation.*Cosmic Adventure/s);
  assert.match(html,/No recent topic available.*Learning records unavailable/s);
  assert.doesNotMatch(html,/<progress|%|mastered/i);
  assert.match(render(<StudentDashboard initialLanguage="mr"/>),/नमुना पान.*उजळणी केंद्र.*माझी प्रगती/s);
});

test('only current matching progress can present goals, with missing distinct from not started', () => {
  const subject = { subjectId:'demo:subject:test' as const, label:'Science', chapters:[] };
  const view = { subject, hasGoals:true, hasRecords:true, chapters:[{id:'c',title:'Light',topics:[
    {id:'t',title:'Reflection',goals:[
      {objectiveId:'demo:objective:a' as const,description:'Goal A',state:'not_started' as const},
      {objectiveId:'demo:objective:b' as const,description:'Goal B'},
    ]},
  ]}] };
  const show = (state: ProgressState) => render(<ProgressPresentation lang="en"
    owner={{snapshot:()=>state,subscribe:()=>()=>{}}}/>);
  const scope = {subjects:[subject],selected:subject.subjectId,view};
  assert.match(show({...scope,status:'ready'}),/Goal A.*Not started yet.*Goal B.*No record yet/s);
  for (const html of [show({...scope,status:'refreshing'}),show({...scope,status:'unavailable',reason:'stale'}),
    show({...scope,status:'ready',selected:'demo:subject:other'}),show({subjects:[],status:'disposed'})]) {
    assert.doesNotMatch(html,/Science|Goal A|Not started yet/);
  }
});
