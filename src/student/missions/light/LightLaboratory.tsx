import React, { useSyncExternalStore } from 'react';
import { MissionShell } from '../MissionShell';
import { bench } from './lightGeometry';
import { labels, guidance, marathiShell, observation, prompts, type Language } from './lightContent';
import type { Laboratory, LightAction } from './lightState';
import { LightScene } from './LightScene';

interface Props {
  lab: Laboratory;
  lang: Language;
  onExit: () => void;
}

export function lightControls(lab: Laboratory, isCurrent: () => boolean, draft: ReturnType<Laboratory['snapshot']>) {
  const view = lab.owner.snapshot();
  return (action: LightAction) => lab.apply(action, draft, view, isCurrent);
}

function ExperimentPanel({ lab, lang, isCurrent }: Omit<Props, 'onExit'> & { isCurrent: () => boolean }) {
  const draft = useSyncExternalStore(lab.subscribe, lab.snapshot, lab.snapshot);
  const act = lightControls(lab, isCurrent, draft);
  const { position, prompt } = draft;
  return <div className="light-workspace">
    <div>
      <LightScene lang={lang} position={position}/>
      <p className="light-reading" role="status" aria-atomic="true">{observation(position, lang)}</p>
      <fieldset>
        <legend>{labels.position[lang]}</legend>
        <div className="mission-actions">
          <button type="button" disabled={position === bench.first} onClick={() => act('left')}>
            <span aria-hidden="true">← </span>{labels.left[lang]}
          </button>
          <button type="button" disabled={position === bench.last} onClick={() => act('right')}>
            {labels.right[lang]}<span aria-hidden="true"> →</span>
          </button>
          <button type="button" className="mission-exit" disabled={position === bench.initial && !prompt}
            onClick={() => act('reset')}>{labels.reset[lang]}</button>
        </div>
      </fieldset>
    </div>
    <aside>
      <h3>{labels.help[lang]}</h3>
      <div className="mission-actions">
        {prompts.map(key => <button type="button" key={key} aria-pressed={key === prompt}
          onClick={() => act(key)}>{labels[key][lang]}</button>)}
      </div>
      <div role="status" aria-atomic="true">{prompt && <p>{guidance[prompt][lang]}</p>}</div>
      {prompt && <div className="mission-actions"><button type="button" className="mission-exit"
        onClick={() => act('close')}>{labels.close[lang]}</button></div>}
    </aside>
  </div>;
}

export function lightPresentation({ lab, lang, onExit }: Props): React.ComponentProps<typeof MissionShell> {
  const { owner } = lab;
  return {
    owner, lang, onExit, ...(lang === 'mr' ? marathiShell : {}),
    title: labels.title[lang],
    description: [labels.intro, labels.goal, labels.model].map(pair => pair[lang]).join(' '),
    actions: ['enter', 'pause', 'resume', 'complete'],
    onPending(view) {
      if (view.phase === 'loading') owner.act('loaded', view);
      if (view.phase === 'completing') owner.act('completed', view);
    },
    children: isCurrent => <ExperimentPanel lab={lab} lang={lang} isCurrent={isCurrent}/>,
  };
}

// Host: load mission.css and light.css. Create one lab outside render per eligible
// presentation, invalidate on access loss, and release on replacement or teardown.
// MissionShell revokes the committed binding on unmount. Never reuse a released lab.
export function LightLaboratory(props: Props) {
  return <div className="light-laboratory"><MissionShell {...lightPresentation(props)}/></div>;
}
