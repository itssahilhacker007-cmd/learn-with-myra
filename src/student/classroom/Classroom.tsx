import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Playback } from '../voice/playbackState';
import type { SessionState } from './sessionState';

import type { PostMessageResponse, RequestTeachingRequest } from '../../../shared/education/contracts.v1';
import { validMessageText } from '../api/educationClient';
import type { ConversationState } from './conversationState';
import { canStartOperation, type createTeachingOwner, type TeachingState } from './teachingState';

const unavailable = (): TeachingState => unavailableState;
const unavailableState: TeachingState = { status: 'unavailable' };
const noSubscribe = () => () => {};
const languages = { en: 'English', mr: 'Marathi', mixed: 'Mixed language' };
const provenance = { unreviewed_ai: 'AI-generated · awaiting educational review', reviewed: 'Reviewed content',
  system_fallback: 'System-provided fallback guidance' };

export function Delivered({ response, heading }: { response: PostMessageResponse; heading: string }) {
  const lang = response.responseLanguage === 'mixed' ? 'mul' : response.responseLanguage;
  return <article className="teaching-result">
    <h3>{heading}</h3>
    <p role="status">{{ ready: 'Teaching guidance ready', uncertain: 'Teaching guidance is uncertain',
      content_unavailable: 'Teaching content unavailable' }[response.state]}</p>
    <p>Response type · {response.intent}</p>
    <p>{provenance[response.explanationReview]}</p>
    <p>{languages[response.responseLanguage]}{response.languageFallback && ' · Language fallback'}</p>
    {response.explanation !== response.hint?.text && <p lang={lang}>{response.explanation}</p>}
    {response.hint && <p className="returned-hint" lang={lang}>Hint {response.hint.level} · {response.hint.text}</p>}
    {response.followUp && <p lang={lang}>{response.followUp.prompt}</p>}
  </article>;
}

const outcomeText = {
  pending: 'Sending your message…', delivered: 'Message delivered.', local: 'The message could not be sent.',
  rejected: 'The backend declined this message.', inactive: 'This session is inactive.',
  withheld: 'The backend is busy or has withheld delivery. Further requests are paused for this session.',
  lost: 'Message delivery could not be confirmed.', unconfirmed: 'Message delivery could not be confirmed. Further requests are paused.',
  conflict: 'The backend cannot accept this request identity. Recovery is unavailable.',
  expired: 'Message delivery is unconfirmed. The retry window has closed.',
};

export function ExchangeView({ state, retry }: { state: ConversationState; retry: () => void }) {
  return <article className="exchange"><h3>Your message</h3><p dir="auto">{state.exchange.request.message}</p>
    <p role={['pending', 'delivered'].includes(state.outcome) ? 'status' : 'alert'}>{outcomeText[state.outcome]}</p>
    {state.outcome === 'lost' && <button type="button" className="secondary" onClick={retry}>Retry exact message</button>}
    {state.outcome === 'delivered' && <Delivered response={state.response} heading="Previously delivered reply from MISS. MYRA"/>}
  </article>;
}

export function TeachingResult({ state }: { state: TeachingState }) {
  const request = 'attempt' in state && state.attempt.request;
  const hint = request && request.intent === 'hint';
  const origin = 'attempt' in state ? state.attempt.concept.label : '';
  const requested = hint ? 'Requested hint level ' + request.hintLevel + ' for ' + origin + '.' : '';
  if (state.status === 'delivered') {
    const { response, attempt } = state;
    return <>{hint && <p>{requested}</p>}<Delivered response={response} heading={'Previously delivered for ' + attempt.concept.label}/>
      {hint && !response.hint && <p>No hint was supplied in this response.</p>}</>;
  }
  if (state.status === 'pending') return <p role="status">{hint ? requested + ' Waiting for a response…' : 'MYRA is preparing the explanation for ' + origin + '.'}</p>;
  if (state.status === 'idle') return null;
  const messages = {
    unavailable: 'Teaching connection unavailable.', local: 'The teaching request could not be sent.',
    rejected: 'The backend declined the teaching request.', inactive: 'Teaching cannot continue in this inactive session.',
    withheld: 'The backend withheld this teaching request. Further teaching requests are paused for this session.',
    unconfirmed: 'Teaching delivery could not be confirmed. Another request cannot be sent in this session.',
  };
  return <p role="alert">{hint && requested + ' '}{'contentUnavailable' in state && state.contentUnavailable && 'Teaching content is unavailable. '}{messages[state.status]}</p>;
}

export function SpeechControls({ playback, response }: {
  playback: Pick<Playback, 'snapshot' | 'subscribe' | 'listen' | 'stop'>; response: PostMessageResponse;
}) {
  const state = useSyncExternalStore(playback.subscribe, playback.snapshot, playback.snapshot);
  const warning = React.useId();
  if (state.turn !== response.turnId) return null;
  const active = state.phase === 'requesting' || state.phase === 'decoding' || state.phase === 'playing';
  const uncertain = response.state === 'uncertain';
  const status = state.phase === 'requesting' ? 'Preparing English audio…'
    : state.phase === 'decoding' ? 'Getting audio ready…'
    : state.phase === 'playing' ? 'Playing in English.'
    : state.message || (state.disabled ? 'Audio is unavailable. You can still read the explanation.' : '');
  return <div>
    {uncertain && <p id={warning}>This explanation has not been verified yet. You can listen to it, but it may contain mistakes.</p>}
    <div className="classroom-tools">
      <button type="button" className="secondary" aria-disabled={!!state.disabled}
        aria-describedby={uncertain ? warning : undefined}
        onClick={() => {
          if (state.disabled) return;
          if (active) playback.stop();
          else void playback.listen(response.turnId);
        }}>{active ? 'Stop listening' : 'Listen to explanation in English'}</button>
      <span role="status" aria-live="polite">{status}</span>
    </div>
  </div>;
}

export function Classroom({ state, teacher, back, teaching, practice, activities, playback }: {
  playback?: Playback;
  activities?: () => void;
  practice?: () => void;
  state: Extract<SessionState, { status: 'established' }>; teaching?: ReturnType<typeof createTeachingOwner>; teacher: React.ReactNode; back: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const { page, detail } = state.context;
  const result = useSyncExternalStore(teaching?.subscribe ?? noSubscribe, teaching?.snapshot ?? unavailable, teaching?.snapshot ?? unavailable);
  const [draft, setDraft] = useState('');
  const available = canStartOperation(result);
  const [choice, setChoice] = useState('');
  const [level, setLevel] = useState<NonNullable<RequestTeachingRequest['hintLevel']>>(1);
  const selected = detail.concepts.find(c => c.topicId === state.session.topicId && c.conceptId === choice);
  return <section className="classroom">
    <button className="secondary" type="button" onClick={back}>Back to topic</button>
    <p>{page.subject.label} / {page.chapter.label}</p>
    <h1 ref={heading} tabIndex={-1}>{detail.title}</h1>
    <p role="status">Classroom session established.</p>
    <div className="classroom-panels">{teacher}<section><h2>Concept guidance</h2>
      {detail.concepts.length ? <div className="teaching-controls">
        <label>Choose a concept<select value={choice} disabled={!available} onChange={e => setChoice(e.target.value)}>
          <option value="">Select a concept</option>
          {detail.concepts.map(c => <option key={c.conceptId} value={c.conceptId}>{c.label}</option>)}</select></label>
        <button type="button" className="primary" disabled={!selected || !available}
          onClick={() => selected && teaching?.start(selected.conceptId)}>Explain this concept</button>
        <label>Requested hint level<select value={level} disabled={!available || !selected}
          onChange={e => {
            const value = Number(e.target.value);
            if (value === 1 || value === 2 || value === 3) setLevel(value);
          }}>{[1, 2, 3].map(value => <option key={value} value={value}>{value}</option>)}</select></label>
        <button type="button" className="secondary" disabled={!selected || !available}
          onClick={() => selected && teaching?.start(selected.conceptId, level)}>Get a hint</button>
      </div> : <p>No concepts are listed for explanation.</p>}
      {result.status !== 'message' && result.status !== 'assessment' && result.status !== 'activity' && <TeachingResult state={result}/>}
      {result.status === 'delivered' && playback && <SpeechControls playback={playback} response={result.response}/>}

    </section></div>
    {result.status === 'activity' && !available && <p role="status">Classroom guidance and Practice are paused.
      Return to Activities to check your run.</p>}
    {result.status === 'assessment' && !available && <p role="status">{result.phase === 'inactive'
      ? 'This session is inactive.' : 'Classroom guidance is paused. Return to Practice to view your question or submission status.'}</p>}
    <section className="conversation"><h2>Ask MISS. MYRA</h2>
      <form onSubmit={event => {
        event.preventDefault();
        if (!available || !teaching?.conversation || !validMessageText(draft)) return;
        void teaching.conversation.send(draft);
        setDraft('');
      }}>
        <label htmlFor="student-message">Your question or doubt</label>
        <textarea id="student-message" dir="auto" value={draft} rows={3} maxLength={2000}
          onChange={event => setDraft(event.target.value)}/>
        <button className="primary" type="submit" disabled={!available || !teaching?.conversation || !validMessageText(draft)}>Send message</button>
      </form>
      {result.status === 'message' && <ExchangeView state={result} retry={() => teaching?.conversation?.retry()}/>}
    </section>
    {!!detail.objectives.length && <section><h2>Learning objectives</h2><ul>{detail.objectives.map(o =>
      <li key={o.objectiveId}>{o.description}</li>)}</ul></section>}
    {!!detail.concepts.length && <section><h2>Concepts</h2><ul>{detail.concepts.map(c =>
      <li key={c.conceptId}>{c.label}</li>)}</ul></section>}
    <section><h2>Learning tools</h2><div className="classroom-tools"><button type="button" className="secondary" onClick={practice} disabled={!practice || !teaching?.practice || (result.status === 'activity' && !available)}>Practice</button>
      <button disabled={!activities || !teaching?.activity || (!available && result.status !== 'activity')}
        type="button" className="secondary" onClick={activities}>Activities</button></div></section>
  </section>;
}
