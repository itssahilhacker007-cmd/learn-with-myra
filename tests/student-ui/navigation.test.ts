import assert from 'node:assert/strict';
import { test } from 'node:test';
import { catalogParent, chooseChapter, chooseSubject, chooseTopic, destinations, initialDestination, isAvailable, selectDestination } from '../../src/student/navigation';

test('Home and Subjects are supported shell destinations', () => {
  assert.equal(initialDestination, 'Home');
  assert.equal(selectDestination(initialDestination, 'Subjects'), 'Subjects');
  assert.equal(selectDestination('Subjects', 'Subjects'), 'Subjects');
  assert.equal(selectDestination('Subjects', 'Home'), 'Home');
});

test('unknown and future destinations preserve the current page', () => {
  for (const page of ['Home', 'Subjects'] as const) {
    for (const destination of [...destinations.slice(2), 'unknown']) {
      assert.equal(isAvailable(destination), false);
      assert.equal(selectDestination(page, destination), page);
    }
  }
});

test('catalog selections follow returned relationships and Back walks each parent', () => {
  const subject = { subjectId: 'test:subject:s', label: 'Subject', chapters: [{ chapterId: 'test:chapter:c', label: 'Chapter' }] } as const;
  const catalog = { subjects: [{ ...subject, chapters: [...subject.chapters] }] };
  const selected = chooseSubject(catalog, subject.subjectId);
  assert.ok(selected?.level === 'subject');
  assert.equal(chooseSubject(catalog, 'absent'), undefined);
  assert.equal(chooseChapter(selected.subject, 'wrong'), undefined);
  const chapter = chooseChapter(selected.subject, subject.chapters[0].chapterId);
  assert.ok(chapter?.level === 'chapter');
  const data = { ...chapter.chapter, subjectId: subject.subjectId, title: 'Chapter', topics: [
    { topicId: 'test:topic:t' as const, title: 'Topic', objectiveIds: [] },
  ] };
  assert.equal(chooseTopic(chapter, { ...data, subjectId: 'other:subject:x' }, 'test:topic:t'), undefined);
  assert.equal(chooseTopic(chapter, data, 'other:topic:x'), undefined);
  const topic = chooseTopic(chapter, data, 'test:topic:t');
  assert.ok(topic?.level === 'topic');
  assert.deepEqual(catalogParent(topic), chapter);
  assert.deepEqual(catalogParent(chapter), selected);
  assert.deepEqual(catalogParent(selected), { level: 'catalog' });
});

test('Practice requires establishment and allows return to classroom', () => {
  assert.equal(selectDestination('Subjects', 'Practice'), 'Subjects');
  assert.equal(selectDestination('Classroom', 'Practice', true), 'Practice');
  assert.equal(selectDestination('Practice', 'Classroom', true), 'Classroom');
  assert.equal(isAvailable('Activities', true), false);
});

test('dashboard connection and supported activity eligibility are independent', () => {
  for (const established of [false, true]) for (const connected of [false, true]) for (const activities of [false, true]) {
    const eligibility = { connected, activities };
    assert.equal(selectDestination('Home', 'My Progress', established, eligibility), connected ? 'My Progress' : 'Home');
    assert.equal(selectDestination('Home', 'Activities', established, eligibility), established && activities ? 'Activities' : 'Home');
    assert.equal(selectDestination('My Progress', 'Practice', established, eligibility), established ? 'Practice' : 'My Progress');
    assert.equal(selectDestination('Activities', 'Home', established, eligibility), 'Home');
    assert.equal(isAvailable('Classroom', established, eligibility), established);
    assert.equal(isAvailable('Settings', established, eligibility), false);
  }
});
