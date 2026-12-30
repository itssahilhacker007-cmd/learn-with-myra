import React, { useSyncExternalStore } from 'react';
import type { ObjectiveProgressState } from '../../../shared/education/contracts.v1';
import type { ProgressOwner, ProgressState } from '../progress/progressState';
import { pair, type Language, type Text } from '../classroom/presentation/presentationContent';

const states: Record<ObjectiveProgressState,Text> = {
  not_started: pair('Not started yet','अजून सुरुवात केलेली नाही'),
  in_progress: pair('Learning in progress','अभ्यास सुरू आहे'),
  practiced: pair('Practiced','सराव केला आहे'),
  mastered: pair('Mastery demonstrated','प्रभुत्व दाखवले आहे'),
};
const missing = pair('No record yet','अजून नोंद नाही');
const noGoals = pair('No learning goals listed.','अभ्यासाची उद्दिष्टे दिलेली नाहीत.');
const unavailable = pair('Learning records unavailable.','अभ्यासाच्या नोंदी उपलब्ध नाहीत.');
const loading = pair('Loading learning records…','अभ्यासाच्या नोंदी मिळवत आहोत…');
const title = pair('My progress','माझी प्रगती');

// The caller owns access, subject selection, refresh and disposal. Never present a retained view as current.
export function ProgressSummary({ state, lang }: { state?: ProgressState; lang: Language }) {
  const ready = state?.status === 'ready' && state.selected === state.view.subject.subjectId;
  const busy = state?.status === 'loading' || state?.status === 'refreshing';
  const message = ready ? !state.view.hasGoals ? noGoals : !state.view.hasRecords ? missing
    : pair('Learning record loaded.','अभ्यासाची नोंद मिळाली.')
    : busy ? loading : state?.status === 'noSubjects' ? pair('No subjects available.','विषय उपलब्ध नाहीत.') : unavailable;
  const statusId = React.useId();
  return <section lang={lang} className="myra-concept">
    <h2>{title[lang]}</h2>
    <p id={statusId} role="status" aria-atomic="true">{message[lang]}</p>
    {ready && <h3>{state.view.subject.label}</h3>}
    {busy && <progress aria-label={title[lang]} aria-describedby={statusId}/>}
  </section>;
}

const noSubscription = () => () => {};
const noRecord = () => undefined;

export function ProgressPresentation({ owner, lang }: {
  owner?: Pick<ProgressOwner,'snapshot'|'subscribe'>; lang: Language;
}) {
  const state = useSyncExternalStore(owner?.subscribe ?? noSubscription, owner?.snapshot ?? noRecord, owner?.snapshot ?? noRecord);
  const view = state?.status === 'ready' && state.selected === state.view.subject.subjectId ? state.view : undefined;
  return <section className="myra-class-preview myra-learning" lang={lang}>
    <ProgressSummary state={state} lang={lang}/>
    {view?.chapters.map(chapter => <details key={chapter.id} className="myra-board">
      <summary>{chapter.title}</summary>
      {!chapter.topics.length && <p>{noGoals[lang]}</p>}
      {chapter.topics.map(topic => <section key={topic.id}>
        <h3>{topic.title}</h3>
        {topic.goals.length ? <ul>{topic.goals.map(goal => <li key={goal.objectiveId}>
          <span dir="auto">{goal.description}</span>
          <strong>{goal.state && view.hasRecords ? states[goal.state]?.[lang] ?? unavailable[lang] : missing[lang]}</strong>
        </li>)}</ul> : <p>{noGoals[lang]}</p>}
      </section>)}
    </details>)}
  </section>;
}
