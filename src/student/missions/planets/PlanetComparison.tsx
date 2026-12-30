import React from 'react';
import { PlanetBody } from './PlanetArt';
import { pairDiameters } from './planetGeometry';
import { findPlanet, types } from './planetInventory';
import { labels } from './planetContent';
import { canAdd } from './planetState';
import type { PanelProps } from './PlanetExplorerPanel';

// Capture the rendered item and the exact draft-bound dispatcher together.
export function removalHandler(act: PanelProps['act'], id: PanelProps['draft']['comparison'][number] | undefined) {
  return () => id !== undefined && act('remove', id);
}

export function PlanetComparison({ lang, draft, act }: PanelProps) {
  const { comparison, selected } = draft;
  const items = comparison.map(id => findPlanet(id)!);
  const sizes = items.length === 2 ? pairDiameters(items[0].id, items[1].id) : null;
  return <section className="planet-comparison">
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
    {sizes && <figure>
      <svg viewBox="0 0 800 280" aria-hidden="true" focusable="false">
        <PlanetBody id={items[0].id} diameter={sizes[0]} x={200} y={140}/>
        <PlanetBody id={items[1].id} diameter={sizes[1]} x={600} y={140}/>
      </svg>
      <figcaption>
        <strong>{items.map(item => item.name[lang] + ' ≈ ' + item.diameter).join(' · ')}</strong>
        <p>{labels.scale[lang]}</p>
      </figcaption>
    </figure>}
    <div className="planet-pair">
      {/* Stable slots keep the same native buttons mounted when either item is removed. */}
      {[0, 1].map(index => {
        const item = items[index];
        return <article key={index}>
          <h4>{index + 1} · {item ? item.name[lang] : labels.empty[lang]}</h4>
          <div className="mission-actions">
            <button className="mission-exit" type="button" aria-disabled={!item}
              onClick={removalHandler(act, item?.id)}>
              {labels.remove[lang]} · {item ? item.name[lang] : index + 1}
            </button>
          </div>
          {item && <>
            <p>{labels.position[lang]} · {item.order} · {types[item.type][lang]}</p>
            <strong>{labels.diameter[lang]} ≈ {item.diameter}</strong>
            <p>{item.description[lang]}</p>
            <p>{item.feature[lang]}</p>
          </>}
        </article>;
      })}
    </div>
  </section>;
}
