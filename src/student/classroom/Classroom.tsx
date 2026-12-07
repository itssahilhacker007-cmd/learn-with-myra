import React, { useEffect, useRef } from 'react';
import type { SessionState } from './sessionState';

export function Classroom({ state, teacher, back }: {
  state: Extract<SessionState, { status: 'established' }>; teacher: React.ReactNode; back: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const { page, detail } = state.context;
  return <section className="classroom">
    <button className="secondary" type="button" onClick={back}>Back to topic</button>
    <p>{page.subject.label} / {page.chapter.label}</p>
    <h1 ref={heading} tabIndex={-1}>{detail.title}</h1>
    <p role="status">Classroom session established.</p>
    <div className="classroom-panels">{teacher}<section><h2>Teaching conversation</h2>
      <p>Interactive teaching and student messages are not yet available.</p>
    </section></div>
    {!!detail.objectives.length && <section><h2>Learning objectives</h2><ul>{detail.objectives.map(o =>
      <li key={o.objectiveId}>{o.description}</li>)}</ul></section>}
    {!!detail.concepts.length && <section><h2>Concepts</h2><ul>{detail.concepts.map(c =>
      <li key={c.conceptId}>{c.label}</li>)}</ul></section>}
    <section><h2>Learning tools</h2><div className="classroom-tools">{['Explain','Hint','Practice','Activities'].map(tool =>
      <button key={tool} disabled type="button" className="secondary">{tool}</button>)}</div></section>
  </section>;
}
