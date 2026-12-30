import React from 'react';
import { findTarget } from './observatoryObjects';
import { labels } from './observatoryContent';
import { canAdd } from './observatoryState';
import type { PanelProps } from './ObservationPanel';

export function ObservationComparison({ lang, draft, act }: PanelProps) {
  const { comparison, selected } = draft;
  const items = comparison.map(id => findTarget(id)!);
  return <section className="observatory-comparison">
    <h3>{labels.compare[lang]}</h3>
    <div role="status" aria-atomic="true">
      <strong>{labels.count[lang]} · {items.length} / 2</strong>
      {items.length > 0 && <span> · {items.map(item => item.name[lang]).join(', ')}</span>}
      {items.length === 2 ? <p>{labels.full[lang]}</p>
        : selected && comparison.includes(selected) && <p>{labels.included[lang]}</p>}
    </div>
    <div className="mission-actions">
      <button type="button" aria-disabled={!canAdd(draft)} onClick={() => act('add')}>{labels.add[lang]}</button>
      <button type="button" className="mission-exit" aria-disabled={!items.length}
        onClick={() => act('clearPair')}>{labels.clearPair[lang]}</button>
    </div>
    <div className="observatory-pair">
      {/* Stable slots keep the same native buttons mounted when either item is removed. */}
      {[0, 1].map(index => {
        const item = items[index];
        return <article key={index}>
          <h4>{index + 1} · {item ? item.name[lang] : labels.empty[lang]}</h4>
          <div className="mission-actions">
            <button className="mission-exit" type="button" aria-disabled={!item}
              onClick={() => item && act('remove', item.id)}>
              {labels.remove[lang]} · {item ? item.name[lang] : index + 1}
            </button>
          </div>
          {item && <><p>{item.appearance[lang]}</p><p>{item.explanation[lang]}</p></>}
        </article>;
      })}
    </div>
  </section>;
}
