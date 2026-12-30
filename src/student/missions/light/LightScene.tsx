import React, { useId } from 'react';
import { bench, projection } from './lightGeometry';
import { labels, type Language } from './lightContent';

export function LightScene({ position, lang }: { position: number; lang: Language }) {
  const id = useId();
  const { source, screen, screenTop, screenBottom, axis } = bench;
  const { objectX, objectTop, objectBottom, shadowTop, shadowBottom, shadowHeight } = projection(position);
  const stripe = `url(#${id}-stripe)`;
  return <figure>
    <svg viewBox="0 0 390 252" width="100%" aria-hidden="true" focusable="false">
      <defs>
        <pattern id={id + '-stripe'} width="6" height="6" patternUnits="userSpaceOnUse">
          <rect width="6" height="6" fill="#172B43"/>
          <path d="M-1 1L1 -1M0 6L6 0M5 7L7 5" stroke="#9AB4CC" strokeWidth="1.5"/>
        </pattern>
        <linearGradient id={id + '-beam'}>
          <stop stopColor="#FFD568" stopOpacity=".85"/>
          <stop offset="1" stopColor="#FFF0C2" stopOpacity=".32"/>
        </linearGradient>
      </defs>
      <rect width="390" height="252" rx="16" fill="#172B43"/>
      <path d="M18 214H372" stroke="#8EA9BC" strokeWidth="2"/>
      <path d="M24 207H60M42 207V122" stroke="#92CFC4" strokeWidth="6" strokeLinecap="round"/>
      <rect x="12" y="98" width="30" height="24" rx="6" fill="#12665C" stroke="#92CFC4" strokeWidth="2"/>
      <path d={`M${source} ${axis} L${screen} ${screenTop} V${screenBottom} Z`} fill={`url(#${id}-beam)`}/>
      <path d={`M${objectX} ${objectTop} L${screen} ${shadowTop} V${shadowBottom} L${objectX} ${objectBottom} Z`}
        fill="#243D58"/>
      <rect x={screen} y={screenTop} width="24" height={screenBottom - screenTop} fill="#FFF0C2"/>
      <rect x={screen} y={shadowTop} width="24" height={shadowHeight} fill={stripe}/>
      <path d="M367 18V207M340 207H378" stroke="#92CFC4" strokeWidth="4" strokeLinecap="round"/>
      {[shadowTop, shadowBottom].map(y => <line key={y} x1={source} y1={axis} x2={screen} y2={y}
        stroke="#FFDA72" strokeWidth="2"/>)}
      <circle cx={source} cy={axis} r="10" fill="#FFD568" opacity=".45"/>
      <circle cx={source} cy={axis} r="5" fill="#FFFBEA"/>
      <line x1={objectX} x2={objectX} y1={objectBottom} y2="211" stroke="#C7E3DC" strokeDasharray="3 4"/>
      <line x1={objectX} x2={objectX} y1={objectTop} y2={objectBottom} stroke="#172B43" strokeWidth="12"/>
      <line x1={objectX} x2={objectX} y1={objectTop} y2={objectBottom} stroke="#62E0CB" strokeWidth="7"/>
      <path d={`M${objectX - 7} 206h14l-7 8Z`} fill="#FFF0C2"/>
      {Array.from({ length: bench.last }, (_, index) => {
        const step = index + 1;
        const x = projection(step).objectX;
        return <g key={step}>
          {step === position && <circle cx={x} cy="232" r="12" fill="#FFF0C2"/>}
          <text x={x} y="237" fontWeight="bold" fontSize="14" textAnchor="middle"
            fill={step === position ? '#172B43' : '#FAF8F2'}>{step}</text>
        </g>;
      })}
    </svg>
    <figcaption>
      <ul>{(['light', 'object', 'screen', 'shadow'] as const).map(key =>
        <li key={key} className={'light-key-' + key}>{labels[key][lang]}</li>)}</ul>
      {labels.diagram[lang]}
    </figcaption>
  </figure>;
}
