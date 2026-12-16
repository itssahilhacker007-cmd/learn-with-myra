import React from 'react';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { Progress } from '../../src/student/progress/Progress';
import type { ProgressState } from '../../src/student/progress/progressState';

const subject = { subjectId: 'demo:subject:a' as const, label: 'Science', chapters: [] };
const scope = { selected: subject.subjectId, subjects: [subject] };
const goals = (['not_started','in_progress','practiced','mastered',undefined] as const).map((state, i) =>
  ({ objectiveId: ('demo:objective:g' + i) as `demo:objective:${string}`, description: 'प्रकाश <script> & ' + i, state }));
const view = { subject, hasRecords: true, hasGoals: true,
  chapters: [{ id: 'a', title: 'Chapter one', topics: [{ id: 't', title: 'Topic one', goals }] }] };
function render(state: ProgressState) {
  const noop = () => undefined;
  return renderToStaticMarkup(<Progress heading={null} home={noop} owner={{
    snapshot: () => state, subscribe: () => noop, select: noop, refresh: noop, open: noop, leave: noop, dispose: noop,
  }}/>);
}

test('static dashboard preserves curriculum descriptions, hierarchy, distinct evidence and safe controls', () => {
  const html = render({ ...scope, status: 'ready', view });
  for (const text of ['My Progress','<select','Subject','Refresh','Back to Home','<h2>Science','<h3>Chapter one',
    '<h4>Topic one','प्रकाश &lt;script&gt; &amp;', 'Not started yet','Learning in progress','Practiced',
    'Mastery demonstrated','No progress recorded yet','role="status"']) assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /<main|<script>|revision|score|%|recommend|streak|ranking|demo:objective/i);
});

test('static dashboard distinguishes no records, no curriculum, access loss, and service failure', () => {
  assert.match(render({ ...scope, status: 'ready', view: { ...view, hasRecords: false } }), /No progress recorded yet for this subject/);
  assert.match(render({ ...scope, status: 'ready', view: { ...view, hasGoals: false, chapters: [] } }), /no learning goals/);
  assert.match(render({ ...scope, status: 'noSubjects' }), /No subjects/);
  for (const reason of ['learner','launch','curriculum','temporary','missing','unavailable'] as const) {
    const html = render({ subjects: [], status: 'unavailable', reason });
    assert.match(html, /unavailable|cannot be accessed|could not be verified/);
    assert.doesNotMatch(html, /No progress recorded|Science/);
  }
});

test('static loading and refreshing announce busy state and previous information', () => {
  const loading = render({ ...scope, status: 'loading' });
  assert.match(loading, /Loading your learning record/);
  assert.match(loading, /aria-disabled="true"/);
  const html = render({ ...scope, status: 'refreshing', view });
  assert.match(html, /Showing the previous record/);
  assert.match(html, /aria-busy="true"/);
});
