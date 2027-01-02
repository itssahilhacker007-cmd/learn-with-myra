import React, { useId } from 'react';
import { connections, findTarget, pattern, type TargetId } from './observatoryObjects';
import { labels } from './observatoryContent';
import type { PanelProps } from './ObservationPanel';

const background = Object.freeze([
  [24,98],[44,163],[105,29],[155,132],[208,36],[214,229],[233,164],[265,53],
  [288,205],[312,266],[332,35],[392,74],[407,244],[466,42],[482,212],[498,142],
  [521,63],[598,163],[639,36],[649,204],[517,269],[157,269],[55,260],[376,24],
].map(([x,y]) => Object.freeze({ x, y })));

const frames: Record<TargetId, readonly number[]> = {
  star: [82,168,68,68], moon: [532,40,94,94], venus: [526,197,60,60],
  dipper: [178,66,294,149], meteor: [42,35,122,86],
};
Object.values(frames).forEach(Object.freeze);
Object.freeze(frames);

export function NightSkyScene({ lang, draft, act }: PanelProps) {
  const sky = useId(), trail = useId(), pine = useId();
  const selected = findTarget(draft.selected);
  const frame = selected && frames[selected.id];
  return <figure>
    <h3>{labels.sky[lang]}</h3>
    <svg viewBox="0 0 680 390" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={sky} x2="0" y2="1">
          <stop stopColor="#091634"/><stop offset=".56" stopColor="#173d72"/>
          <stop offset=".8" stopColor="#608baf"/><stop offset="1" stopColor="#ffcb96"/>
        </linearGradient>
        <linearGradient id={trail}>
          <stop stopColor="#9fe6ff" stopOpacity="0"/><stop offset="1" stopColor="#fff4cd"/>
        </linearGradient>
        <path id={pine} d="M0 -54L-11 -27H-6L-17 -9H-3V0H3V-9H17L6 -27H11Z"/>
      </defs>
      <rect width="680" height="390" fill={'url(#' + sky + ')'}/>
      <g fill="#c0def8" opacity=".72">
        {background.map(({x,y}, i) => <circle key={x} cx={x} cy={y} r={i % 3 === 0 ? 1.8 : 1.2}/>)}
      </g>
      <path fill={'url(#' + trail + ')'} d="M53 43L149 100L145 106Z"/>
      <circle cx="147" cy="103" r="4" fill="#fff3cd"/>
      <path d="M116 181L120 198L137 202L120 206L116 223L112 206L95 202L112 198Z" fill="#ffe5a1"/>
      <circle cx="116" cy="202" r="5" fill="white"/>
      <path d="M594 56A35 35 0 1 0 610 104A31 31 0 0 1 594 56Z" fill="#fff0c2"/>
      <circle cx="556" cy="227" r="10" fill="#e1fbff" opacity=".2"/>
      <circle cx="556" cy="227" r="5" fill="#fff"/>
      <g className="observatory-pattern">
        {draft.overlay && connections.map(([a,b]) => <line key={a} x1={pattern[a].x} y1={pattern[a].y}
          x2={pattern[b].x} y2={pattern[b].y} stroke="#acf4ed" strokeWidth="2.5" strokeDasharray="7 4"/>)}
        {pattern.map(({x,y}) => <circle key={x} cx={x} cy={y} r="5" fill="white" stroke="#9cdaf9" strokeWidth="2"/>)}
      </g>
      <path fill="#32567c" d="M0 283L68 266 159 313 262 278 327 304 415 259 467 282 502 276 592 307 680 272V390H0Z"/>
      <path fill="#162e50" d="M0 293Q106 265 265 354L416 311 491 322 680 289V390H0Z"/>
      <g fill="#081b30">
        <path d="M0 329Q152 344 274 364T680 312V390H0Z"/>
        {[18,45,89,168,613,649,674].map(x => <use key={x} href={'#' + pine} x={x} y={x > 600 ? 339 : 358}/>)}
        <path d="M237 362L261 307 285 365M261 307V368" stroke="#081b30" strokeWidth="7" fill="none"/>
        <path d="M222 312L295 273 307 294 233 325Z M217 316L231 309 236 319 222 326Z"/>
      </g>
      {frame && selected && <g fill="none" stroke="#ffe095" strokeWidth="3">
        <rect x={frame[0]} y={frame[1]} width={frame[2]} height={frame[3]} rx="20" strokeDasharray="9 5"/>
        <path d={'M' + (frame[0] + frame[2]/2 - 7) + ' ' + (frame[1] - 12) + 'h14l-7 8Z'} fill="#ffe095"/>
      </g>}
    </svg>
    <figcaption>
      <p>{labels.scene[lang]}</p>
      <div className="mission-actions">
        <button type="button" aria-pressed={draft.overlay} onClick={() => act('toggle')}>{labels.overlay[lang]}</button>
      </div>
      {draft.overlay && <p>{findTarget('dipper')!.appearance[lang]}</p>}
    </figcaption>
  </figure>;
}
