import React, { useId, useLayoutEffect, useState } from 'react';
import type { AssetManifest } from '../../../../shared/education/contracts.v1';
import { messages, pair, words, type Language, type Lesson } from './presentationContent';

const stages = [
  pair('Light travels in straight lines from the lamp to the screen. The moving lines show the paths of light, slowed down.',
    'दिव्याचा प्रकाश सरळ रेषेत पडद्यापर्यंत जातो. प्रकाशाचे मार्ग समजण्यासाठी रेषा हळू सरकताना दाखवल्या आहेत.'),
  pair('The opaque block stops the middle ray. Light still reaches the screen above and below the block.',
    'अपारदर्शक ठोकळा मधला प्रकाशकिरण अडवतो. ठोकळ्याच्या वरून आणि खालून प्रकाश पडद्यावर पोहोचतो.'),
  words.caption,
] as const;
const screen = pair('Screen', 'पडदा');
const transcript = pair('Read all three steps', 'तिन्ही टप्पे वाचा');
const add = pair('Place the block', 'ठोकळा ठेवा');
const remove = pair('Remove the block', 'ठोकळा काढा');
const play = pair('Play', 'सुरू करा');
const pause = pair('Pause', 'थांबवा');
const resume = pair('Resume', 'पुढे चालू ठेवा');
const replay = pair('Replay', 'पुन्हा दाखवा');
const reset = pair('Reset', 'सुरुवातीला जा');
const previous = pair('Previous step', 'मागील टप्पा');
const next = pair('Next step', 'पुढील टप्पा');
const playing = pair('Playing', 'प्रात्यक्षिक सुरू आहे');
const paused = pair('Paused', 'प्रात्यक्षिक थांबवले आहे');
const stepLabel = pair('Step', 'टप्पा');
const notice = pair('Sample demonstration · Ungraded · Curriculum approval pending',
  'नमुना प्रात्यक्षिक · गुण नाहीत · अभ्यासक्रमाची मान्यता प्रलंबित');
const videoMissing = pair('Video unavailable. Read the explanation above.', 'व्हिडिओ उपलब्ध नाही. वरील स्पष्टीकरण वाचा.');

const duration = 4000;
const last = stages.length - 1;
const still = (stage: number) => ({ stage, remaining: duration, deadline: 0 });
type Frame = ReturnType<typeof still>;
type Action = 'play' | 'pause' | 'previous' | 'next' | 'reset' | 'toggle' | 'elapsed';

export function shadowStep(frame: Frame, action: Action, now: number): Frame {
  const { stage, deadline } = frame;
  switch (action) {
    case 'play': {
      if (deadline) return frame;
      const start = stage === last ? still(0) : frame;
      return { ...start, deadline: now + start.remaining };
    }
    case 'pause': return deadline ? { stage, remaining: Math.min(duration - 1, Math.max(1, deadline - now)), deadline: 0 } : frame;
    case 'previous': return stage > 0 ? still(stage - 1) : frame;
    case 'next': return stage < last ? still(stage + 1) : frame;
    case 'toggle': return still(stage ? 0 : 1);
    case 'reset': return still(0);
    case 'elapsed':
      if (!deadline || stage === last) return frame;
      return stage + 1 === last ? still(last) : { ...still(stage + 1), deadline: now + duration };
  }
}

export function ShadowDiagram({ lang, frame }: { lang: Language; frame: Frame }) {
  const beam = useId();
  const { stage, deadline, remaining } = frame;
  const blocked = stage > 0;
  const motion = deadline ? 'playing' : remaining < duration ? 'paused' : 'still';
  // Point source (50,84). The near corners at x=190 are ±21 from centre.
  // Projecting 300/140 times as far puts the shadow edges at y=39 and 129.
  return <figure className="myra-ray" lang={lang}>
    <svg aria-hidden="true" focusable="false" viewBox="0 0 410 198" width="410" height="198">
      <defs>
        <linearGradient id={beam}>
          <stop stopColor="#ffd269"/><stop offset="1" stopColor="#fff0c2" stopOpacity=".32"/>
        </linearGradient>
      </defs>
      <path d={blocked ? 'M50 84L350 9V39L190 63V105L350 129V159Z' : 'M50 84L350 9V159Z'} fill={'url(#'+beam+')'}/>
      <path d="M350 9V159" stroke="#fff5ce" strokeWidth="14" strokeLinecap="round"/>
      {blocked && <g>
        <path d="M350 39V129" stroke="#53647b" strokeWidth="14"/>
        <rect x="190" y="63" width="32" height="42" fill="#ee9b76"/>
        <path d="M212 63H222V105H212Z" fill="#cd725c"/>
        {stage === 1 && <rect x="186" y="59" width="40" height="50" rx="4" fill="none" stroke="#81d7ce" strokeWidth="3"/>}
        {stage === last && <rect x="339" y="39" width="22" height="90" rx="3" fill="none" stroke="#81d7ce" strokeWidth="3"/>}
      </g>}
      <g key={stage} data-rays={motion} stroke="#fff8cf" strokeWidth="3" fill="none">
        <path d="M50 84L343 18"/>
        <path d="M50 84L343 150"/>
        <path d={blocked ? 'M50 84H190' : 'M50 84H343'}/>
      </g>
      <path d="M10 71H32L45 63V105L32 97H10Z" fill="#81d7ce"/>
      <circle cx="50" cy="84" r="9" fill="#ffe492" stroke="white" strokeWidth="3"/>
      <g fill="#fff" fontSize="18" textAnchor="middle">
        <text x="50" y="186">{words.light[lang]}</text>
        {blocked && <text x="206" y="186">{words.block[lang]}</text>}
        <text x="350" y="186">{(stage === last ? words.shadow : screen)[lang]}</text>
      </g>
    </svg>
    <figcaption aria-live="polite" aria-atomic="true">
      <strong>{stepLabel[lang]} {stage+1} / {stages.length}
        {motion !== 'still' && ' · ' + (deadline ? playing : paused)[lang]}
      </strong> {stages[stage][lang]}
    </figcaption>
  </figure>;
}

export function scheduleSecondStep(advance: () => void, interrupt: () => void, delay = duration) {
  let active = true;
  const timer = window.setTimeout(() => {
    if (active) {
      cleanup();
      if (document.hidden) interrupt();
      else advance();
    }
  }, delay);
  function visibility() {
    if (active && document.hidden) {
      cleanup();
      interrupt();
    }
  }
  function cleanup() {
    if (!active) return;
    active = false;
    window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', visibility);
  }
  document.addEventListener('visibilitychange', visibility);
  visibility();
  return cleanup;
}

function ShadowSteps({ lang }: { lang: Language }) {
  const [frame, setFrame] = useState(() => still(0));
  function act(action: Action) {
    const now = performance.now();
    setFrame(current => current === frame ? shadowStep(current,action,now) : current);
  }
  useLayoutEffect(() => {
    if (!frame.deadline) return;
    return scheduleSecondStep(() => act('elapsed'), () => act('pause'),
      Math.max(0,frame.deadline - performance.now()));
  }, [frame]);
  const { stage, deadline, remaining } = frame;
  const primary = deadline ? pause : stage === last ? replay : remaining < duration ? resume : play;
  return <div className="myra-steps" lang={lang}>
    <p>{notice[lang]}</p>
    <ShadowDiagram lang={lang} frame={frame}/>
    <div role="group" aria-label={pair('Light and shadows','प्रकाश आणि सावल्या')[lang]}>
      <button type="button" onClick={() => act(deadline ? 'pause' : 'play')}>{primary[lang]}</button>
      <button type="button" aria-disabled={!stage} onClick={() => { if (stage) act('previous'); }}>{previous[lang]}</button>
      <button type="button" aria-disabled={stage === last} onClick={() => { if (stage < last) act('next'); }}>{next[lang]}</button>
      <button type="button" onClick={() => act('toggle')}>{(stage ? remove : add)[lang]}</button>
      <button type="button" onClick={() => act('reset')}>{reset[lang]}</button>
    </div>
    <details><summary>{transcript[lang]}</summary>
      <ol>{stages.map((text,i) => <li key={i}>{text[lang]}</li>)}</ol>
    </details>
  </div>;
}

// A manifest identifies material but grants no source URL or playback rights.
export function LessonMedia({ lesson, lang, pending, kind }: {
  lesson: Lesson; lang: Language; pending?: boolean; kind?: AssetManifest['type'];
}) {
  const [material, setMaterial] = useState({ lesson, revision: 0 });
  if (material.lesson !== lesson) setMaterial({ lesson, revision: material.revision + 1 });
  if (pending) return <p role="status">{messages.loading[lang]}</p>;
  if (kind === 'video') return <p>{videoMissing[lang]}</p>;
  if (kind !== undefined || lesson.illustration !== 'shadow') return <p>{words.noPicture[lang]}</p>;
  return <div key={material.revision}><ShadowSteps lang={lang}/></div>;
}
