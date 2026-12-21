import React from 'react';
import { CosmicObjectArt } from './CosmicObjectArt';
import { labels } from './classificationContent';
import { findObject, groups, objects, type Language } from './classificationObjects';
import type { Arrangement, Operation } from './classificationState';

export interface BoardProps {
  lang: Language;
  draft: Arrangement;
  act: (...args: Operation) => boolean;
}

export function ObjectCollection({ draft, lang, act }: BoardProps) {
  const selected = findObject(draft.selected);
  const destination = selected ? draft.members[selected.id] : null;
  return <section>
    <h3>{labels.collection[lang]}</h3>
    <div className="mission-actions cosmic-cards">
      {objects.map(item => <button key={item.id} type="button" aria-pressed={draft.selected === item.id}
        onClick={() => act('select', item.id)}>
        <CosmicObjectArt id={item.id}/>
        <span>{item.name[lang]}</span>
        <small>{labels[draft.members[item.id] ?? 'unplaced'][lang]}</small>
      </button>)}
    </div>
    <div className="cosmic-detail">
      <div role="status" aria-atomic="true">
        {selected ? <>
          <strong>{labels.selected[lang]} · {selected.name[lang]} · {labels[destination ?? 'unplaced'][lang]}</strong>
          <p>{selected.description[lang]}</p>
        </> : <p>{labels.instructions[lang]}</p>}
      </div>
      {selected && <div className="mission-actions">
        {groups.map(group => <button type="button" key={group} aria-disabled={destination === group}
          onClick={() => act('place', group)}>
          {destination ? labels.move[lang] : labels.place[lang]} · {labels[group][lang]}
        </button>)}
        <button type="button" className="mission-exit" aria-disabled={!destination}
          onClick={() => act('remove')}>{labels.remove[lang]}</button>
        <button type="button" className="mission-exit" onClick={() => act('clear')}>{labels.clear[lang]}</button>
      </div>}
    </div>
  </section>;
}
