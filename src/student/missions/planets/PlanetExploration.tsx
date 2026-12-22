import React, { useSyncExternalStore } from 'react';
import { MissionShell } from '../MissionShell';
import { PlanetExplorerPanel, PlanetLessons } from './PlanetExplorerPanel';
import { PlanetComparison } from './PlanetComparison';
import { guidance, labels, marathiShell, prompts } from './planetContent';
import type { Language } from './planetInventory';
import { canReset, type Exploration, type Operation, type PlanetSession } from './planetState';

interface Props {
  session: PlanetSession;
  lang: Language;
  onExit: () => void;
}

export function planetControls(session: PlanetSession, isCurrent: () => boolean, draft: Exploration) {
  const view = session.owner.snapshot();
  return (...args: Operation) => session.apply(draft, view, isCurrent, ...args);
}

function Workspace({ session, lang, isCurrent }: Omit<Props, 'onExit'> & { isCurrent: () => boolean }) {
  const draft = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot);
  const act = planetControls(session, isCurrent, draft);
  const { prompt } = draft;
  return <div className="planet-workspace">
    <PlanetExplorerPanel lang={lang} draft={draft} act={act}/>
    <PlanetComparison lang={lang} draft={draft} act={act}/>
    <div className="mission-actions">
      <button type="button" className="mission-exit" aria-disabled={!canReset(draft)}
        onClick={() => act('reset')}>{labels.reset[lang]}</button>
    </div>
    <PlanetLessons lang={lang}/>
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

export function planetPresentation({ session, lang, onExit }: Props): React.ComponentProps<typeof MissionShell> {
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

// The host loads mission.css and planets.css and creates one session outside render.
// Invalidate on access loss. Release before replacement or teardown and never reuse.
export function PlanetExploration(props: Props) {
  return <div className="planet-mission"><MissionShell {...planetPresentation(props)}/></div>;
}
