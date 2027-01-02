import React from 'react';
import { cards } from './challengeExamples';
import { copy } from './challengeContent';
import { canReset } from './challengeState';
import type { PanelProps } from './ChallengeCard';

export function ChallengeNavigation({ draft, act, lang }: PanelProps) {
  const index = cards.findIndex(item => item.id === draft.current);
  return <nav aria-label={copy.jump[lang]}>
    <div className="mission-actions">
      <button type="button" disabled={index === 0} onClick={() => act('previous')}>{copy.previous[lang]}</button>
      <button type="button" disabled={index === cards.length-1} onClick={() => act('next')}>{copy.next[lang]}</button>
    </div>
    <h4>{copy.jump[lang]}</h4>
    <div className="mission-actions challenge-jump">
      {cards.map((card,i) => <button key={card.id} className="mission-exit" type="button"
        aria-current={i === index ? 'step' : undefined}
        aria-label={[copy.card[lang], i+1, card.title[lang], draft.marked[card.id] ? copy.marked[lang] : ''].join(' ').trim()}
        onClick={() => act('go',card.id)}>{i+1}{draft.marked[card.id] && <span aria-hidden="true"> ⚑</span>}</button>)}
    </div>
    <div className="mission-actions">
      <button type="button" onClick={() => act('review')}>{copy.review[lang]}</button>
      <button type="button" className="mission-exit" disabled={!canReset(draft)}
        onClick={() => act('reset')}>{copy.reset[lang]}</button>
    </div>
  </nav>;
}
