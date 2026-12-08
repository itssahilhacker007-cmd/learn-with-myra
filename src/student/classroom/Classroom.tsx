import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { SessionState } from './sessionState';

import { canExplain, type createTeachingOwner, type TeachingState } from './teachingState';

const unavailable = (): TeachingState => unavailableState;
const unavailableState: TeachingState = { status: 'unavailable' };
const noSubscribe = () => () => {};
const languages = { en: 'English', mr: 'Marathi', mixed: 'Mixed language' };
const provenance = { unreviewed_ai: 'AI-generated · awaiting educational review', reviewed: 'Reviewed content',
  system_fallback: 'System-provided fallback guidance' };

export function TeachingResult({ state }: { state: TeachingState }) {
  if (state.status === 'delivered') {
    const { response, attempt } = state;
    const lang = response.responseLanguage === 'mixed' ? 'mul' : response.responseLanguage;
    return <article className="teaching-result">
      <h3>Previously delivered for {attempt.concept.label}</h3>
      <p role="status">{{ ready: 'Explanation ready', uncertain: 'Teaching guidance is uncertain',
        content_unavailable: 'Teaching content unavailable' }[response.state]}</p>
      <p>{provenance[response.explanationReview]}</p>
      <p>{languages[response.responseLanguage]}{response.languageFallback && ' · Language fallback'}</p>
      <p lang={lang}>{response.explanation}</p>
      {response.hint && <p lang={lang}>Hint {response.hint.level} · {response.hint.text}</p>}
      {response.followUp && <p lang={lang}>{response.followUp.prompt}</p>}
    </article>;
  }
  if (state.status === 'pending') return <p role="status">MYRA is preparing the explanation for {state.attempt.concept.label}.</p>;
  if (state.status === 'idle') return null;
  const messages = {
    unavailable: 'Teaching connection unavailable.', local: 'The teaching request could not be sent.',
    rejected: 'The backend declined the teaching request.', inactive: 'Teaching cannot continue in this inactive session.',
    withheld: 'The backend withheld this explanation. Further teaching requests are paused for this session.',
    unconfirmed: 'Teaching delivery could not be confirmed. Another request cannot be sent in this session.',
  };
  return <p role="alert">{messages[state.status]}</p>;
}

export function Classroom({ state, teacher, back, teaching }: {
  state: Extract<SessionState, { status: 'established' }>; teaching?: ReturnType<typeof createTeachingOwner>; teacher: React.ReactNode; back: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const { page, detail } = state.context;
  const result = useSyncExternalStore(teaching?.subscribe ?? noSubscribe, teaching?.snapshot ?? unavailable, teaching?.snapshot ?? unavailable);
  const [choice, setChoice] = useState('');
  const selected = detail.concepts.find(c => c.topicId === state.session.topicId && c.conceptId === choice);
  return <section className="classroom">
    <button className="secondary" type="button" onClick={back}>Back to topic</button>
    <p>{page.subject.label} / {page.chapter.label}</p>
    <h1 ref={heading} tabIndex={-1}>{detail.title}</h1>
    <p role="status">Classroom session established.</p>
    <div className="classroom-panels">{teacher}<section><h2>Concept explanation</h2>
      {detail.concepts.length ? <div className="teaching-controls">
        <label>Choose a concept<select value={choice} disabled={!canExplain(result.status)} onChange={e => setChoice(e.target.value)}>
          <option value="">Select a concept</option>
          {detail.concepts.map(c => <option key={c.conceptId} value={c.conceptId}>{c.label}</option>)}</select></label>
        <button type="button" className="primary" disabled={!selected || !canExplain(result.status)}
          onClick={() => selected && teaching?.start(selected.conceptId)}>Explain this concept</button>
      </div> : <p>No concepts are listed for explanation.</p>}
      <TeachingResult state={result}/>
      <p>Student messages are not yet available.</p>
    </section></div>
    {!!detail.objectives.length && <section><h2>Learning objectives</h2><ul>{detail.objectives.map(o =>
      <li key={o.objectiveId}>{o.description}</li>)}</ul></section>}
    {!!detail.concepts.length && <section><h2>Concepts</h2><ul>{detail.concepts.map(c =>
      <li key={c.conceptId}>{c.label}</li>)}</ul></section>}
    <section><h2>Learning tools</h2><div className="classroom-tools">{['Hint','Practice','Activities'].map(tool =>
      <button key={tool} disabled type="button" className="secondary">{tool}</button>)}</div></section>
  </section>;
}
