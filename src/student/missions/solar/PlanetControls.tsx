import React, { useId } from 'react';
import { availability, full, marathi, planets, positions, type Action, type Arrangement, type Language, type Planet } from './solarState';

const copy = {
  en: {
    planet: 'Select a planet', position: 'Select a position', place: 'Place planet', remove: 'Remove planet',
    undo: 'Undo', reset: 'Reset', review: 'Review arrangement', edit: 'Edit arrangement',
    none: 'No planet selected', occupied: 'Position occupied', filled: 'All positions filled',
    available: 'Available', empty: 'Empty', placed: 'Placed', reviewing: 'Review your arrangement before finishing.',
  },
  mr: {
    planet: 'ग्रह निवडा', position: 'स्थान निवडा', place: 'ग्रह ठेवा', remove: 'ग्रह काढा',
    undo: 'मागील कृती रद्द करा', reset: 'मांडणी साफ करा', review: 'मांडणी पाहा', edit: 'मांडणी बदला',
    none: 'ग्रह निवडलेला नाही', occupied: 'या ठिकाणी आधीच ग्रह आहे', filled: 'सर्व स्थानं भरली आहेत',
    available: 'उपलब्ध', empty: 'रिकामे', placed: 'ठेवलेले ग्रह', reviewing: 'पूर्ण करण्यापूर्वी तुमची मांडणी पाहा.',
  },
};

interface Props {
  draft: Arrangement;
  lang: Language;
  act: (action: Action) => void;
}

export function PlanetControls({ draft, lang, act }: Props) {
  const group = useId();
  const words = copy[lang];
  const name = (planet: Planet) => lang === 'mr' ? marathi[planet] : planet;
  const { planet, position, slots, reviewed } = draft;
  const allowed = availability(draft);
  return <>
    <p role="status" aria-atomic="true">
      {full(slots) ? words.filled : words.placed + ' · ' + slots.filter(Boolean).length + ' / 8'}
      {' · '}{reviewed ? words.reviewing : planet ? name(planet) : words.none}
      {position && ' · ' + position + ' · ' + (allowed.occupied ? words.occupied : words.empty)}
    </p>
    {!reviewed && <fieldset>
      <legend>{words.planet}</legend>
      {planets.map(item => {
        const index = slots.indexOf(item);
        return <div key={item}><label>
          <input type="radio" name={group + '-planet'} checked={planet === item}
            onChange={() => act({ kind: 'planet', value: item })}/>
          {' '}{name(item)} · {index < 0 ? words.available : '#' + (index + 1)}
        </label></div>;
      })}
    </fieldset>}
    <fieldset>
      <legend>{reviewed ? words.review : words.position}</legend>
      <ol>{positions.map(id => {
        const item = slots[id - 1];
        const label = item ? name(item) : words.empty;
        return <li key={id}>{reviewed ? label : <label>
          <input type="radio" name={group + '-position'} aria-label={id + ' · ' + label}
            checked={position === id} onChange={() => act({ kind: 'position', value: id })}/>
          {' '}{label}
        </label>}</li>;
      })}</ol>
    </fieldset>
    <div className="mission-actions">
      {(reviewed ? ['edit'] as const : ['place', 'remove', 'undo', 'reset', 'review'] as const).map(kind =>
        <button key={kind} type="button" disabled={!allowed[kind]} onClick={() => act({ kind })}>{words[kind]}</button>)}
    </div>
  </>;
}
