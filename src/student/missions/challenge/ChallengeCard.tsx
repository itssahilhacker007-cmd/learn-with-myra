import React, { useId } from 'react';
import { cards, type Language } from './challengeExamples';
import { copy } from './challengeContent';
import type { Operation, Preview } from './challengeState';

export interface PanelProps {
  draft: Preview;
  lang: Language;
  act: (...args: Operation) => boolean;
}

export function ChallengeCard({ draft, lang, act }: PanelProps) {
  const group = useId();
  const card = cards.find(item => item.id === draft.current)!;
  const selected = draft.choices[card.id];
  const marked = !!draft.marked[card.id];
  return <section className="challenge-card">
    <fieldset>
      <legend>{card.prompt[lang]}</legend>
      {card.options.map(option => <label key={option.id}>
        <input type="radio" name={group} checked={selected === option.id}
          onChange={() => act('choose', option.id)}/>
        {option.label[lang]}
      </label>)}
    </fieldset>
    <div className="mission-actions">
      <button type="button" className="mission-exit" disabled={!selected}
        onClick={() => act('clear')}>{copy.clear[lang]}</button>
      <button type="button" className="mission-exit" aria-pressed={marked}
        onClick={() => act('mark')}>{copy.mark[lang]}</button>
    </div>
    {marked && <strong>{copy.marked[lang]}</strong>}
  </section>;
}
