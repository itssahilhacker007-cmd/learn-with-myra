import type { CurriculumReference } from '../../shared/education/contracts.v1';
import type { TeachingStrategy } from '../teaching/types';
import { CurriculumIndex } from './index';
import { CURRICULUM_LIMITS, type KnowledgeRecord, type RetrievalQuery, type RetrievalResult } from './types';
import { CurriculumValidationError } from './validate';

/** Simple bounded lexical tie-breaker: English word groups and Devanagari groups, no stemming or translation. */
export function lexicalTokens(text: string): string[] {
  return (text.normalize('NFKC').toLowerCase().match(/[a-z0-9]+|[\u0900-\u097f]+/gu) ?? [])
    .slice(0, CURRICULUM_LIMITS.lexicalTokens);
}
function normalized(text: string): string { return text.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim(); }
function lexicalScore(question: Set<string>, text: string): number {
  let count = 0;
  for (const token of new Set(lexicalTokens(text))) if (question.has(token)) count++;
  return count;
}
function strategyKind(strategy: TeachingStrategy, kind: KnowledgeRecord['kind']): number {
  if (strategy === 'progressive_hint') return kind === 'hint' ? 1 : 0;
  if (strategy === 'check_understanding' || strategy === 'follow_up') return kind === 'question' ? 1 : 0;
  if (strategy === 'misconception_correction') return kind === 'misconception' ? 1 : 0;
  return kind === 'evidence' || kind === 'fact' ? 1 : 0;
}
function compare(a: KnowledgeRecord, b: KnowledgeRecord, query: RetrievalQuery, words: Set<string>): number {
  const rank = (record: KnowledgeRecord): number[] => [
    Number(Boolean(query.objectiveId && record.objectiveIds.includes(query.objectiveId))),
    Number(Boolean(query.conceptId && record.conceptIds.includes(query.conceptId))),
    Number(Boolean(query.misconceptionCode && record.misconceptionCode === query.misconceptionCode)),
    strategyKind(query.strategy, record.kind), lexicalScore(words, record.text),
  ];
  const left = rank(a); const right = rank(b);
  for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return right[i] - left[i];
  return a.recordKey.localeCompare(b.recordKey, 'en');
}
function dedupe(records: KnowledgeRecord[]): KnowledgeRecord[] {
  const keys = new Set<string>(); const texts = new Set<string>();
  return records.filter((record) => {
    const text = normalized(record.text);
    if (keys.has(record.recordKey) || texts.has(text)) return false;
    keys.add(record.recordKey); texts.add(text); return true;
  });
}

export function retrieveCurriculum(index: CurriculumIndex, query: RetrievalQuery): RetrievalResult {
  // Scope is validated before the student question is inspected or scored.
  index.scope(query);
  if (typeof query.studentQuestion !== 'string' || query.studentQuestion.length > CURRICULUM_LIMITS.queryChars
    || !['en', 'mr', 'mixed'].includes(query.requestedLanguage)
    || (query.misconceptionCode !== undefined && query.misconceptionCode.length > 80)) {
    throw new CurriculumValidationError('retrieval.query', 'invalid or oversized query');
  }
  const audit = (reason: RetrievalResult['audit']['reason'], selectedRecordKeys: KnowledgeRecord['recordKey'][] = []) => ({
    packageId: index.packageId, contentVersion: index.contentVersion, digest: index.digest, selectedRecordKeys, reason,
  });
  const unavailable = (reason: RetrievalResult['audit']['reason']): RetrievalResult => ({
    availability: 'unavailable', evidence: [], facts: [], hints: [], questions: [], references: [], audit: audit(reason),
  });
  const words = new Set(lexicalTokens(query.studentQuestion));
  const languages = query.requestedLanguage === 'mixed' ? ['en', 'mr'] : [query.requestedLanguage];
  const scoped = index.recordsFor('topic', query.topicId).filter((record) =>
    languages.includes(record.language)
    && (!query.objectiveId || record.objectiveIds.includes(query.objectiveId))
    && (!query.conceptId || record.conceptIds.includes(query.conceptId)));
  const ordered = dedupe(scoped.sort((a, b) => compare(a, b, query, words)));
  const eligibleEvidence = ordered.filter((record) => record.kind === 'evidence' || record.kind === 'fact');
  if (eligibleEvidence.length === 0) return unavailable('insufficient_evidence');
  if (query.requestedLanguage === 'mixed' && !['en', 'mr'].every((language) =>
    eligibleEvidence.some((record) => record.language === language))) return unavailable('missing_language');
  const evidence: KnowledgeRecord[] = [];
  let usedCharacters = 0;
  const take = (record: KnowledgeRecord) => {
    if (evidence.some((item) => item.recordKey === record.recordKey)
      || evidence.length >= CURRICULUM_LIMITS.evidenceCount
      || usedCharacters + record.text.length > CURRICULUM_LIMITS.evidenceChars) return;
    evidence.push(record); usedCharacters += record.text.length;
  };
  if (query.requestedLanguage === 'mixed') {
    for (const language of ['en', 'mr']) take(eligibleEvidence.find((record) => record.language === language)!);
  }
  for (const record of eligibleEvidence) take(record);
  if (evidence.length === 0) return unavailable('insufficient_evidence');
  const facts = ordered.filter((record) => record.kind === 'fact').slice(0, 6);
  const hints = ordered.filter((record) => record.kind === 'hint').slice(0, CURRICULUM_LIMITS.hints);
  // Mixed-language exact question wording needs separate review; omit until a compatible candidate exists.
  const questions = query.requestedLanguage === 'mixed' ? []
    : ordered.filter((record) => record.kind === 'question').slice(0, CURRICULUM_LIMITS.questionCandidates);
  const references: CurriculumReference[] = [];
  if (index.trust === 'verified') {
    const seen = new Set<string>();
    for (const record of evidence) {
      if (!record.referenceId || !record.review || seen.has(record.referenceId)) continue;
      const source = index.source(record.sourceId);
      if (!source) throw new CurriculumValidationError(record.recordKey, 'verified source is missing');
      references.push({ referenceId: record.referenceId, chapterId: source.chapterId,
        source: { title: source.title, edition: source.edition, sourceKind: source.sourceKind,
          ...(source.publisher ? { publisher: source.publisher } : {}) },
        location: source.location as CurriculumReference['location'], verificationStatus: 'verified',
        reviewedAt: record.review.reviewedAt, reviewedByRole: 'curriculum_reviewer' });
      seen.add(record.referenceId);
      if (references.length >= CURRICULUM_LIMITS.references) break;
    }
  }
  return { availability: index.trust, evidence, facts, hints, questions, references,
    audit: audit('matched', evidence.map((record) => record.recordKey)) };
}
