import React, { useSyncExternalStore } from 'react';
import { MissionShell } from '../MissionShell';
import { AsteroidInspection } from './AsteroidInspection';
import { AsteroidBeltScene } from './AsteroidBeltScene';
import { AsteroidComparison } from './AsteroidComparison';
import { guidance, labels, marathiShell, prompts } from './asteroidContent';
import type { Language } from './asteroidInventory';
import { canReset, type Exploration, type Operation, type AsteroidSession } from './asteroidState';

interface Props {
  session: AsteroidSession;
  lang: Language;
  onExit: () => void;
}

export function asteroidControls(session: AsteroidSession, isCurrent: () => boolean, draft: Exploration) {
  const view = session.owner.snapshot();
  return (...args: Operation) => session.apply(draft, view, isCurrent, ...args);
}

function Workspace({ session, lang, isCurrent }: Omit<Props, 'onExit'> & { isCurrent: () => boolean }) {
  const draft = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot);
  const act = asteroidControls(session, isCurrent, draft);
  const { prompt } = draft;
  return <div className="asteroid-workspace">
    <div className="asteroid-layout">
      <AsteroidBeltScene lang={lang} draft={draft}/>
      <AsteroidInspection lang={lang} draft={draft} act={act}/>
    </div>
    <AsteroidComparison lang={lang} draft={draft} act={act}/>
    <div className="mission-actions">
      <button type="button" className="mission-exit" aria-disabled={!canReset(draft)}
        onClick={() => act('reset')}>{labels.reset[lang]}</button>
    </div>
    <section className="asteroid-facts">
      <h3>{labels.about[lang]}</h3>
      <p>{labels.facts[lang]}</p>
      <p>{labels.motion[lang]}</p>
      <p>{labels.meteor[lang]}</p>
    </section>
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

export function asteroidPresentation({ session, lang, onExit }: Props): React.ComponentProps<typeof MissionShell> {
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

// The host loads mission.css and asteroids.css and creates one session outside render.
// Invalidate on access loss. Release before replacement or teardown and never reuse.
export function AsteroidExplorer(props: Props) {
  return <div className="asteroid-mission"><MissionShell {...asteroidPresentation(props)}/></div>;
}
