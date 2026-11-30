import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CurriculumIndex } from './index';
import { loadSyntheticPackage } from './ingest';
import { lexicalTokens, retrieveCurriculum } from './retrieve';
import type { RetrievalQuery } from './types';

const fixture = readFileSync(new URL('../../fixtures/education/curriculum.v1.synthetic.json', import.meta.url), 'utf8');
const indexFor = (value: unknown = JSON.parse(fixture)) => new CurriculumIndex(loadSyntheticPackage(JSON.stringify(value)));
const query = (extra: Partial<RetrievalQuery> = {}): RetrievalQuery => ({
  subjectId: 'demo:subject:science', chapterId: 'demo:chapter:lamp-globe', topicId: 'demo:topic:lamp-globe-model',
  conceptId: 'demo:concept:lit-side', objectiveId: 'demo:objective:describe-light',
  studentQuestion: 'Which side faces the lamp?', requestedLanguage: 'en', strategy: 'new_concept', ...extra,
});

test('exact scope is enforced before ranking and excludes unrelated evidence', () => {
  const index = indexFor();
  const result = retrieveCurriculum(index, query());
  assert.equal(result.availability, 'synthetic');
  assert.ok(result.evidence.length > 0);
  assert.ok(result.evidence.every((item) => item.topicId === query().topicId
    && item.objectiveIds.includes(query().objectiveId!) && item.conceptIds.includes(query().conceptId!)));
  assert.ok(result.evidence.every((item) => !item.text.includes('event card')));
  assert.throws(() => retrieveCurriculum(index, query({ subjectId: 'demo:subject:history' })), /authorized chain/);
  assert.throws(() => retrieveCurriculum(index, query({ conceptId: 'demo:concept:card-order' })), /outside the authorized topic/);
  assert.throws(() => retrieveCurriculum(index, query({ objectiveId: 'demo:objective:order-cards' })), /outside the authorized topic/);
  assert.throws(() => retrieveCurriculum(index, query({ studentQuestion: 'x'.repeat(2_001) })), /oversized query/);
});

test('objective-specific absence and missing language return unavailable', () => {
  const index = indexFor();
  const missing = retrieveCurriculum(index, query({ conceptId: 'demo:concept:turning-model',
    objectiveId: 'demo:objective:describe-turning' }));
  assert.equal(missing.availability, 'unavailable');
  assert.deepEqual(missing.evidence, []);
  const value = JSON.parse(fixture) as Record<string, any>;
  value.records = value.records.filter((record: any) => record.topicId !== query().topicId || record.language !== 'mr');
  const enOnly = indexFor(value);
  assert.equal(retrieveCurriculum(enOnly, query({ requestedLanguage: 'mr' })).availability, 'unavailable');
  const mixed = retrieveCurriculum(enOnly, query({ requestedLanguage: 'mixed' }));
  assert.equal(mixed.availability, 'unavailable');
  assert.equal(mixed.audit.reason, 'missing_language');
});

test('English, Marathi and mixed retrieval use bounded local tokenization', () => {
  const index = indexFor();
  assert.deepEqual(lexicalTokens('Lamp lamp!'), ['lamp', 'lamp']);
  assert.deepEqual(lexicalTokens('स्थिर दिवा'), ['स्थिर', 'दिवा']);
  const mr = retrieveCurriculum(index, query({ requestedLanguage: 'mr', studentQuestion: 'स्थिर दिवा कोणत्या बाजूला आहे?' }));
  assert.equal(mr.availability, 'synthetic');
  assert.ok(mr.evidence.every((record) => record.language === 'mr'));
  const mixed = retrieveCurriculum(index, query({ requestedLanguage: 'mixed' }));
  assert.deepEqual(new Set(mixed.evidence.map((record) => record.language)), new Set(['en', 'mr']));
  assert.deepEqual(mixed.questions, []);
});

test('lexical tie-breaking is stable and duplicate passages are suppressed', () => {
  const value = JSON.parse(fixture) as Record<string, any>;
  const base = value.records.find((record: any) => record.recordKey === 'demo:knowledge:lamp-evidence-en');
  value.records.push({ ...base, recordKey: 'demo:knowledge:lamp-evidence-duplicate' });
  value.records.push({ ...base, recordKey: 'demo:knowledge:lamp-evidence-z', text: 'The fixed lamp lights the marked side.' });
  value.records.push({ ...base, recordKey: 'demo:knowledge:lamp-evidence-a', text: 'The fixed lamp lights one marked side.' });
  const index = indexFor(value);
  const result = retrieveCurriculum(index, query({ studentQuestion: 'fixed lamp marked side' }));
  assert.equal(result.evidence.filter((record) => record.text === base.text).length, 1);
  assert.equal(result.evidence[0].recordKey, 'demo:knowledge:lamp-evidence-a');
  const first = retrieveCurriculum(index, query({ studentQuestion: 'fixed lamp marked side' })).evidence.map((record) => record.recordKey);
  const second = retrieveCurriculum(index, query({ studentQuestion: 'fixed lamp marked side' })).evidence.map((record) => record.recordKey);
  assert.deepEqual(first, second);
});

test('evidence, reference, question and hint limits are enforced', () => {
  const value = JSON.parse(fixture) as Record<string, any>;
  const base = value.records.find((record: any) => record.recordKey === 'demo:knowledge:lamp-evidence-en');
  for (let i = 0; i < 8; i++) value.records.push({ ...base, recordKey: `demo:knowledge:lamp-extra-${i}`,
    text: `lamp ${i} ` + 'x'.repeat(690) });
  const index = indexFor(value);
  const result = retrieveCurriculum(index, query());
  assert.ok(result.evidence.length <= 4);
  assert.ok(result.evidence.reduce((total, record) => total + record.text.length, 0) <= 2_400);
  assert.deepEqual(result.references, []);
  assert.ok(result.hints.some((record) => record.kind === 'hint' && record.hintLevel === 1));
  assert.ok(result.questions.some((record) => record.questionId === 'demo:question:lamp-check-en'));
  assert.ok(result.questions.length <= 6);
  assert.ok(index.recordsFor('subject', 'demo:subject:science').length > 0);
  assert.ok(index.recordsFor('kind', 'question').length > 0);
});
