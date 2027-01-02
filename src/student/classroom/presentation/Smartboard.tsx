import React, { useId } from 'react';
import { words, type Language, type Lesson, type Panel } from './presentationContent';
import { LessonMedia } from './LessonMedia';

export function Smartboard({ lesson, panel, lang }: { lesson: Lesson; panel: Panel; lang: Language }) {
  const heading = useId();
  return <article className="myra-board" aria-labelledby={heading} lang={lang}>
    <h2 id={heading}>{words.board[lang]}</h2>
    <p className="myra-goal"><strong>{words.goal[lang]}</strong> {lesson.objective[lang]}</p>
    <h3 aria-live="polite" aria-atomic="true">{words[panel][lang]}</h3>
    {panel === 'explanation' ? <>
      {lesson.explanation.map((paragraph,i) => <p key={i} dir="auto">{paragraph[lang]}</p>)}
      <LessonMedia lesson={lesson} lang={lang}/>
      {!!lesson.points?.length && <section>
        <h3>{words.points[lang]}</h3>
        <ul>{lesson.points.map((text,i) => <li key={i}>{text[lang]}</li>)}</ul>
      </section>}
      {lesson.concept && <p className="myra-concept"><strong>{words.concept[lang]}</strong> {lesson.concept[lang]}</p>}
    </> : <>
      <p dir="auto">{lesson[panel]?.[lang]}</p>
      {panel === 'question' && <p className="myra-concept">{words.reflection[lang]}</p>}
    </>}
    <footer>{words.noMedia[lang]}</footer>
  </article>;
}
