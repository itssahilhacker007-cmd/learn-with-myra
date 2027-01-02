import React, { useId } from 'react';
import { copy, destinations, type Destination, type Language } from './cosmicWorldContent';

const art: Record<Destination, React.ReactNode> = {
  sky: <g>
    <path d="M29 82L56 46 83 82M56 46V81" stroke="#f8d9ac" strokeWidth="5"/>
    <g transform="rotate(-28 56 40)">
      <path d="M12 36H37V45H12Z" fill="#88d6f3"/>
      <path d="M28 31L90 21V60L28 50Z" fill="#fff0c2"/>
      <path d="M60 26L71 24V56L60 54Z" fill="#ef855e"/>
      <ellipse cx="90" cy="40" rx="8" ry="20" fill="#3acaca" stroke="white" strokeWidth="4"/>
    </g>
  </g>,
  light: <g fill="none" strokeWidth="5">
    <path d="M4 50H54" stroke="#fff4c9"/>
    {['#ff9988','#ffe187','#73e8c9','#94caff'].map((color,i) =>
      <path key={color} d={'M54 50L113 '+(18+i*20)} stroke={color}/>)}
    <path d="M24 73L58 13 92 73Z" fill="#b2edff" fillOpacity=".35" stroke="#dcf7ff" strokeWidth="3"/>
  </g>,
  solar: <g transform="rotate(-22 60 48)">
    {[34,54].map(r => <ellipse key={r} cx="60" cy="48" rx={r} ry={r*.57} stroke="#bfeeff" fill="none"/>)}
    <circle cx="60" cy="48" r="19" fill="#ffad47"/><circle cx="56" cy="44" r="14" fill="#ffdf70"/>
    <circle cx="26" cy="48" r="7" fill="#58d0bc"/><circle cx="107" cy="33" r="9" fill="#f6a097"/>
  </g>,
  planets: <g transform="rotate(-24 60 48)">
    <circle cx="60" cy="48" r="33" fill="#ee9769"/>
    <path d="M30 34H89M28 44H92M35 66H85" stroke="#ffd598" strokeWidth="6"/>
    <path d="M28 39C-25 42 13 69 92 56Q132 46 92 39" fill="none" stroke="#ffe7ac" strokeWidth="6"/>
  </g>,
  moon: <g>
    <circle cx="60" cy="48" r="38" fill="#d5e6f7"/>
    <path d="M49 12A38 38 0 0 0 80 80Q34 60 49 12" fill="#8799cc"/>
    <circle cx="68" cy="34" r="10" fill="#a4b6df"/><circle cx="80" cy="58" r="6" fill="#a4b6df"/>
    <circle cx="54" cy="52" r="4" fill="#a4b6df"/>
  </g>,
  asteroids: <g>
    <path d="M13 43L31 16 66 23 83 45 61 76 30 72Z" fill="#d49d89"/>
    <path d="M13 43L38 31 58 46 83 45 61 76 30 72Z" fill="#966b77"/>
    <path d="M89 24L98 8 113 19 106 34ZM85 71L96 56 110 69 100 83Z" fill="#f1bd94"/>
    <ellipse cx="41" cy="52" rx="11" ry="9" fill="#604d68"/><circle cx="57" cy="34" r="6" fill="#966b77"/>
  </g>,
  satellite: <g transform="rotate(-26 60 48)">
    <path d="M5 35H115V61H5Z" fill="#397ad7" stroke="#92dffe" strokeWidth="2"/>
    <path d="M5 48H115M18 35V61M31 35V61M89 35V61M102 35V61" stroke="#b5eafc"/>
    <rect x="44" y="28" width="32" height="40" rx="6" fill="#ffc960"/>
    <path d="M43 12Q60 41 77 12Z" fill="white"/><path d="M60 13V4M60 68V83" stroke="white" strokeWidth="4"/>
  </g>,
  classification: <g>
    <path d="M32 9L39 28 59 35 39 41 32 60 25 41 6 35 25 28Z" fill="#ffe29c"/>
    <circle cx="87" cy="33" r="19" fill="#54c9c1"/><path d="M69 32Q88 45 104 28" stroke="#beffe8" strokeWidth="5" fill="none"/>
    <path d="M52 66L103 54 62 82Z" fill="#88bff6"/><circle cx="54" cy="74" r="11" fill="#f6fbff"/>
  </g>,
  preview: <g>
    <circle cx="60" cy="48" r="38" fill="#1f527d" stroke="#ffdc93" strokeWidth="4"/>
    <path d="M76 18L68 56 44 78 52 40Z" fill="#ff9676"/><path d="M44 78L52 40 68 56Z" fill="#fff4db"/>
    <circle cx="60" cy="48" r="5" fill="#173050"/>
  </g>,
};

export function CosmicWorldMap({ lang, enter }: { lang: Language; enter: (id: Destination) => void }) {
  const heading = useId();
  return <nav aria-labelledby={heading} className="cosmic-map">
    <h2 id={heading}>{copy.guide[lang]}</h2>
    <ul>{destinations.map(item => <li key={item.id}>
      <button type="button" data-stop={item.id} onClick={() => enter(item.id)}>
        <svg viewBox="0 0 120 96" width="120" height="96" aria-hidden="true" focusable="false">{art[item.id]}</svg>
        <span className="cosmic-caption">
          <strong>{item.title[lang]}</strong>
          <span>{item.description[lang]}</span>
          <b>{copy.open[lang]} <span aria-hidden="true">→</span></b>
        </span>
      </button>
    </li>)}</ul>
  </nav>;
}
