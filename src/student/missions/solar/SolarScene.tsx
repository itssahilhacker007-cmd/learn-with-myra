import React, { useId } from 'react';
import { marathi, positions, type Arrangement, type Language, type Planet } from './solarState';

const colors: Record<Planet, string> = {
  Earth: '#56CAEE', Jupiter: '#F8C891', Mars: '#F58D72', Mercury: '#CBD0DA',
  Neptune: '#7397FF', Saturn: '#FFE5A5', Uranus: '#86E8DA', Venus: '#FFC065',
};

function Globe({ planet }: { planet: Planet }) {
  return <g stroke="#172B43" strokeWidth="1.3" fill="none">
    <circle r="11" fill={colors[planet]} stroke="#FAF8F2"/>
    {planet === 'Saturn' && <ellipse rx="16" ry="4" transform="rotate(-22)" stroke="#FFF0C2"/>}
    {planet === 'Earth' && <path d="M-7 -7L2 -8L6 -4L0 1L-2 8L-6 2Z" fill="#12665C"/>}
    {planet === 'Jupiter' && <path d="M-9 -5Q0 -2 9 -5M-10 0Q0 3 10 0M-8 6H8"/>}
    {planet === 'Mercury' && <><circle cx="-4" cy="-3" r="3"/><circle cx="4" cy="4" r="2"/></>}
    {planet === 'Mars' && <path d="M-8 5L-2 -4L2 1L6 -3L9 5Z" fill="#A84128"/>}
    {planet === 'Neptune' && <path d="M-9 0Q-5 -5 0 0T9 0M-7 5Q-4 1 0 5T7 5"/>}
    {planet === 'Venus' && <path d="M-8 -5Q6 -3 6 7M-9 0Q0 0 1 9"/>}
    {planet === 'Uranus' && <ellipse rx="4" ry="10" transform="rotate(25)"/>}
  </g>;
}

export function SolarScene({ draft, lang }: { draft: Arrangement; lang: Language }) {
  const title = useId();
  const description = useId();
  const mr = lang === 'mr';
  const sun = mr ? 'सूर्य' : 'Sun';
  return <svg role="img" width="100%" viewBox="0 0 320 306" aria-labelledby={title} aria-describedby={description}>
    <title id={title}>{mr ? 'सूर्य आणि आठ स्थानं' : 'Sun and eight positions'}</title>
    <desc id={description}>{mr ? 'मांडणी खालील यादीतही दिली आहे.' : 'The numbered positions are also listed below.'}</desc>
    <rect width="320" height="306" rx="16" fill="#172B43"/>
    <g transform="translate(23 145)">
      {positions.map(id => <circle key={id} r={46 + (id - 1) * 34} fill="none"
        stroke={draft.position === id ? '#FFF0C2' : '#54718A'} strokeWidth={draft.position === id ? 2 : 1}
        strokeDasharray={draft.position === id ? '5 3' : undefined}/>)}
      <circle r="20" fill="#FFBF55"/>
      <circle r="15" fill="#FFF0C2"/>
      <text y="39" textAnchor="middle" fontSize="14" fill="#FFF0C2">{sun}</text>
      {positions.map(id => {
        const radius = 46 + (id - 1) * 34;
        const planet = draft.slots[id - 1];
        const selected = draft.position === id || (planet && draft.planet === planet);
        return <g key={id} transform={`translate(${radius * .9} ${radius * (id % 2 ? -.436 : .436)})`}>
          <title>{id + ' · ' + (planet ? (mr ? marathi[planet] : planet) : (mr ? 'रिकामे' : 'Empty'))}</title>
          {selected && <rect x="-17" y="-17" width="34" height="34" rx="7" fill="none" stroke="#FFF0C2" strokeWidth="2"/>}
          {planet ? <Globe planet={planet}/> : <circle r="11" stroke="#FAF8F2" strokeDasharray="3 2" fill="#172B43"/>}
          <circle cy="25" r="10" fill={selected ? '#FFF0C2' : '#FAF8F2'}/>
          <text y="30" textAnchor="middle" fontSize="15" fontWeight="bold" fill="#172B43">{id}</text>
        </g>;
      })}
    </g>
  </svg>;
}
