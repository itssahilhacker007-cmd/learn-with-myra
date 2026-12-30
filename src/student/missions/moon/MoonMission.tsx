import React, { useSyncExternalStore } from 'react';
import { MissionShell } from '../MissionShell';
import { MoonOrbitScene } from './MoonOrbitScene';
import { MoonAppearance } from './MoonAppearance';
import { guidance, labels, marathiShell, prompts, type Language } from './moonContent';
import type { Experiment, MoonAction, MoonSession } from './moonState';

interface Props {
  session: MoonSession;
  lang: Language;
  onExit: () => void;
}

export function moonControls(session: MoonSession, isCurrent: () => boolean, draft: Experiment) {
  const view = session.owner.snapshot();
  return (action: MoonAction) => session.apply(action, draft, view, isCurrent);
}

function Workspace({ session, lang, isCurrent }: Omit<Props, 'onExit'> & { isCurrent: () => boolean }) {
  const draft = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot);
  const act = moonControls(session, isCurrent, draft);
  const { position, prompt } = draft;
  return <div className="moon-workspace">
    <div className="moon-views">
      <MoonOrbitScene lang={lang} position={position}/>
      <MoonAppearance lang={lang} position={position}/>
    </div>
    <fieldset>
      <legend>{labels.cycle[lang]}</legend>
      <div className="mission-actions">
        <button type="button" onClick={() => act('previous')}>
          <span aria-hidden="true">← </span>{labels.previous[lang]}
        </button>
        <button type="button" onClick={() => act('next')}>
          {labels.next[lang]}<span aria-hidden="true"> →</span>
        </button>
        <button type="button" className="mission-exit" disabled={position === 1 && !prompt}
          onClick={() => act('reset')}>{labels.reset[lang]}</button>
      </div>
    </fieldset>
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

export function moonPresentation({ session, lang, onExit }: Props): React.ComponentProps<typeof MissionShell> {
  const { owner } = session;
  return {
    owner, lang, onExit, ...(lang === 'mr' ? marathiShell : {}),
    title: labels.title[lang],
    description: [labels.intro, labels.goal, labels.model].map(item => item[lang]).join(' '),
    actions: ['enter', 'pause', 'resume', 'complete'],
    onPending(view) {
      if (view.phase === 'loading') owner.act('loaded', view);
      if (view.phase === 'completing') owner.act('completed', view);
    },
    children: isCurrent => <Workspace session={session} lang={lang} isCurrent={isCurrent}/>,
  };
}

// The host loads mission.css and moon.css and creates one session outside render.
// Invalidate on access loss. Release before replacement or teardown and never reuse.
export function MoonMission(props: Props) {
  return <div className="moon-mission"><MissionShell {...moonPresentation(props)}/></div>;
}
