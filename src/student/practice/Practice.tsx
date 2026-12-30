import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { GetQuestionResponse, ObjectiveId, StudentAnswer } from '../../../shared/education/contracts.v1';
import { validAnswer } from '../api/educationClient';
import { canStartOperation, type createTeachingOwner } from '../classroom/teachingState';
import type { AssessmentState } from './assessmentState';

type Owner = ReturnType<typeof createTeachingOwner>;
type Actions = NonNullable<Owner['practice']>;

export function AnswerForm({ question, submit, previous }: {
  question: GetQuestionResponse; submit: Actions['submit']; previous?: StudentAnswer;
}) {
  const [choice, setChoice] = useState('');
  const [text, setText] = useState(previous?.kind === 'text' ? previous.text : '');
  const [items, setItems] = useState(question.arrangementItems ?? []);
  const [announcement, setAnnouncement] = useState('');
  function move(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    setItems(next);
    setAnnouncement(item.label + ' moved to position ' + (target + 1) + ' of ' + items.length);
  }
  const answer: StudentAnswer = question.answerKind === 'choice' ? { kind: 'choice', optionId: choice }
    : question.answerKind === 'text' ? { kind: 'text', text }
    : { kind: 'arrangement', itemIds: items.map(item => item.itemId) };
  const eligible = validAnswer(question, answer) && !(previous?.kind === 'text' && text === previous.text);
  return <form onSubmit={event => {
    event.preventDefault();
    if (eligible) void submit(question, answer);
  }}>
    {question.answerKind === 'choice' && <fieldset><legend>Choose one answer</legend>
      {question.options.map(option => <label className="answer-option" key={option.optionId}>
        <input type="radio" name="choice" value={option.optionId} checked={choice === option.optionId}
          onChange={() => setChoice(option.optionId)}/>{option.label}</label>)}</fieldset>}
    {question.answerKind === 'text' && <label>Your answer
      <textarea dir="auto" rows={5} maxLength={1000} value={text} onChange={event => setText(event.target.value)}/></label>}
    {question.answerKind === 'arrangement' && <><h3>Put the items in order</h3>
      <ol>{items.map((item, index) => <li key={item.itemId}><span>{item.label}</span>
        <div>{[-1, 1].map(delta => {
          const label = delta === -1 ? 'Move up' : 'Move down';
          return <button key={delta} type="button" className="secondary" aria-label={label + ' · ' + item.label}
            aria-disabled={index + delta < 0 || index + delta >= items.length}
            onClick={() => move(index, delta)}>{label}</button>;
        })}</div></li>)}</ol><p role="status">{announcement}</p></>}
    <button className="primary" disabled={!eligible} type="submit">{previous ? 'Submit clarification' : 'Submit answer'}</button>
  </form>;
}

const failure = {
  local: 'The request could not be sent.', rejected: 'The request was declined.',
  stale: 'The original question or session is no longer available.',
  conflict: 'The submission identity has expired or conflicts with an earlier request.',
  service: 'The assessment service is unavailable.', busy: 'Another request is active.',
  expired: 'The recovery window has closed.', inactive: 'This session is inactive.',
  lost: 'The connection was interrupted.', unconfirmed: '', clarify: '',
};

function Outcome({ state, actions }: { state: AssessmentState; actions: Actions }) {
  const detail = 'reason' in state && state.reason ? failure[state.reason] : '';
  switch (state.phase) {
    case 'issuing': return <p role="status">Requesting your question…</p>;
    case 'inactive': return <p role="alert">This session is inactive.</p>;
    case 'issueUnknown': return <>
      <p role="alert">{state.reason === 'busy' ? 'A question may already be open for another objective.' : detail}
        {' '}We could not confirm your question. Checking again may issue a new one if the earlier question expired.</p>
      <button className="primary" onClick={() => actions.issue()}>Recover or get a question</button></>;
    case 'incompatible': return <p role="alert">This question cannot be submitted in this version. Classroom guidance is paused.</p>;
    case 'ready':
    case 'clarify': return <>
      {state.phase === 'clarify' ? <p role="alert">Your answer could not be graded. Please clarify it and submit again.</p>
        : detail && <p role="alert">{detail}</p>}
      <AnswerForm question={state.question} submit={actions.submit}
        previous={state.phase === 'clarify' ? state.submission.request.answer : undefined}/></>;
    case 'submitting': return <p role="status">Submitting your answer…</p>;
    case 'recovering': return <p role="status">Checking your original submission…</p>;
    case 'lost': return <><p role="alert">Submission unconfirmed. You can retry the same answer once within 45 seconds of submitting.</p>
      <button className="primary" onClick={actions.retry}>Retry exact answer</button></>;
    case 'closed':
    case 'unconfirmed': return <p role="alert">{detail} Submission unconfirmed. Recovery is unavailable.
      Further answers and guidance are paused. Restarting may lose your submission details.</p>;
    case 'graded': return <div className="practice-feedback" role="status">
      <h3>{state.result.correct ? 'Correct' : 'Incorrect'}</h3>
      {state.result.hintLevel && <strong>Hint level {state.result.hintLevel}</strong>}
      <p dir="auto">{state.result.feedback}</p></div>;
  }
}

export function Practice({ owner, back }: { owner: Owner; back: () => void }) {
  const state = useSyncExternalStore(owner.subscribe, owner.snapshot, owner.snapshot);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const { page, detail } = owner.classroom.context;
  const [filter, setFilter] = useState('');
  const active = state.status === 'assessment' ? state : undefined;
  const question = active && 'question' in active ? active.question : undefined;
  const objective = detail.objectives.find(o => o.objectiveId === question?.objectiveId);
  return <section className="practice">
    <button className="secondary" onClick={back}>Return to classroom</button>
    <p>{page.subject.label} / {detail.title}</p>
    <h1 ref={heading} tabIndex={-1}>Practice</h1>
    <div className="practice-card">
      {question && <>{objective && <p>{objective.description}</p>}<h2 dir="auto">{question.prompt}</h2></>}
      {active && owner.practice && <Outcome state={active} actions={owner.practice}/>}
      {canStartOperation(state) && owner.practice ? <>
        {!active && <p>Classroom guidance pauses while you work on a question. Leaving Practice keeps the question open.</p>}
        {detail.objectives.length > 1 && <label>Learning objective<select value={filter} onChange={event => setFilter(event.target.value)}>
          <option value="">Any objective</option>{detail.objectives.map(o =>
            <option key={o.objectiveId} value={o.objectiveId}>{o.description}</option>)}</select></label>}
        <button className="primary" onClick={() => owner.practice?.issue(filter ? filter as ObjectiveId : undefined)}>
          {active ? 'Get another question' : 'Get a question'}</button>
      </> : !active && <p role="alert">Practice is unavailable. Check the current classroom request or session.</p>}
    </div>
  </section>;
}
