import React, { useSyncExternalStore } from 'react';
import { MissionShell } from '../MissionShell';
import { SatelliteOrbitScene } from './SatelliteOrbitScene';
import { SatelliteApplications } from './SatelliteApplications';
import { guidance, labels, marathiShell, prompts, type Language } from './satelliteContent';
import type { Experiment, SatelliteAction, SatelliteSession } from './satelliteState';

interface Props {
  session: SatelliteSession;
  lang: Language;
  onExit: () => void;
}

export function satelliteControls(session: SatelliteSession, isCurrent: () => boolean, draft: Experiment) {
  const view = session.owner.snapshot();
  return (action: SatelliteAction) => session.apply(action, draft, view, isCurrent);
}

function Workspace({ session, lang, isCurrent }: Omit<Props, 'onExit'> & { isCurrent: () => boolean }) {
  const draft = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot);
  const act = satelliteControls(session, isCurrent, draft);
  const { position, prompt, application } = draft;
  return <div className="satellite-workspace">
    <SatelliteOrbitScene lang={lang} position={position}/>
    <fieldset>
      <legend>{labels.cycle[lang]}</legend>
      <div className="mission-actions">
        <button type="button" onClick={() => act('previous')}>
          <span aria-hidden="true">← </span>{labels.previous[lang]}
        </button>
        <button type="button" onClick={() => act('next')}>
          {labels.next[lang]}<span aria-hidden="true"> →</span>
        </button>
        <button type="button" className="mission-exit" disabled={position === 1 && application === 'communication' && !prompt}
          onClick={() => act('reset')}>{labels.reset[lang]}</button>
      </div>
    </fieldset>
    <SatelliteApplications lang={lang} selected={application} select={act}/>
    <aside>
      <h3>{labels.help[lang]}</h3>
      <div className="mission-actions">
        {prompts.map(key => <button key={key} type="button" aria-pressed={prompt === key}
          onClick={() => act(key)}>{labels[key][lang]}</button>)}
      </div>
      <div role="status" aria-atomic="true">{prompt && <p>{guidance[prompt][lang]}</p>}</div>
      {prompt && <div className="mission-actions">
        <button type="button" className="mission-exit" onClick={() => act('close')}>{labels.close[lang]}</button>
      </div>}
    </aside>
  </div>;
}

export function satellitePresentation({ session, lang, onExit }: Props): React.ComponentProps<typeof MissionShell> {
  const { owner } = session;
  return {
    owner, lang, onExit, ...(lang === 'mr' ? marathiShell : {}),
    title: labels.title[lang],
    description: [labels.intro, labels.gravity, labels.goal, labels.model].map(item => item[lang]).join(' '),
    actions: ['enter', 'pause', 'resume', 'complete'],
    onPending(view) {
      if (view.phase === 'loading') owner.act('loaded', view);
      if (view.phase === 'completing') owner.act('completed', view);
    },
    children: isCurrent => <Workspace session={session} lang={lang} isCurrent={isCurrent}/>,
  };
}

// The host loads mission.css and satellite.css and creates one session outside render.
// Invalidate on access loss. Release before replacement or teardown and never reuse.
export function SatelliteStation(props: Props) {
  return <div className="satellite-mission"><MissionShell {...satellitePresentation(props)}/></div>;
}
