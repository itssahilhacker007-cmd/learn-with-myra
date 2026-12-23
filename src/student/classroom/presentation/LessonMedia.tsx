import React, { useId, useLayoutEffect, useState } from 'react';
import type { AssetManifest } from '../../../../shared/education/contracts.v1';
import { messages, pair, words, type Language, type Lesson } from './presentationContent';

const before = pair('Without the block, light reaches the screen.', 'ठोकळा नसताना प्रकाश पडद्यावर पोहोचतो.');
const screen = pair('Screen', 'पडदा');
const transcript = pair('Read both steps', 'दोन्ही टप्पे वाचा');
const add = pair('Place the block', 'ठोकळा ठेवा');
const remove = pair('Remove the block', 'ठोकळा काढा');
const replay = pair('Show both steps', 'दोन्ही टप्पे दाखवा');
const stop = pair('Stop demonstration', 'प्रात्यक्षिक थांबवा');
const videoMissing = pair('Video unavailable. Read the explanation above.', 'व्हिडिओ उपलब्ध नाही. वरील स्पष्टीकरण वाचा.');

function ShadowDiagram({ lang, blocked }: { lang: Language; blocked: boolean }) {
  const beam = useId();
  return <figure className="myra-ray">
    <svg aria-hidden="true" focusable="false" viewBox="0 0 420 175" width="420" height="175">
      <defs>
        <linearGradient id={beam}>
          <stop stopColor="#ffd269"/><stop offset="1" stopColor="#fff0c2" stopOpacity=".32"/>
        </linearGradient>
      </defs>
      <path d={blocked ? 'M53 76L363 8V32L190 57V95L363 120V144Z' : 'M53 76L363 8V144Z'} fill={'url(#'+beam+')'}/>
      <path d="M53 76L363 32M53 76L363 120" fill="none" stroke="#fff0c2" strokeDasharray="5 5"/>
      <path d="M363 8V144" stroke="#fff5ce" strokeWidth="16" strokeLinecap="round"/>
      {blocked && <g><path d="M363 32V120" stroke="#697c92" strokeWidth="16"/>
      <rect x="190" y="57" width="33" height="38" fill="#ee9b76" rx="3"/>
      <path d="M213 57H223V95H213Z" fill="#cd725c"/></g>}
      <path d="M14 63H35L48 55V97L35 89H14Z" fill="#81d7ce"/>
      <circle cx="53" cy="76" r="9" fill="#ffe492" stroke="white" strokeWidth="3"/>
      <g fill="#fff" fontSize="17" textAnchor="middle">
        <text x="52" y="166">{words.light[lang]}</text>
        {blocked && <text x="206" y="166">{words.block[lang]}</text>}
        <text x="363" y="166">{(blocked ? words.shadow : screen)[lang]}</text>
      </g>
    </svg>
    <figcaption aria-live="polite">{(blocked ? words.caption : before)[lang]}</figcaption>
  </figure>;
}

export function scheduleSecondStep(advance: () => void, interrupt: () => void) {
  let active = true;
  const timer = window.setTimeout(() => {
    if (active) {
      cleanup();
      if (document.hidden) interrupt();
      else advance();
    }
  }, 4000);
  function visibility() {
    if (active && document.hidden) {
      cleanup();
      interrupt();
    }
  }
  function cleanup() {
    active = false;
    window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', visibility);
  }
  document.addEventListener('visibilitychange', visibility);
  visibility();
  return cleanup;
}

function ShadowSteps({ lang }: { lang: Language }) {
  const [step, setStep] = useState<'clear' | 'blocked' | 'running'>('blocked');
  const running = step === 'running';
  const blocked = step === 'blocked';
  useLayoutEffect(() => {
    if (running) return scheduleSecondStep(() => setStep('blocked'), () => setStep('clear'));
  }, [running]);
  return <div className="myra-steps">
    <ShadowDiagram lang={lang} blocked={blocked}/>
    <div role="group" aria-label={words.caption[lang]}>
      <button type="button" onClick={() => setStep(blocked ? 'clear' : 'blocked')}>
        {(blocked ? remove : add)[lang]}
      </button>
      <button type="button" onClick={() => setStep(running ? 'clear' : 'running')}>
        {(running ? stop : replay)[lang]}
      </button>
    </div>
    <details><summary>{transcript[lang]}</summary>
      <ol><li>{before[lang]}</li><li>{words.caption[lang]}</li></ol>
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
  return <div key={lang + material.revision}><ShadowSteps lang={lang}/></div>;
}
