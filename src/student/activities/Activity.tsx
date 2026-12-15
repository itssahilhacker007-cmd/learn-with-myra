import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { canStartOperation, type createTeachingOwner } from '../classroom/teachingState';
import type { ActivityError } from '../api/educationClient';
import { canFinish, type ActivityState } from './activityState';
import { lamp } from './gameRenderers';
import { LearningCards } from './renderers/LearningCards';

const messages: Record<ActivityError['kind'], string> = {
  local: 'The request was stopped before sending.', size: 'Your responses are too large. Shorten your text and try again.',
  access: 'Access was denied.', media: 'The service declined the request format.',
  invalid: 'The service declined this request.', missing: 'The original resource is unavailable.',
  inactive: 'This session or run is no longer active.', completed: 'This activity was already completed.',
  conflict: 'The request identity has expired or conflicts with another request.',
  busy: 'Another learning request may still be active.', definition: 'The activity content is unavailable.',
  service: 'The learning service is unavailable.', malformed: 'The response could not be verified.',
  lost: 'Delivery was interrupted.', interrupted: 'The error response was interrupted.',
  timeout: 'The request timed out.', cancelled: 'The request was interrupted.', expired: 'The retry window has closed.',
  clarify: 'The activity could not be graded.',
};

export function Activity({ owner, back }: { owner: ReturnType<typeof createTeachingOwner>; back: () => void }) {
  const operation = useSyncExternalStore(owner.subscribe, owner.snapshot, owner.snapshot);
  const state = operation.status === 'activity' ? operation : undefined;
  const actions = owner.activity;
  const heading = useRef<HTMLHeadingElement>(null);
  const warning = useRef<HTMLHeadingElement>(null);
  const end = useRef<HTMLButtonElement>(null);
  const [confirmation, setConfirmation] = useState<ActivityState>();
  const confirming = !!state && confirmation === state;
  useEffect(() => { heading.current?.focus(); }, [state?.phase]);
  useEffect(() => { if (confirming) warning.current?.focus(); }, [confirming]);
  const result = state?.phase === 'terminal' ? state.result : undefined;
  const reason = state && 'reason' in state && state.reason;
  const editor = state?.phase === 'active' || state?.phase === 'clarify' ? state : undefined;

  return <section className="activity">
    <button className="secondary" type="button" onClick={back}>Return to classroom</button>
    <h1 tabIndex={-1} ref={heading}>Activities</h1>
    {reason && <p role="alert">{messages[reason]}</p>}
    {result && <section className="activity-result" role="status">
      <h2>{result.state === 'completed' ? 'Lamp Practice completed' : 'Lamp Practice ended incomplete'}</h2>
      <p dir="auto">{result.feedback}</p>
      {result.state === 'completed' && result.score && <p>Activity score: {result.score.earned} of {result.score.possible}</p>}
      {result.state === 'incomplete' && <p>Unanswered questions: {result.remainingQuestionIds.length}. This run has ended.</p>}
    </section>}
    {actions && canStartOperation(operation) ? <section className="activity-intro">
      <h2>Lamp Practice</h2>
      <p>Explore light with selection, writing and ordering cards. Classroom guidance and Practice pause while you work.
        You can leave and return during this launch.</p>
      <button type="button" className="primary" onClick={actions.start}>Start Activity</button>
    </section> : (!state || !actions) && <p role="status">Activities are unavailable. Check the current classroom request or session.</p>}
    {state?.phase === 'starting' && <p role="status">Opening Lamp Practice…</p>}
    {state?.phase === 'unknown' && actions && <>
      <p role="alert">Start unconfirmed. Checking again may start a new run if the previous run is no longer active.</p>
      <button type="button" className="primary" onClick={actions.recoverStart}>Check for an existing activity or start it again</button>
    </>}
    {state?.phase === 'unsupported' && <p role="alert">This run cannot be submitted safely in this version.
      Guidance remains paused.</p>}
    {state?.phase === 'clarify' && <p role="alert">The activity could not be graded. Review and revise your responses before trying again.</p>}
    {state?.phase === 'completing' && <p role="status">Sending your responses…</p>}
    {state?.phase === 'recovering' && <p role="status">Checking the original submission…</p>}
    {state?.phase === 'lost' && actions && <>
      <p role="alert">Submission unconfirmed. You can retry the exact submission once within 40 seconds of sending it.</p>
      <button type="button" className="primary" onClick={actions.retry}>Retry exact submission</button>
    </>}
    {state?.phase === 'closed' && <p role="alert">Submission unconfirmed. Further attempts and guidance are paused.
      Restarting may lose your submission details.</p>}
    {state && 'drafts' in state && actions && <LearningCards
      presentation={{ topicId: lamp.topicId, activityId: state.run.activityId, gameId: state.run.gameId, questions: state.run.questions }}
      drafts={state.drafts} disabled={!editor || confirming} onDraft={(id, draft) => actions.edit(state.run, id, draft)}/>}
    {editor && actions && <>
      <div className="activity-buttons">
        <button type="button" className="primary" disabled={confirming || !canFinish(editor)}
          onClick={() => actions.finish(editor)}>Finish Activity</button>
        <button type="button" ref={end} className="secondary" disabled={confirming}
          onClick={() => setConfirmation(editor)}>End activity without finishing</button>
      </div>
      {confirming && <section className="activity-confirm">
        <h2 tabIndex={-1} ref={warning}>End this activity without finishing?</h2>
        <p>You cannot continue this run afterwards. Only valid responses will be sent. You will receive no score.</p>
        <div className="activity-buttons">
          <button type="button" className="secondary" onClick={() => {
            setConfirmation(undefined);
            requestAnimationFrame(() => end.current?.focus());
          }}>Keep working</button>
          <button type="button" className="primary" onClick={() => actions.confirmIncomplete(editor)}>Confirm end of activity</button>
        </div>
      </section>}
    </>}
  </section>;
}
