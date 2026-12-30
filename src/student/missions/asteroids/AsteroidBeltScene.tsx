import React, { useId } from 'react';
import { asteroids, findAsteroid } from './asteroidInventory';
import { labels } from './asteroidContent';
import { debris, orbitPoint, radii } from './asteroidGeometry';
import type { PanelProps } from './AsteroidInspection';

export function AsteroidBeltScene({ lang, draft }: Omit<PanelProps, 'act'>) {
  const sun = useId();
  const selected = findAsteroid(draft.selected);
  return <figure>
    <h3>{labels.belt[lang]}</h3>
    <svg viewBox="-250 -250 500 500" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={sun}>
          <stop stopColor="#fffac7"/><stop offset="1" stopColor="#ffad43"/>
        </radialGradient>
      </defs>
      <circle r={radii.mars} stroke="#81a3c2" strokeWidth="1.5" fill="none"/>
      <circle r={radii.jupiter} stroke="#81a3c2" strokeWidth="1.5" fill="none"/>
      {selected && <circle data-orbit={selected.id} r={selected.radius} fill="none"
        stroke="#97e4cf" strokeDasharray="6 6" strokeWidth="2"/>}
      <g fill="#acb5c9">
        {debris.map(({x,y}, i) => <circle key={i} cx={x} cy={y} r={2 + i % 3 * .6}/>)}
      </g>
      <circle data-reference="sun" cx="0" cy="0" r="25" fill={'url(#' + sun + ')'}/>
      <text y="49">{labels.sun[lang]}</text>
      <circle data-reference="mars" cx={-radii.mars} cy="0" r="10" fill="#ec906c"/>
      <text x="-74" y="30">{labels.mars[lang]}</text>
      <circle data-reference="jupiter" cx="0" cy={-radii.jupiter} r="17" fill="#edc498"/>
      <path d="M-15 -215Q0 -209 15 -215M-15 -205Q0 -201 15 -205" fill="none" stroke="#ab624c" strokeWidth="5"/>
      <text x="60" y="-215">{labels.jupiter[lang]}</text>
      {asteroids.map(item => {
        const { x, svgY } = orbitPoint(item.id, draft.positions[item.id]);
        return <g key={item.id} data-asteroid={item.id} transform={'translate(' + x + ' ' + svgY + ')'}>
          {selected === item && <circle r="17" fill="none" stroke="#fff0c2" strokeWidth="3"/>}
          <path d="M-12 -5L-6 -12 6 -12 13 -4 11 8 4 13 -9 11 -13 4Z" fill={item.colour} stroke="white"/>
          <text y="6" stroke="#172B43" strokeWidth="3" paintOrder="stroke">{item.name[lang].slice(-1)}</text>
        </g>;
      })}
    </svg>
    <figcaption>
      <p>{labels.location[lang]}</p>
      <p>{labels.reference[lang]}</p>
    </figcaption>
  </figure>;
}
