import React, { useId } from 'react';
import { diskRadius, moonGeometry } from './moonGeometry';
import { labels, reading, type Language } from './moonContent';

export function MoonAppearance({ position, lang }: { position: number; lang: Language }) {
  const glow = useId();
  const { path } = moonGeometry(position);
  const info = reading(position, lang);
  return <figure>
    <h3>{labels.disk[lang]}</h3>
    <svg viewBox="-112 -88 224 176" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={glow}>
          <stop stopColor="#fffdf3"/><stop offset="1" stopColor="#FFF0C2"/>
        </radialGradient>
      </defs>
      <circle r={diskRadius} fill="#354762"/>
      {path && <path d={path} fill={'url(#' + glow + ')'}/>}
      <circle r={diskRadius} fill="none" stroke="#c5d7ea"/>
    </svg>
    <figcaption>
      <div role="status" aria-atomic="true">
        <strong>{info.step} · {info.phase}</strong>
        <p>{info.amount}</p>
        <p>{info.observation}</p>
      </div>
      <p>{labels.view[lang]}</p>
    </figcaption>
  </figure>;
}
