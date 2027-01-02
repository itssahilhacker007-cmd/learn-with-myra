import React, { useSyncExternalStore } from 'react';
import { MissionShell } from '../MissionShell';
import { NightSkyScene } from './NightSkyScene';
import { ObservationPanel } from './ObservationPanel';
import { ObservationComparison } from './ObservationComparison';
import { guidance, labels, marathiShell, prompts } from './observatoryContent';
import type { Language } from './observatoryObjects';
import { canReset, type Observation, type Operation, type ObservatorySession } from './observatoryState';

interface Props {
  session: ObservatorySession;
  lang: Language;
  onExit: () => void;
}

export function observatoryControls(session: ObservatorySession, isCurrent: () => boolean, draft: Observation) {
  const view = session.owner.snapshot();
  return (...args: Operation) => session.apply(draft, view, isCurrent, ...args);
}

function Workspace({ session, lang, isCurrent }: Omit<Props, 'onExit'> & { isCurrent: () => boolean }) {
  const draft = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot);
  const act = observatoryControls(session, isCurrent, draft);
  const { prompt } = draft;
  return <div className="observatory-workspace">
    <div className="observatory-layout">
      <NightSkyScene lang={lang} draft={draft} act={act}/>
      <ObservationPanel lang={lang} draft={draft} act={act}/>
    </div>
    <ObservationComparison lang={lang} draft={draft} act={act}/>
    <div className="mission-actions">
      <button type="button" className="mission-exit" aria-disabled={!canReset(draft)}
        onClick={() => act('reset')}>{labels.reset[lang]}</button>
    </div>
    <aside>
      <h3>{labels.help[lang]}</h3>
      <div className="mission-actions">
        {prompts.map(key => <button key={key} type="button" aria-pressed={prompt === key}
          onClick={() => act('prompt', key)}>{labels[key][lang]}</button>)}
      </div>
      <div role="status" aria-atomic="true">{prompt && <p>{guidance[prompt][lang]}</p>}</div>
      {prompt && <div className="mission-actions">
        <button type="button" className="mission-exit" onClick={() => act('close')}>{labels.close[lang]}</button>
      </div>}
    </aside>
  </div>;
}

export function observatoryPresentation({ session, lang, onExit }: Props): React.ComponentProps<typeof MissionShell> {
  const { owner } = session;
  return {
    owner, lang, onExit, ...(lang === 'mr' ? marathiShell : {}),
    title: labels.title[lang],
    description: [labels.intro, labels.goal, labels.instructions, labels.model].map(item => item[lang]).join(' '),
    actions: ['enter', 'pause', 'resume', 'complete'],
    onPending(view) {
      if (view.phase === 'loading') owner.act('loaded', view);
      if (view.phase === 'completing') owner.act('completed', view);
    },
    children: isCurrent => <Workspace session={session} lang={lang} isCurrent={isCurrent}/>,
  };
}

// The host loads mission.css and observatory.css and creates one session outside render.
// Invalidate on access loss. Release before replacement or teardown and never reuse.
export function NightSkyObservatory(props: Props) {
  return <div className="observatory-mission"><MissionShell {...observatoryPresentation(props)}/></div>;
}
