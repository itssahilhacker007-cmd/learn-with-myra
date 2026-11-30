import type { TeachingResponse } from '../../shared/education/contracts.v1';
import { TeachingEngine } from '../teaching/engine';
import { safeFallback } from '../teaching/policy';
import { selectStrategy } from '../teaching/strategies';
import { assessKnownFacts, type FactVerdict } from './factGuard';
import { CurriculumIndex } from './index';
import { retrieveCurriculum } from './retrieve';
import { toTeachingContext } from './toTeachingContext';
import type { CurriculumTeachingInput, RetrievalAudit, RetrievalResult } from './types';

function empty(index: CurriculumIndex): RetrievalResult {
  return { availability: 'unavailable', evidence: [], facts: [], hints: [], questions: [], references: [],
    audit: { packageId: index.packageId, contentVersion: index.contentVersion, digest: index.digest,
      selectedRecordKeys: [], reason: 'insufficient_evidence' } };
}
function contradictionFallback(response: TeachingResponse): TeachingResponse {
  const safe = safeFallback(response.requestedLanguage, 'uncertain');
  return { schemaVersion: 1, sessionId: response.sessionId, turnId: response.turnId, topicId: response.topicId,
    requestedLanguage: response.requestedLanguage, responseLanguage: safe.language,
    languageFallback: response.requestedLanguage !== safe.language,
    intent: 'redirect', state: 'uncertain', explanation: safe.text,
    explanationReview: 'system_fallback', verifiedRefs: [] };
}

/** Internal orchestration only. Its audit is never a student DTO. */
export class CurriculumTeachingService {
  constructor(private readonly index: CurriculumIndex, private readonly engine: TeachingEngine = new TeachingEngine()) {}

  async teach(input: CurriculumTeachingInput): Promise<{ response: TeachingResponse; audit: RetrievalAudit; factVerdict: FactVerdict }> {
    const { backend, request, signal } = input;
    const noEvidence = empty(this.index);
    const initial = toTeachingContext(this.index, backend, request, noEvidence);
    if (backend.assessment.protected) {
      // The answer key and unrestricted retrieval/model paths are not entered.
      return { response: await this.engine.teach(initial, request, signal),
        audit: noEvidence.audit, factVerdict: { status: 'unknown' } };
    }
    const strategy = selectStrategy(initial, request).strategy;
    const result = retrieveCurriculum(this.index, {
      subjectId: backend.subjectId, chapterId: backend.chapterId, topicId: backend.session.topicId,
      conceptId: request.conceptId, objectiveId: request.objectiveId,
      studentQuestion: request.studentMessage, requestedLanguage: backend.session.requestedLanguage,
      misconceptionCode: backend.learning.misconceptionCode, strategy,
    });
    const context = toTeachingContext(this.index, backend, request, result);
    const response = await this.engine.teach(context, request, signal);
    const factVerdict = response.explanationReview === 'unreviewed_ai'
      ? assessKnownFacts([response.explanation, response.hint?.text].filter(Boolean).join(' '), result.facts)
      : { status: 'unknown' as const };
    return { response: factVerdict.status === 'contradicted' ? contradictionFallback(response) : response,
      audit: result.audit, factVerdict };
  }
}
