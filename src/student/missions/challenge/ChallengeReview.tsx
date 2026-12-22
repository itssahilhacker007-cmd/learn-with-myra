import React from 'react';
import { cards } from './challengeExamples';
import { copy } from './challengeContent';
import type { PanelProps } from './ChallengeCard';

export function ChallengeReview({ draft, lang, act }: PanelProps) {
  return <section>
    <ol className="challenge-review">{cards.map(card => {
      const choice = card.options.find(option => option.id === draft.choices[card.id]);
      return <li key={card.id}>
        <h4>{card.title[lang]}</h4>
        <p>{choice ? choice.label[lang] : copy.empty[lang]}</p>
        {draft.marked[card.id] && <strong>{copy.marked[lang]}</strong>}
        <div className="mission-actions">
          <button type="button" className="mission-exit" aria-label={copy.revisit[lang] + ' ' + card.title[lang]}
            onClick={() => act('revisit',card.id)}>{copy.revisit[lang]}</button>
        </div>
      </li>;
    })}</ol>
    <div className="mission-actions">
      <button type="button" onClick={() => act('edit')}>{copy.edit[lang]}</button>
    </div>
  </section>;
}
