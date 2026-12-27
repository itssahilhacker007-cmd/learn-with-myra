import React from 'react';
import { messages, pair, words, type Language } from '../classroom/presentation/presentationContent';
import { displayCondition } from '../classroom/presentation/ClassroomPresentation';
import { LessonMedia } from '../classroom/presentation/LessonMedia';
import { material, select, subjects, type Selection, type Availability } from './topics';

export type StudyProps = {
  lang: Language; selection: Selection; change: (next: Selection) => void; availability: Availability;
};

export function Picker({ lang, selection, change }: StudyProps) {
  const chapters = subjects[selection.subject];
  const topics = chapters?.[selection.chapter];
  function field(level: keyof Selection, label: string, options: string[]) {
    return <label>{label}
      <select value={selection[level]} onChange={e => change(select(selection, level, e.currentTarget.selectedIndex))}>
        {options.map((name,i) => <option value={i} key={i}>{name}</option>)}
      </select>
    </label>;
  }
  return <div className="study-picker" lang={lang} role="group" aria-label={pair('Choose study material','अभ्यासाचे साहित्य निवडा')[lang]}>
    {field('subject',pair('Subject','विषय')[lang],subjects.map(s => s[0][0].subject[lang]))}
    <div>
      {field('chapter',pair('Chapter','धडा')[lang],chapters?.map(c => c[0].chapter[lang]) ?? [])}
      <span className="study-chapter-title">{topics?.[0].chapter[lang]}</span>
    </div>
    {field('topic',pair('Topic','घटक')[lang],topics?.map(t => t.title[lang]) ?? [])}
  </div>;
}

export function StudyNotice({ lang, availability }: Pick<StudyProps,'lang'|'availability'>) {
  const message = availability === 'loading' ? messages.loading
    : availability === 'empty' ? messages.empty : messages.recoverable;
  return <p role="status" lang={lang}>{message[lang]}</p>;
}

export function RevisionCentre(props: StudyProps) {
  const { lang, selection, availability } = props;
  const lesson = material(selection);
  if (availability !== 'ready' || !lesson || displayCondition({lesson,condition:'ready'}) !== 'ready') {
    return <StudyNotice {...props}/>;
  }
  return <>
    <Picker {...props}/>
    <article lang={lang} className="myra-board" key={lesson.title.en}>
      <h2>{lesson.title[lang]}</h2>
      <p className="myra-goal">{lesson.objective[lang]}</p>
      <details open>
        <summary>{pair('Quick notes','थोडक्यात उजळणी')[lang]}</summary>
        {lesson.explanation.map((line,i) => <p key={i}>{line[lang]}</p>)}
      </details>
      {lesson.concept && <p className="myra-concept"><strong>{words.concept[lang]}</strong>{lesson.concept[lang]}</p>}
      {!!lesson.points?.length && <details><summary>{words.points[lang]}</summary>
        <ul>{lesson.points.map((item,i) => <li key={i}>{item[lang]}</li>)}</ul>
      </details>}
      {lesson.example && <details><summary>{words.example[lang]}</summary><p>{lesson.example[lang]}</p></details>}
      <LessonMedia lang={lang} lesson={lesson}/>
    </article>
  </>;
}
