import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { QuestionDelivery, QuestionId } from '../../shared/education/contracts.v1';
import { answerFor, textLimit, type Draft, type Presentation } from '../../src/student/activities/gameRenderers';
import { LearningCards } from '../../src/student/activities/renderers/LearningCards';

const objectiveId = 'demo:objective:describe-light';
const choice: QuestionDelivery = { questionId: 'demo:question:side', objectiveId,
  prompt: 'Select a side.', answerKind: 'choice', options: [
    { optionId: 'a', label: 'Near <lamp>' }, { optionId: 'b', label: 'Far' },
  ] };
const text: QuestionDelivery = { questionId: 'demo:question:describe', objectiveId,
  prompt: 'What do you see?', answerKind: 'text' };
const order: QuestionDelivery = { questionId: 'demo:question:order', objectiveId,
  prompt: 'Arrange the cards.', answerKind: 'arrangement', arrangementItems: [
    { itemId: 'x', label: 'Observe' }, { itemId: 'y', label: 'Describe' },
  ] };
const lamp: Presentation = { activityId: 'demo:activity:lamp-practice', gameId: 'demo:game:lamp-practice',
  topicId: 'demo:topic:lamp-globe-model', questions: [choice, text, order] };

function render(questions = lamp.questions, drafts = new Map<QuestionId, Draft>(), disabled = false) {
  const html = renderToStaticMarkup(<LearningCards presentation={{ ...lamp, questions }} drafts={drafts}
    disabled={disabled} onDraft={() => assert.fail('render must not emit an interaction')}/>);
  assert.doesNotMatch(html, /<main|<form|type="submit"|correct|score|mastery|unlock|expectedAnswer|demo:question:|<script/i);
  return html;
}

test('accessible choice heading, exact labels and deliberate navigation boundaries', () => {
  const html = render();
  assert.match(html, /<h2[^>]*>Lamp Practice<\/h2>.*Question 1 of 3.*Select a side\./);
  assert.match(html, /<fieldset><legend>Choose one option.*type="radio".*Near &lt;lamp&gt;.*type="radio".*Far/);
  assert.match(html, /disabled="">Previous/);
  assert.doesNotMatch(html, /disabled="">Next|checked=""/);
  assert.match(html, /0 of 3 questions answered/);
  assert.match(render([choice]), /disabled="">Next/);
});

test('choice responses use only issued IDs and controlled drafts are keyed by question', () => {
  const near = { kind: 'choice' as const, optionId: 'a' };
  assert.deepEqual(answerFor(choice, near), near);
  assert.equal(answerFor(choice, { ...near, optionId: 'unknown' }), undefined);
  assert.equal(answerFor(text, near), undefined);
  const drafts = new Map<QuestionId, Draft>([[choice.questionId, near], [text.questionId, 'नमस्कार']]);
  assert.match(render(lamp.questions, drafts), /2 of 3 questions answered.*checked="".*Selected/);
  assert.match(render([text, order, choice], drafts), /2 of 3 questions answered.*नमस्कार/);
  drafts.set(choice.questionId, { ...near, optionId: 'unknown' });
  assert.match(render(lamp.questions, drafts), /1 of 3 questions answered/);
  assert.doesNotMatch(render(lamp.questions, drafts), /checked=""/);
});

test('text drafts are separate from valid answers and preserve Unicode and whitespace', () => {
  const raw = '  प्रकाश <script>light</script>  ';
  assert.deepEqual(answerFor(text, raw), { kind: 'text', text: raw });
  const html = render([text], new Map([[text.questionId, raw]]));
  assert.match(html, /<label>Your answer<textarea.*प्रकाश &lt;script&gt;light&lt;\/script&gt;  <\/textarea>/);
  assert.match(html, /1000 characters/);
  assert.ok(answerFor(text, '🌍'.repeat(500)));
  for (const value of ['', '  \n', '🌍'.repeat(500) + 'x']) {
    assert.equal(answerFor(text, value), undefined);
    const markup = render([text], new Map([[text.questionId, value]]));
    assert.match(markup, /0 of 1 question answered/);
    if (value.length > textLimit) assert.match(markup, /aria-invalid="true".*Shorten your answer/);
  }
});

test('initial order requires deliberate confirmation and a complete issued permutation', () => {
  const html = render([order]);
  assert.match(html, /0 of 1 question answered.*Observe.*Move up.*Move down.*Describe.*Keep this order/);
  assert.equal(answerFor(order, undefined), undefined);
  for (const itemIds of [[], ['x'], ['x','x'], ['x','z'], ['x','y','z']]) {
    const invalid = { kind: 'arrangement' as const, itemIds };
    assert.equal(answerFor(order, invalid), undefined);
    assert.match(render([order], new Map([[order.questionId, invalid]])), /0 of 1 question answered/);
  }
  for (const itemIds of [['x','y'], ['y','x']]) {
    const draft = { kind: 'arrangement' as const, itemIds };
    const valid = answerFor(order, draft);
    assert.deepEqual(valid, draft);
    assert.ok(valid?.kind === 'arrangement' && valid.itemIds !== itemIds);
    const review = render([order], new Map([[order.questionId, draft]]));
    assert.match(review, /1 of 1 question answered.*Order recorded/);
    assert.match(review, itemIds[0] === 'x' ? /Observe.*Describe/ : /Describe.*Observe/);
  }
});

test('disabled cards retain visible answers and disable interaction and navigation', () => {
  for (const first of [choice, text, order]) {
    const html = render([first, ...lamp.questions.filter(q => q !== first)], new Map([[text.questionId, 'Light']]), true);
    assert.match(html, first === text ? /textarea[^>]*disabled="".*Light/ : /fieldset disabled=""/);
    assert.match(html, /disabled="">Previous.*disabled="">Next/);
  }
});

test('invalid data never becomes usable and public prompts are escaped', () => {
  for (const questions of [[], [choice, choice], [{ ...text, expectedAnswer: 'hidden' }]]) {
    const html = render(questions);
    assert.match(html, /role="alert".*unavailable/);
    assert.doesNotMatch(html, /hidden|<button|<input|<textarea/);
  }
  assert.match(render([{ ...text, prompt: '<script>danger</script>' }]), /&lt;script&gt;danger&lt;\/script&gt;/);
});
