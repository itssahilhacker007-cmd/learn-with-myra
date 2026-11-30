import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CurriculumIndex } from './index';
import { loadSyntheticPackage, publishPackage, stagePackage } from './ingest';
import { retrieveCurriculum } from './retrieve';
import { toTeachingContext } from './toTeachingContext';
import type { TrustedApproval } from './types';
import { validateCurriculumPackage } from './validate';

const fixture = readFileSync(new URL('../../fixtures/education/curriculum.v1.synthetic.json', import.meta.url), 'utf8');
const copy = () => JSON.parse(fixture) as Record<string, any>;
const expectInvalid = (change: (value: Record<string, any>) => void, message: RegExp) => {
  const value = copy(); change(value);
  assert.throws(() => validateCurriculumPackage(value), message);
};

export function fictionalReviewedForTests(): { bytes: string; approval: (digest: string) => TrustedApproval } {
  const value = JSON.parse(fixture.replaceAll('demo:', 'lab:')) as Record<string, any>;
  value.namespace = 'lab'; value.publicationStatus = 'candidate';
  for (const source of value.sourceCatalog) {
    source.fictional = false;
    source.title = 'Fictional reviewer test note';
    source.rightsEvidenceId = 'fictional-test-rights';
  }
  for (const record of value.records) {
    record.publicationStatus = 'candidate'; record.verificationStatus = 'verified';
    record.referenceId = record.recordKey.replace(':knowledge:', ':reference:');
    record.review = { reviewerId: 'fictional-test-reviewer', reviewedByRole: 'curriculum_reviewer',
      reviewedAt: '2026-01-01T00:00:00Z', language: record.language };
  }
  const bytes = JSON.stringify(value);
  return { bytes, approval: (digest) => ({
    packageId: value.packageId, packageDigest: digest, contentVersion: value.contentVersion,
    recordVersions: Object.fromEntries(value.records.map((record: any) => [record.recordKey, record.recordVersion])),
    reviewer: { id: 'fictional-test-reviewer', role: 'curriculum_reviewer', reviewedAt: '2026-01-02T00:00:00Z' },
    rightsEvidenceIds: ['fictional-test-rights'], publicationId: 'fictional-test-publication',
  }) };
}

test('valid fictional development package stages and indexes immutably', () => {
  const staged = stagePackage(fixture);
  const snapshot = loadSyntheticPackage(fixture);
  assert.equal(snapshot.trust, 'synthetic');
  assert.equal(snapshot.package.topics.length, 2);
  assert.equal(snapshot.package.records.length, 20);
  assert.ok(Object.isFrozen(staged.package.records[0]));
  assert.ok(Object.isFrozen(snapshot.package.records[0]));
  const index = new CurriculumIndex(snapshot);
  const first = index.recordsFor('topic', 'demo:topic:lamp-globe-model')[0];
  first.text = 'Changed outside the index';
  assert.notEqual(index.recordsFor('topic', 'demo:topic:lamp-globe-model')[0].text, first.text);
  assert.throws(() => new CurriculumIndex({ ...snapshot }));
});

test('unknown fields, duplicate IDs and malformed or oversized records fail closed', () => {
  expectInvalid((p) => { p.extra = true; }, /unexpected field extra/);
  expectInvalid((p) => { p.records[0].answerKey = 'secret'; }, /unexpected field answerKey/);
  expectInvalid((p) => { p.records.push({ ...p.records[0] }); }, /duplicate identifier/);
  expectInvalid((p) => { p.records[0].text = 'x'.repeat(701); }, /at most 700/);
  expectInvalid((p) => { p.records[0].language = 'cloud'; }, /expected en\|mr/);
  assert.throws(() => stagePackage(' '.repeat(512 * 1024 + 1)), /byte limit exceeded/);
});

test('broken parent, cross-topic and source relationships are rejected', () => {
  expectInvalid((p) => { p.chapters[0].subjectId = p.subjects[1].subjectId; p.topics[0].chapterId = 'demo:chapter:missing'; }, /unknown chapter/);
  expectInvalid((p) => { p.concepts[0].objectiveIds = ['demo:objective:order-cards']; }, /another topic/);
  expectInvalid((p) => { p.records[0].conceptIds = ['demo:concept:card-order']; }, /another topic/);
  expectInvalid((p) => { p.records[0].sourceId = 'demo:source:event-note'; }, /another chapter/);
  expectInvalid((p) => { p.records[0].topicId = 'demo:topic:missing'; }, /unknown topic/);
});

test('source provenance and review metadata cannot be malformed or self-approved', () => {
  expectInvalid((p) => { p.sourceCatalog[0].edition = ''; }, /edition/);
  expectInvalid((p) => { p.sourceCatalog[0].location = {}; }, /page or section/);
  expectInvalid((p) => { p.sourceCatalog[0].languages = ['en']; }, /source does not support record language/);
  expectInvalid((p) => { delete p.sourceCatalog[0].rightsEvidenceId; }, /rightsEvidenceId/);
  expectInvalid((p) => { p.records[0].review = { reviewedByRole: 'curriculum_reviewer' }; }, /synthetic record cannot have review/);
  expectInvalid((p) => { p.records[0].verificationStatus = 'verified'; }, /synthetic material cannot claim verification/);
  const claim = copy(); claim.publicationStatus = 'published';
  for (const record of claim.records) record.publicationStatus = 'published';
  const staged = stagePackage(JSON.stringify(claim));
  assert.throws(() => loadSyntheticPackage(JSON.stringify(claim)), /not a synthetic development package/);
  assert.throws(() => publishPackage(staged, { lookup: () => undefined }), /synthetic or unreviewed/);
});

test('fictional registry test double binds exact digest, versions, reviewer and rights', () => {
  const testData = fictionalReviewedForTests();
  const staged = stagePackage(testData.bytes);
  const approval = testData.approval(staged.digest);
  const forged = { package: { ...staged.package, records: staged.package.records.map((record, i) => i === 0
    ? { ...record, text: 'Changed after hashing.' } : record) }, digest: staged.digest };
  assert.throws(() => publishPackage(forged, { lookup: () => approval }), /staging provenance missing/);
  assert.throws(() => publishPackage(staged, { lookup: () => ({ ...approval, packageDigest: '0'.repeat(64) }) }), /approval missing or mismatched/);
  assert.throws(() => publishPackage(staged, { lookup: () => ({ ...approval, contentVersion: '2.0.0' }) }), /approval missing or mismatched/);
  assert.throws(() => publishPackage(staged, { lookup: () => ({ ...approval, recordVersions: {} }) }), /record version/);
  assert.throws(() => publishPackage(staged, { lookup: () => ({ ...approval, rightsEvidenceIds: [] }) }), /rights approval/);
  const published = publishPackage(staged, { lookup: () => approval });
  assert.equal(published.trust, 'verified');
  assert.ok(Object.isFrozen(published.package.records[0]));
  assert.equal(new CurriculumIndex(published).trust, 'verified');
  const verifiedIndex = new CurriculumIndex(published);
  const retrieved = retrieveCurriculum(verifiedIndex, {
    subjectId: 'lab:subject:science', chapterId: 'lab:chapter:lamp-globe', topicId: 'lab:topic:lamp-globe-model',
    conceptId: 'lab:concept:lit-side', objectiveId: 'lab:objective:describe-light',
    studentQuestion: 'Which side faces the lamp?', requestedLanguage: 'en', strategy: 'new_concept',
  });
  assert.equal(retrieved.availability, 'verified');
  assert.ok(retrieved.references.length > 0);
  assert.ok(retrieved.references.every((ref) => ref.verificationStatus === 'verified'
    && ref.chapterId === 'lab:chapter:lamp-globe' && ref.source.edition === 'demo-only-1'
    && ref.reviewedByRole === 'curriculum_reviewer'));
  const adapted = toTeachingContext(verifiedIndex, {
    session: { sessionId: 'session:fictional-review', topicId: 'lab:topic:lamp-globe-model',
      requestedLanguage: 'en', state: 'active', startedAt: '2026-01-01T00:00:00Z' },
    turnId: 'turn:fictional-review', subjectId: 'lab:subject:science', chapterId: 'lab:chapter:lamp-globe',
    learning: { lastAnswer: 'unknown', hintsUsed: 0, difficulty: 1 }, assessment: { protected: false },
    assetCandidates: [], activityCandidates: [],
  }, { purpose: 'introduce', conceptId: 'lab:concept:lit-side', objectiveId: 'lab:objective:describe-light',
    studentMessage: 'Fictional test question', scope: 'in_scope' }, retrieved);
  assert.equal(adapted.contentAvailability, 'verified');
  assert.ok(adapted.verifiedRefs.length > 0);
  assert.ok(adapted.evidence.every((item) => item.reviewStatus === 'verified' && item.referenceId));
});

test('production-shaped records still require consistent review metadata before staging', () => {
  const value = JSON.parse(fictionalReviewedForTests().bytes) as Record<string, any>;
  delete value.records[0].review;
  assert.throws(() => stagePackage(JSON.stringify(value)), /needs reference and review/);
  value.records[0].review = { reviewerId: 'fictional-test-reviewer', reviewedByRole: 'curriculum_reviewer',
    reviewedAt: '2026-01-01T00:00:00Z', language: 'mr' };
  assert.throws(() => stagePackage(JSON.stringify(value)), /inconsistent review metadata/);
});
