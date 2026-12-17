import React from 'react';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { TeacherCharacter } from '../../src/student/character/TeacherCharacter';
import { characterState, type CharacterState } from '../../src/student/character/characterState';

const render = (presentation: CharacterState) => renderToStaticMarkup(<TeacherCharacter presentation={presentation}/>);

test('hidden is absent and unavailable or protected stays visually neutral', () => {
  assert.equal(render('hidden'), '');
  assert.equal(render('unavailable'), render('neutral'));
  assert.equal(render('protected'), render('neutral'));
  assert.doesNotMatch(render('neutral'), /Preparing/);
});

test('one accessible static illustration, no focus, status, media, resources or educational claims', () => {
  for (const state of ['neutral', 'preparing', 'protected', 'unavailable'] as const) {
    const html = render(state);
    assert.match(html, /Synthetic teacher placeholder/);
    assert.match(html, /focusable="false".*role="img" aria-label="Temporary illustration of MISS. MYRA/);
    assert.match(html, /<strong aria-hidden="true">MISS. MYRA/);
    assert.equal(html.match(/<svg/g)?.length, 1);
    assert.doesNotMatch(html, /<main|<audio|<video|<img|<animate|<button|tabindex|autofocus|aria-live|role="status"|href=|src=|https?:|file:|speaking|talking|mastery|correct|failed/i);
    assert.equal(html.includes('Preparing a response.'), state === 'preparing');
  }
});

test('the teacher never interpolates learner messages or session details', () => {
  const presentation = characterState({ status: 'message', outcome: 'pending', exchange: {
    session: { sessionId: 'session:private', topicId: 'demo:topic:t', startedAt: '', state: 'active', requestedLanguage: 'en' },
    request: { message: '<script>private</script>', clientRequestId: 'private' }, started: 0, wallStart: 0,
  } });
  assert.doesNotMatch(render(presentation), /script|private|session:/);
});
