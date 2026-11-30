import type { VerifiedCurriculumReference } from '../../shared/education/contracts.v1';
import type { TeachingContext, TeachingRequest } from '../teaching/types';
import { CurriculumIndex } from './index';
import type { BackendTeachingContext, RetrievalResult } from './types';
import { CurriculumValidationError } from './validate';

/** Backend-only bridge. Retrieval audit remains internal and never enters a model prompt. */
export function toTeachingContext(index: CurriculumIndex, backend: BackendTeachingContext,
  request: TeachingRequest, result: RetrievalResult): TeachingContext {
  const topicId = backend.session.topicId;
  index.scope({ subjectId: backend.subjectId, chapterId: backend.chapterId, topicId,
    conceptId: request.conceptId, objectiveId: request.objectiveId });
  if (result.audit.packageId !== index.packageId || result.audit.digest !== index.digest
    || result.audit.contentVersion !== index.contentVersion
    || (result.availability !== 'unavailable' && result.availability !== index.trust)
    || result.evidence.some((item) => item.topicId !== topicId)) {
    throw new CurriculumValidationError('adapter', 'retrieval provenance or topic mismatch');
  }
  const verifiedRefs = result.availability === 'verified'
    ? result.references.filter((ref): ref is VerifiedCurriculumReference => ref.verificationStatus === 'verified') : [];
  if (result.availability === 'verified' && result.references.length !== verifiedRefs.length) {
    throw new CurriculumValidationError('adapter', 'unverified reference in trusted result');
  }
  const questions = result.questions.map((record) => ({
    questionId: record.questionId!, topicId,
    objectiveId: request.objectiveId ?? record.objectiveIds[0], prompt: record.text, approved: true,
  }));
  if (questions.some((item) => !item.objectiveId)) throw new CurriculumValidationError('adapter', 'question lacks objective');
  return {
    session: structuredClone(backend.session), turnId: backend.turnId, chapterId: backend.chapterId,
    requestedLanguage: backend.session.requestedLanguage,
    concepts: index.conceptsFor(topicId).map((item) => ({ conceptId: item.conceptId, topicId, objectiveIds: item.objectiveIds })),
    objectives: index.objectivesFor(topicId).map((item) => ({ objectiveId: item.objectiveId, topicId })),
    contentAvailability: result.availability,
    evidence: result.evidence.map((item) => ({ topicId, objectiveIds: item.objectiveIds, text: item.text,
      reviewStatus: result.availability === 'verified' ? 'verified' : 'synthetic',
      ...(result.availability === 'verified' ? { referenceId: item.referenceId } : {}) })),
    verifiedRefs, questionCandidates: questions,
    assetCandidates: structuredClone(backend.assetCandidates), activityCandidates: structuredClone(backend.activityCandidates),
    learning: structuredClone(backend.learning), assessment: structuredClone(backend.assessment),
  };
}
