import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import type { QuestionDelivery, QuestionId } from '../../../../shared/education/contracts.v1';
import { answerFor, selectRenderer, textLimit, type Draft, type Presentation } from '../gameRenderers';

interface Props {
  presentation: Presentation;
  drafts: ReadonlyMap<QuestionId, Draft>;
  onDraft: (questionId: QuestionId, draft: Draft) => void;
  disabled?: boolean;
}

type Arrangement = Extract<QuestionDelivery, { answerKind: 'arrangement' }>;

function Ordering({ question, order, change, disabled }: {
  question: Arrangement; order?: string[]; change: (draft: Draft) => void; disabled: boolean;
}) {
  const items = question.arrangementItems;
  const ids = order ?? items.map(item => item.itemId);
  const [announcement, announce] = useState('');
  const moved = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    moved.current?.focus();
    moved.current = null;
  });

  function move(button: HTMLButtonElement, index: number, delta: number, label: string) {
    const target = index + delta;
    if (disabled || target < 0 || target >= ids.length) return;
    const next = [...ids];
    [next[index], next[target]] = [next[target], next[index]];
    moved.current = button;
    change({ kind: 'arrangement', itemIds: next });
    announce(label + ' moved to position ' + (target + 1) + ' of ' + ids.length + '.');
  }

  return <fieldset disabled={disabled}>
    <legend>Move the cards or keep the order shown.</legend>
    <ol>{ids.map((id, index) => {
      const item = items.find(entry => entry.itemId === id)!;
      return <li key={id}>
        <span dir="auto">{item.label}</span>
        <div className="card-actions">{[-1, 1].map(delta => {
          const action = delta < 0 ? 'Move up' : 'Move down';
          return <button type="button" key={delta}
            aria-label={action + ' · ' + item.label + ' · position ' + (index + 1)}
            aria-disabled={index + delta < 0 || index + delta >= ids.length}
            onClick={event => move(event.currentTarget, index, delta, item.label)}>{action}</button>;
        })}</div>
      </li>;
    })}</ol>
    <button type="button" aria-disabled={!!order} onClick={() => {
      if (order || disabled) return;
      change({ kind: 'arrangement', itemIds: ids });
      announce('Order confirmed. You can still move the cards.');
    }}>{order ? 'Order recorded' : 'Keep this order'}</button>
    <p role="status">{announcement}</p>
  </fieldset>;
}

export function LearningCards({ presentation, drafts, onDraft, disabled = false }: Props) {
  const selected = selectRenderer(presentation);
  const name = useId();
  const [current, setCurrent] = useState<QuestionId>();
  const prompt = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (current) prompt.current?.focus();
  }, [current]);

  if (selected.kind !== 'learning-cards') return <p role="alert">This activity is unavailable.</p>;
  const { questions } = selected;
  const index = Math.max(0, questions.findIndex(q => q.questionId === current));
  const question = questions[index];
  const draft = drafts.get(question.questionId);
  const answer = answerFor(question, draft);
  const count = questions.filter(q => answerFor(q, drafts.get(q.questionId))).length;
  const raw = typeof draft === 'string' ? draft : '';
  const tooLong = raw.length > textLimit;

  function change(next: Draft) {
    if (!disabled && (typeof next === 'string' ? question.answerKind === 'text' : answerFor(question, next))) {
      onDraft(question.questionId, next);
    }
  }

  return <section className="learning-cards" aria-labelledby={name}>
    <header>
      <h2 id={name}>{selected.label}</h2>
      <p role="status">{count} of {questions.length} {questions.length === 1 ? 'question' : 'questions'} answered</p>
    </header>
    <div className="card-panel" key={question.questionId}>
      <h3 tabIndex={-1} ref={prompt}>
        <span className="card-position">Question {index + 1} of {questions.length}</span>
        <bdi>{question.prompt}</bdi>
      </h3>
      {question.answerKind === 'choice' && <fieldset disabled={disabled}>
        <legend>Choose one option.</legend>
        {question.options.map(option => {
          const checked = answer?.kind === 'choice' && answer.optionId === option.optionId;
          return <label className="card-option" key={option.optionId}>
            <input type="radio" name={name} value={option.optionId} checked={checked}
              onChange={() => change({ kind: 'choice', optionId: option.optionId })}/>
            <bdi>{option.label}</bdi>
            {checked && <strong aria-hidden="true">Selected</strong>}
          </label>;
        })}
      </fieldset>}
      {question.answerKind === 'text' && <>
        <label>Your answer
          <textarea rows={4} dir="auto" disabled={disabled} value={raw} aria-describedby={name + '-limit'}
            aria-invalid={tooLong || (raw.length > 0 && !raw.trim())} onChange={event => change(event.target.value)}/>
        </label>
        <p id={name + '-limit'}>
          {raw.length} / {textLimit} characters
          <span role="status">{tooLong ? ' — Shorten your answer to fit the limit.'
            : raw.length > 0 && !raw.trim() ? ' — Enter more than spaces.' : ''}</span>
        </p>
      </>}
      {question.answerKind === 'arrangement' && <Ordering question={question}
        disabled={disabled} order={answer?.kind === 'arrangement' ? answer.itemIds : undefined} change={change}/>}
    </div>
    <div className="card-actions">
      <button type="button" disabled={disabled || index === 0}
        onClick={() => setCurrent(questions[index - 1].questionId)}>Previous</button>
      <button className="card-next" type="button" disabled={disabled || index === questions.length - 1}
        onClick={() => setCurrent(questions[index + 1].questionId)}>Next</button>
    </div>
  </section>;
}
