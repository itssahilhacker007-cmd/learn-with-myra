import React from 'react';
import { findPlanet, planets, types, type Language } from './planetInventory';
import { labels } from './planetContent';
import type { Exploration, Operation } from './planetState';
import { PlanetArt } from './PlanetArt';

export interface PanelProps {
  lang: Language;
  draft: Exploration;
  act: (...args: Operation) => boolean;
}

export function PlanetExplorerPanel({ lang, draft, act }: PanelProps) {
  const selected = findPlanet(draft.selected);
  return (
    <section className="planet-order">
      <h3>{labels.order[lang]}</h3>
      <div className="mission-actions planet-cards">
        {planets.map(item => <button key={item.id} type="button" aria-pressed={item === selected}
          onClick={() => act('select', item.id)}>
          <PlanetArt id={item.id}/>
          <span>{item.order} · {item.name[lang]}</span>
          <small>{types[item.type][lang]}</small>
        </button>)}
      </div>
      <div className="planet-detail" role="status" aria-atomic="true">
        {selected ? <>
          <figure>
            <PlanetArt id={selected.id}/>
            <figcaption>{labels.detail[lang]}</figcaption>
          </figure>
          <div>
            <h4>{selected.name[lang]} · {types[selected.type][lang]}</h4>
            <strong>{labels.position[lang]} · {selected.order}</strong>
            <p>{selected.description[lang]}</p>
            <p>{selected.feature[lang]}</p>
          </div>
        </> : <p>{labels.none[lang]}</p>}
      </div>
      <div className="mission-actions">
        <button type="button" className="mission-exit" aria-disabled={!selected}
          onClick={() => act('clear')}>{labels.clear[lang]}</button>
      </div>
    </section>
  );
}

export function PlanetLessons({ lang }: { lang: Language }) {
  return (
    <section className="planet-lessons">
      <div><h3>{labels.motion[lang]}</h3><p>{labels.spin[lang]}</p><p>{labels.orbit[lang]}</p></div>
      <div><p>{labels.light[lang]}</p><p>{labels.kinds[lang]}</p></div>
    </section>
  );
}
