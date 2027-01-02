import React, { useId } from 'react';
import { earthRadius, orbitRadius, positions, satelliteGeometry, station } from './satelliteGeometry';
import { labels, location, type Language } from './satelliteContent';

export function SatelliteOrbitScene({ position, lang }: { position: number; lang: Language }) {
  const ocean = useId();
  const panel = useId();
  const { x, svgY, clear } = satelliteGeometry(position);
  return <figure className="satellite-views">
    <div>
      <h3>{labels.orbit[lang]}</h3>
      <svg viewBox="-168 -168 336 336" aria-hidden="true" focusable="false">
        <defs>
          <radialGradient id={ocean} cx=".3" cy=".3" r=".8">
            <stop stopColor="#58b7cd"/><stop offset="1" stopColor="#175688"/>
          </radialGradient>
          <g id={panel}>
            <rect width="11" height="14" fill="#4078af" stroke="white"/>
            <path d="M5.5 0v14M0 7h11" stroke="white"/>
          </g>
        </defs>
        <circle r={orbitRadius} stroke="#a6c9db" strokeWidth="2" strokeDasharray="4 4" fill="none"/>
        {positions.map(n => {
          const point = satelliteGeometry(n);
          return <g key={n} transform={'translate(' + point.x + ' ' + point.svgY + ')'}>
            {n !== position && <circle r="4" fill="#c2d8e2"/>}
            <text x={point.x * .25} y={point.svgY * .25 + 6} fill={n === position ? '#FFF0C2' : 'white'}>{n}</text>
          </g>;
        })}
        <circle r={earthRadius} fill={'url(#' + ocean + ')'} stroke="#b7e4ed" strokeWidth="2"/>
        <path fill="#91d9a5" d="M-54 -12Q-47 -42 -16 -53L1 -44 -11 -31 -25 -33 -20 -23 -34 -12Z
          M-35 13L-11 15 -7 26 -25 44 -29 27Z M3 -32L18 -49Q41 -40 50 -19L29 -10 17 -23Z
          M10 17L36 13 42 23 26 42 15 38Z"/>
        <rect x="-39" y="-13" width="78" height="26" rx="12" fill="#172B43"/>
        <text y="6" fill="white">{labels.earth[lang]}</text>
        {clear ? <line x1={station.x} y1={station.y} x2={x} y2={svgY} stroke="#FFF0C2" strokeWidth="4"/>
          : <path d="M82 -7l14 14m0 -14L82 7" stroke="#ffbd78" strokeWidth="5" strokeLinecap="round"/>}
        <g transform={'translate(' + station.x + ' ' + station.y + ')'}>
          <circle r="5" fill="white"/>
          <path d="M0 0H9M15 -9Q1 0 15 9M8 0H18" stroke="#fff" fill="none" strokeWidth="3"/>
          <circle cx="18" r="3" fill="#FFF0C2"/>
        </g>
        <g transform={'translate(' + x + ' ' + svgY + ')'}>
          <use href={'#' + panel} x="-20" y="-7"/>
          <use href={'#' + panel} x="9" y="-7"/>
          <rect x="-8" y="-9" width="16" height="18" rx="3" fill="#FFF0C2"/>
          <path d="M0 -9v-6m-6 -2q6 6 12 0" stroke="white" strokeWidth="2" fill="none"/>
        </g>
      </svg>
      <div className="satellite-key">
        <span><span aria-hidden="true">▥▪▥ </span>{labels.satellite[lang]}</span>
        <span><span aria-hidden="true">●─) </span>{labels.station[lang]}</span>
      </div>
    </div>
    <figcaption>
      <h3>{labels.path[lang]}</h3>
      <p>{labels.map[lang]}</p>
      <div className="satellite-reading" role="status" aria-atomic="true">
        <strong>{location(position, lang)}</strong>
        <p><span aria-hidden="true">{clear ? '━ ' : '✕ '}</span>{clear ? labels.clear[lang] : labels.blocked[lang]}</p>
        <p>{clear ? labels.visible[lang] : labels.obstructed[lang]}</p>
      </div>
      <p>{labels.limit[lang]}</p>
    </figcaption>
  </figure>;
}
