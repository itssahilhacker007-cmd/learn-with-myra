import React, { useId } from 'react';
import { asteroids, findAsteroid, type Language } from './asteroidInventory';
import { labels } from './asteroidContent';
import { steps } from './asteroidGeometry';
import type { Exploration, Operation } from './asteroidState';

export interface PanelProps {
  lang: Language;
  draft: Exploration;
  act: (...args: Operation) => boolean;
}

function Surface({ item }: { item: typeof asteroids[number] }) {
  const shade = useId(), clip = useId();
  return <svg viewBox="-110 -80 220 160" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id={shade} x2=".65" y2="1">
        <stop stopColor="#ffefcf" stopOpacity=".55"/>
        <stop offset=".45" stopColor={item.colour} stopOpacity=".1"/>
        <stop offset="1" stopColor="#07162e" stopOpacity=".8"/>
      </linearGradient>
      <clipPath id={clip}><path d={item.outline}/></clipPath>
    </defs>
    <path data-surface={item.id} d={item.outline} fill={item.colour}/>
    <g clipPath={'url(#' + clip + ')'}>
      <path d="M-96 2L-47 -36 -17 -19 9 -43 55 -31 90 -13 39 -9 3 -21 -35 -5Z" fill="#fff0c2" opacity=".33"/>
      <path d="M-92 5L-45 24 4 8 37 20 95 -9V73H-92Z" fill="#142033" opacity=".3"/>
      <rect x="-100" y="-75" width="200" height="150" fill={'url(#' + shade + ')'}/>
      {item.id === 'asteroid-b' ? <path d="M-56 14L-21 -12 12 -13M-24 21L11 -4 49 -16M18 22L44 1 75 -8"
        fill="none" stroke="#f2e2c5" strokeWidth="5" opacity=".6"/> :
        <g fill="#151e32" fillOpacity=".45" stroke="#f4d4b9" strokeOpacity=".45" strokeWidth="2">
          <ellipse cx="-32" cy="-6" rx={item.id === 'asteroid-c' ? 29 : 16} ry={item.id === 'asteroid-c' ? 22 : 13}/>
          <ellipse cx="31" cy="-14" rx="10" ry="8"/>
          <circle cx="48" cy="9" r="5"/><circle cx="-51" cy="17" r="4"/>
        </g>}
    </g>
  </svg>;
}

export function AsteroidInspection({ lang, draft, act }: PanelProps) {
  const item = findAsteroid(draft.selected);
  return <section className="asteroid-inspection">
    <h3>{labels.inspect[lang]}</h3>
    <div className="mission-actions">
      {asteroids.map(a => <button type="button" key={a.id} aria-pressed={a === item}
        onClick={() => act('select', a.id)}>{a.name[lang]}</button>)}
    </div>
    {item && <Surface item={item}/>}
    <div role="status" aria-atomic="true">
      {item ? <strong>{item.name[lang]} · {labels.step[lang]} {draft.positions[item.id]} / {steps}</strong>
        : labels.select[lang]}
    </div>
    {item && <div>
      <p>{item.description[lang]} {item.surface[lang]}</p>
      <p>{labels.material[lang]} · {item.material[lang]}</p>
      <p>{labels.lane[lang]} · {asteroids.indexOf(item) + 1}</p>
    </div>}
    <div className="mission-actions">
      <button type="button" disabled={!item} onClick={() => act('previous')}>{labels.previous[lang]}</button>
      <button type="button" disabled={!item} onClick={() => act('next')}>{labels.next[lang]}</button>
      <button type="button" className="mission-exit" disabled={!item} onClick={() => act('clear')}>{labels.clear[lang]}</button>
    </div>
    <p>{labels.back[lang]}</p>
    <p>{labels.appearance[lang]}</p>
  </section>;
}
