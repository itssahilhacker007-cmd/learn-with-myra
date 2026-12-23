import React, { useId } from 'react';
import { words, type Language, type Lesson, type Panel } from './presentationContent';

function ShadowDiagram({ lang }: { lang: Language }) {
  const beam = useId();
  return <figure className="myra-ray">
    <svg aria-hidden="true" focusable="false" viewBox="0 0 420 175" width="420" height="175">
      <defs>
        <linearGradient id={beam}>
          <stop stopColor="#ffd269"/><stop offset="1" stopColor="#fff0c2" stopOpacity=".32"/>
        </linearGradient>
      </defs>
      <path d="M53 76L363 8V32L190 57V95L363 120V144Z" fill={'url(#'+beam+')'}/>
      <path d="M53 76L363 32M53 76L363 120" fill="none" stroke="#fff0c2" strokeDasharray="5 5"/>
      <path d="M363 8V144" stroke="#fff5ce" strokeWidth="16" strokeLinecap="round"/>
      <path d="M363 32V120" stroke="#697c92" strokeWidth="16"/>
      <rect x="190" y="57" width="33" height="38" fill="#ee9b76" rx="3"/>
      <path d="M213 57H223V95H213Z" fill="#cd725c"/>
      <path d="M14 63H35L48 55V97L35 89H14Z" fill="#81d7ce"/>
      <circle cx="53" cy="76" r="9" fill="#ffe492" stroke="white" strokeWidth="3"/>
      <g fill="#fff" fontSize="17" textAnchor="middle">
        <text x="52" y="166">{words.light[lang]}</text>
        <text x="206" y="166">{words.block[lang]}</text>
        <text x="363" y="166">{words.shadow[lang]}</text>
      </g>
    </svg>
    <figcaption>{words.caption[lang]}</figcaption>
  </figure>;
}

export function Smartboard({ lesson, panel, lang }: { lesson: Lesson; panel: Panel; lang: Language }) {
  const heading = useId();
  return <article className="myra-board" aria-labelledby={heading} lang={lang}>
    <h2 id={heading}>{words.board[lang]}</h2>
    <p className="myra-goal"><strong>{words.goal[lang]}</strong> {lesson.objective[lang]}</p>
    <h3 aria-live="polite" aria-atomic="true">{words[panel][lang]}</h3>
    {panel === 'explanation' ? <>
      {lesson.explanation.map((paragraph,i) => <p key={i} dir="auto">{paragraph[lang]}</p>)}
      {lesson.illustration === 'shadow' ? <ShadowDiagram lang={lang}/> : <p>{words.noPicture[lang]}</p>}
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
