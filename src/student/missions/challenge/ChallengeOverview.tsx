import React from 'react';
import { cards, type Language } from './challengeExamples';
import { copy } from './challengeContent';

// Topic illustrations are decorative. The names carry the full meaning.
const motifs = [
  'M3 19L9 8 17 14 26 5M7 8h4M9 6v4M15 14h4M17 12v4M24 5h4M26 3v4',
  'M2 16H11M7 25L16 7 25 25ZM20 14L30 10M21 17H30M23 20L30 24',
  'M21 16a5 5 0 1 1-10 0 5 5 0 1 1 10 0M29 16a13 9 0 1 1-26 0 13 9 0 1 1 26 0M15 7h3',
  'M26 16a10 10 0 1 1-20 0 10 10 0 1 1 20 0M6 16Q-8 31 16 21T26 12',
  'M24 25A13 13 0 0 1 13 3Q9 20 24 25Z',
  'M4 14L9 6 20 4 28 14 23 25 12 28 4 22ZM17 13a3 3 0 1 1-6 0 3 3 0 1 1 6 0M19 20h2',
  'M12 11h8v10h-8ZM3 13h9v6H3ZM20 13h9v6h-9ZM16 6v5M12 4q4 5 8 0',
  'M3 10h10V3H3ZM28 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M16 17l6 10H10Z',
];

export function ChallengeOverview({ lang }: { lang: Language }) {
  return <section className="challenge-overview">
    <h3>{copy.topics[lang]}</h3>
    <ul>{cards.map((card,i) => <li key={card.id}>
      <svg aria-hidden="true" focusable="false" viewBox="0 0 32 32" width="36" height="36">
        <path d={motifs[i]} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"/>
      </svg>
      {card.title[lang]}
    </li>)}</ul>
  </section>;
}
