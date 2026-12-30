import React, { useSyncExternalStore } from 'react';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import type { ObjectiveProgressState } from '../../../shared/education/contracts.v1';
import type { ProgressOwner, ProgressState } from './progressState';

const labels: Record<ObjectiveProgressState, string> = {
  not_started: 'Not started yet', in_progress: 'Learning in progress',
  practiced: 'Practiced', mastered: 'Mastery demonstrated',
};
const problems: Record<Extract<ProgressState, { status: 'unavailable' }>['reason'], string> = {
  local: 'This subject cannot be requested.',
  request: 'The progress request could not be accepted.',
  launch: 'Student access is unavailable. Reopen the student application.',
  learner: 'Your learning record cannot be accessed. Reopen the student application.',
  missing: 'This subject is unavailable. Choose another subject.',
  unavailable: 'The progress service is unavailable.',
  temporary: 'Your progress is temporarily unavailable. Please try again.',
  invalid: 'The learning record could not be verified.',
  network: 'The connection was interrupted. Please try again.',
  timeout: 'The progress request took too long.',
  curriculum: 'The curriculum information could not be verified. Please try again.',
  stale: 'A more recent learning record is expected. Please refresh.',
  inconsistent: 'The learning records do not agree. Please refresh.',
};

function message(state: ProgressState) {
  switch (state.status) {
    case 'disposed': return 'Student access is unavailable.';
    case 'noSubjects': return 'No subjects are available in this curriculum.';
    case 'idle':
    case 'loading': return 'Loading your learning record…';
    case 'refreshing': return 'Updating your learning record… Showing the previous record.';
    case 'unavailable': return problems[state.reason] + (state.view ? ' Showing the previous record.' : '');
    case 'ready': return !state.view.hasGoals ? 'There are no learning goals for this subject.'
      : !state.view.hasRecords ? 'No progress recorded yet for this subject.' : 'Learning record loaded.';
  }
}

export function Progress({ owner, home, heading }: {
  owner: ProgressOwner; home: () => void; heading: React.Ref<HTMLHeadingElement>;
}) {
  const state = useSyncExternalStore(owner.subscribe, owner.snapshot, owner.snapshot);
  const busy = state.status === 'loading' || state.status === 'refreshing';
  const view = 'view' in state ? state.view : undefined;
  return <section className="progress-page" aria-labelledby="progress-title">
    <h1 ref={heading} tabIndex={-1} id="progress-title">My Progress</h1>
    <p>See the learning goals recorded for you.</p>
    <div className="progress-tools">
      {state.subjects.length > 0 && <label>Subject
        <select value={state.selected ?? ''} onChange={event => owner.select(event.target.value)}>
          {!state.selected && <option value="" disabled>Choose a subject</option>}
          {state.subjects.map(item => <option key={item.subjectId} value={item.subjectId}>{item.label}</option>)}
        </select>
      </label>}
      <button type="button" className="primary" aria-disabled={busy || state.status === 'disposed'}
        onClick={() => owner.refresh()}><RefreshCw size={18} aria-hidden="true"/>Refresh</button>
    </div>
    <p role="status" aria-atomic="true" className={state.status === 'unavailable' ? 'progress-notice' : ''}>{message(state)}</p>
    {view && <div aria-busy={busy}>
      <h2>{view.subject.label}</h2>
      {view.chapters.map(chapter => <section key={chapter.id} className="progress-chapter">
        <h3>{chapter.title}</h3>
        {chapter.topics.map(topic => <div key={topic.id}>
          <h4>{topic.title}</h4>
          {topic.goals.length > 0 ? <ul>{topic.goals.map(goal => <li key={goal.objectiveId}>
            <span>{goal.description}</span>
            <strong>{goal.state ? labels[goal.state] : 'No progress recorded yet'}</strong>
          </li>)}</ul> : <p>No learning goals listed for this topic.</p>}
        </div>)}
      </section>)}
    </div>}
    <button className="secondary" type="button" onClick={home}><ArrowLeft aria-hidden="true"/>Back to Home</button>
  </section>;
}
