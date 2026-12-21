import React, { useId } from 'react';
import { moonGeometry, orbitRadius, positions } from './moonGeometry';
import { labels, reading, type Language } from './moonContent';

export function MoonOrbitScene({ position, lang }: { position: number; lang: Language }) {
  const ray = useId();
  const { x, y } = moonGeometry(position);
  return <figure>
    <h3>{labels.orbit[lang]}</h3>
    <svg viewBox="-149 -145 370 290" aria-hidden="true" focusable="false">
      <defs>
        <path id={ray} d="M202 0H149m8 -6 -8 6 8 6" fill="none" stroke="#FFF0C2" strokeWidth="3"/>
      </defs>
      <text x="175" y="-101" fill="#FFF0C2">{labels.sun[lang]}</text>
      {[-72, -36, 0, 36, 72].map(row => <use key={row} href={'#' + ray} y={row}/>)}
      <circle r={orbitRadius} fill="none" stroke="#abcbd1" strokeDasharray="4 4" strokeWidth="2"/>
      <circle r="28" fill="#489ccb" stroke="#cbf4ff" strokeWidth="2"/>
      <path fill="#9ce0b8" d="M-26 -6Q-22 -25 -5 -26L2 -16 -8 -11 -7 -4 -15 1Z M-8 4L8 7 3 17 -6 25 -4 13Z M12 -21Q26 -13 26 4L19 11 16 -2 5 -8Z"/>
      <text y="50">{labels.earth[lang]}</text>
      {positions.map(n => {
        const point = moonGeometry(n);
        return <g key={n} transform={'translate(' + point.x + ' ' + point.y + ')'}>
          {n !== position && <circle r="5" fill="#b1ced8"/>}
          <text x={point.x * .29} y={point.y * .29 + 6}>{n}</text>
        </g>;
      })}
      <g transform={'translate(' + x + ' ' + y + ')'}>
        <circle r="20" stroke="#f9b55b" strokeWidth="2" fill="#172B43"/>
        <circle r="15" fill="#435473" stroke="white"/>
        <path d="M0 -15A15 15 0 0 1 0 15Z" fill="#FFF0C2"/>
        <text y={y > 0 ? -27 : 39}>{labels.moon[lang]}</text>
      </g>
    </svg>
    <figcaption><strong>{reading(position, lang).location}</strong>. {labels.rays[lang]}</figcaption>
  </figure>;
}
