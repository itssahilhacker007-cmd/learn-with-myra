import React from 'react';
import { TeacherIllustration } from '../../character/TeacherIllustration';
import { pair, words, type Language } from './presentationContent';

const labels = {
  neutral: pair('Sample teacher illustration', 'शिक्षिकेचे नमुना चित्र'),
  preparing: pair('Preparing the board…', 'फळा तयार होत आहे…'),
  protected: pair('Teacher guidance paused.', 'शिक्षिकेचे मार्गदर्शन थांबवले आहे.'),
  unavailable: words.placeholder,
};

export type TeacherPresentation = keyof typeof labels | 'hidden';

function Book() {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 200 150" width="200" height="150">
      <circle cx="100" cy="72" r="67" fill="#d7efe7"/>
      <path d="M91 27L100 9 109 27 127 35 109 43 100 61 91 43 73 35Z" fill="#ffc65b"/>
      <path d="M62 36L56 22M140 34L149 21M130 53L151 50M49 49L68 54"
        stroke="#12665C" strokeWidth="4" strokeLinecap="round"/>
      <path d="M28 68Q66 58 100 79Q134 58 172 68V128Q134 118 100 136Q66 118 28 128Z" fill="#12665C"/>
      <path d="M35 60Q70 55 100 72Q130 55 165 60V117Q130 112 100 128Q70 112 35 117Z"
        fill="#fffdf6" stroke="#172B43" strokeWidth="3" strokeLinejoin="round"/>
      <path d="M100 72V127M49 78Q68 77 85 85M49 92Q68 91 85 99M115 85Q132 77 151 78M115 99Q132 91 151 92"
        fill="none" stroke="#50758a" strokeWidth="3" strokeLinecap="round"/>
    </svg>;
}

// Closed set of local visuals. Unknown or missing artwork always uses the book.
export function TeacherCharacter({ lang, presentation, artwork }: {
  lang: Language; presentation: TeacherPresentation; artwork?: 'sample';
}) {
  if (presentation === 'hidden') return null;
  const state = Object.hasOwn(labels, presentation) ? presentation : 'unavailable';
  const shown = artwork === 'sample' && (state === 'neutral' || state === 'preparing');
  return <figure lang={lang}>
    {shown ? <TeacherIllustration decorative/> : <Book/>}
    <figcaption role="status">{labels[state === 'neutral' && !shown ? 'unavailable' : state][lang]}</figcaption>
  </figure>;
}
