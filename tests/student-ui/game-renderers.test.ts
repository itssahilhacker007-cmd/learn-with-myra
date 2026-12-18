import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Established } from '../../src/student/classroom/teachingState';
import { selectRenderer, supportsLamp, lamp as mapping } from '../../src/student/activities/gameRenderers';

const base = { questionId: 'demo:question:observe', objectiveId: 'demo:objective:describe-light',
  prompt: 'Describe the model.', answerKind: 'text' };
const lamp = { activityId: 'demo:activity:lamp-practice', gameId: 'demo:game:lamp-practice',
  topicId: 'demo:topic:lamp-globe-model', questions: [base] };
const choice = { ...base, questionId: 'demo:question:select', answerKind: 'choice',
  options: [{ optionId: 'A.1', label: 'First' }, { optionId: 'B-2', label: 'Second' }] };
const order = { ...base, questionId: 'demo:question:sort', answerKind: 'arrangement',
  arrangementItems: [{ itemId: 'one', label: 'One' }, { itemId: 'two', label: 'Two' }] };

test('only the approved activity, topic and game select Lamp Practice', () => {
  const questions = [base, choice, order];
  assert.deepEqual(selectRenderer({ ...lamp, questions }), { kind: 'learning-cards', label: 'Lamp Practice', questions });
  for (const [reason, change] of [
    ['activity', { activityId: 'demo:activity:cards-practice' }],
    ['game', { gameId: 'demo:game:cards-practice', activityId: 'demo:activity:cards-practice' }],
    ['game', { gameId: 'https://invalid.example/script' }],
    ['topic', { topicId: 'demo:topic:event-cards-order' }],
    ['invalid', { renderer: '2d' }],
    ['variant', { questions: [{ ...base, answerKind: 'match' }] }],
  ] as const) {
    assert.deepEqual(selectRenderer({ ...lamp, ...change }), { kind: 'unsupported', reason });
  }
});

test('question count and unique public identities are mandatory', () => {
  const questions = Array.from({ length: 20 }, (_, i) => ({ ...base, questionId: 'demo:question:q-' + i }));
  assert.equal(selectRenderer({ ...lamp, questions }).kind, 'learning-cards');
  for (const input of [null, 1, [], {}, ...[[], null, {}, [base, base], [base, null], Array(2), [...questions, base]]
    .map(questions => ({ ...lamp, questions }))]) assert.equal(selectRenderer(input).kind, 'unsupported');
});

test('public IDs retain their full length independently of future completion grammar', () => {
  for (const length of [121, 146]) {
    const questionId = 'demo:question:' + 'a'.repeat(length);
    const result = selectRenderer({ ...lamp, questions: [{ ...base, questionId, prompt: 'x'.repeat(700) }] });
    assert.ok(result.kind === 'learning-cards');
    assert.equal(result.questions[0].questionId, questionId);
  }
});

test('a malformed or protected question rejects the entire presentation', () => {
  for (const change of [{ prompt: '  ' }, { prompt: 'x'.repeat(701) }, { prompt: 2 },
    { questionId: 'demo:question:' + 'a'.repeat(147) }, { questionId: 'demo:question:with space' },
    { questionId: 'demo:activity:a' }, { questionId: 'demo:question:' }, { objectiveId: 'demo:objective:other' },
    { options: [] }, { arrangementItems: [] }, { expectedAnswer: 'forbidden' }, { questionIssueId: 'unexpected' },
    { evaluator: {} }, { answerKind: 'choice' }, { answerKind: 'arrangement' }]) {
    assert.equal(selectRenderer({ ...lamp, questions: [choice, { ...base, ...change }] }).kind, 'unsupported');
  }
});

for (const [question, collection, key] of [
  [choice, 'options', 'optionId'], [order, 'arrangementItems', 'itemId'],
] as const) {
  test(question.answerKind + ' enforces exact nested projections, sizes and unique IDs', () => {
    const items = Array.from({ length: 12 }, (_, i) => ({ [key]: String(i).padStart(160, '_'), label: 'x'.repeat(200) }));
    const select = (values: unknown) => selectRenderer({ ...lamp, questions: [{ ...question, [collection]: values }] }).kind;
    assert.equal(select(items), 'learning-cards');
    for (const bad of [null, {}, [], [items[0]], [...items, { [key]: 'last', label: 'Last' }],
      [items[0], items[0]], [items[0], null], [items[0], { [key]: 'x', label: 'B', privateRule: true }]]) {
      assert.equal(select(bad), 'unsupported');
    }
    for (const change of [{ [key]: '' }, { [key]: 'x'.repeat(161) }, { [key]: 'a/b' }, { label: ' ' },
      { label: 'x'.repeat(201) }, { label: 4 }]) {
      assert.equal(select([items[0], { ...items[1], ...change }]), 'unsupported');
    }
  });
}

test('discovery requires every approved classroom relationship, including objective membership', () => {
  const topic = { topicId: 'demo:topic:lamp-globe-model' as const, title: 'Model', objectiveIds: [mapping.objectiveId] };
  const chapter = { chapterId: mapping.chapterId, label: 'Lamp' };
  const objective = { topicId: topic.topicId, objectiveId: mapping.objectiveId, description: 'Observe' };
  const concept = { topicId: topic.topicId, conceptId: 'demo:concept:light' as const, label: 'Light' };
  const room: Established = { status: 'established',
    session: { sessionId: 'session:00000000-0000-4000-8000-000000000001', topicId: topic.topicId,
      requestedLanguage: 'en', state: 'active', startedAt: '2026-01-01T00:00:00.000Z' },
    context: { page: { level: 'topic', topic, chapter, subject: { subjectId: mapping.subjectId, label: 'Science', chapters: [chapter] } },
      detail: { ...topic, chapterId: chapter.chapterId, concepts: [concept], objectives: [objective], lessonIds: [], references: [] } } };
  assert.equal(supportsLamp(room), true);
  for (const field of ['subject','chapter','topic','objective','session','detail','membership'] as const) {
    const other = structuredClone(room);
    const { page, detail } = other.context;
    if (field === 'subject') page.subject.subjectId = 'demo:subject:history';
    if (field === 'chapter') page.chapter.chapterId = 'demo:chapter:event-cards';
    if (field === 'topic') page.topic.topicId = 'demo:topic:event-cards-order';
    if (field === 'objective') detail.objectives = [];
    if (field === 'session') other.session.topicId = 'demo:topic:other';
    if (field === 'detail') detail.chapterId = 'demo:chapter:other';
    if (field === 'membership') page.topic.objectiveIds = [];
    assert.equal(supportsLamp(other), false);
  }
});
