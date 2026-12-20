import React, { useId, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { MissionSnapshot } from '../missionState';
import { copy, headings, material } from './solarGuidanceContent';
import type { GuidanceAction, GuidanceView, SolarGuidance } from './solarGuidanceState';
import type { Language } from './solarState';

interface Props {
  guidance: SolarGuidance;
  lang: Language;
}

export function guidanceHandler(props: Props, committed: React.RefObject<Props | null>,
  draft: GuidanceView, view: MissionSnapshot) {
  return (action: GuidanceAction) => props.guidance.apply(action, draft, view, () => committed.current === props);
}

export function SolarGuidancePanel(props: Props) {
  const { guidance, lang } = props;
  const { mission: { owner }, items } = guidance;
  const view = useSyncExternalStore(owner.subscribe, owner.snapshot, owner.snapshot);
  const draft = useSyncExternalStore(guidance.subscribe, guidance.snapshot, guidance.snapshot);
  const committed = useRef<Props | null>(null);
  useLayoutEffect(() => {
    committed.current = props;
    return () => { committed.current = null; };
  }, [props]);
  const heading = useId();
  if (!guidance.available()) return null;
  if (view.phase === 'ready') return <section className="mission-shell" lang={lang} aria-labelledby={heading}>
    <header>
      <h2 id={heading}>{headings.introduction[lang]}</h2>
      <p>{material.introduction[lang]}</p>
    </header>
    <aside>
      <h3>{headings.objective[lang]}</h3>
      <p>{material.objective[lang]}</p>
    </aside>
  </section>;
  if (view.phase !== 'active' || !items.length) return null;

  const act = guidanceHandler(props, committed, draft, view);
  const { selected } = draft;
  const index = selected === null ? -1 : items.indexOf(selected);
  const previous = items[index - 1];
  const next = items[index + 1];
  return <section className="mission-shell" lang={lang} aria-labelledby={heading}>
    <h2 id={heading}>{headings.guidance[lang]}</h2>
    <div className="mission-actions">
      {items.map(id => <button key={id} type="button" aria-pressed={selected === id}
        onClick={() => act({ kind: 'show', id })}>
        {id === 'guidance' ? copy.show[lang] : headings[id][lang]}
      </button>)}
    </div>
    <div role="status" aria-atomic="true">
      {selected && <aside>
        <h3>{headings[selected][lang]} · {index + 1} / {items.length}</h3>
        <p>{material[selected][lang]}</p>
      </aside>}
    </div>
    {selected && <div className="mission-actions">
      <button type="button" disabled={!previous}
        onClick={() => previous && act({ kind: 'show', id: previous })}>{copy.previous[lang]}</button>
      <button type="button" disabled={!next}
        onClick={() => next && act({ kind: 'show', id: next })}>{copy.next[lang]}</button>
      <button type="button" onClick={() => act({ kind: 'close' })}>{copy.close[lang]}</button>
    </div>}
  </section>;
}
