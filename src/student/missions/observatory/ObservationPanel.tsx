import React from 'react';
import { findTarget, targets, type Language } from './observatoryObjects';
import { labels } from './observatoryContent';
import type { Observation, Operation } from './observatoryState';

export interface PanelProps {
  lang: Language;
  draft: Observation;
  act: (...args: Operation) => boolean;
}

export function ObservationPanel({ lang, draft, act }: PanelProps) {
  const selected = findTarget(draft.selected);
  return <section className="observatory-detail">
    <h3>{labels.choose[lang]}</h3>
    <div className="mission-actions">
      {targets.map(item => <button key={item.id} type="button" aria-pressed={item === selected}
        onClick={() => act('select', item.id)}>{item.name[lang]}</button>)}
    </div>
    <div role="status" aria-atomic="true">
      {selected ? <>
        <strong>{selected.name[lang]}</strong>
        <p>{selected.appearance[lang]}</p>
        <p>{selected.explanation[lang]}</p>
      </> : <p>{labels.none[lang]}</p>}
    </div>
    <div className="mission-actions">
      <button type="button" className="mission-exit" aria-disabled={!selected}
        onClick={() => act('clear')}>{labels.clear[lang]}</button>
    </div>
  </section>;
}
