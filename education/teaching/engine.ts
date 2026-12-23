import type { TeachingResponse, VerifiedCurriculumReference } from '../../shared/education/contracts.v1';
import { LocalTeachingModel } from './localModel';
import { buildPrompt } from './prompts';
import { obviousPromptInjection, obviousUnsafeOrOverride, safeFallback } from './policy';
import { selectStrategy } from './strategies';
import { approvedCandidates, approvedQuestions, checkDeliveredLanguage, parseModelDraft, validateTeachingContext } from './validate';
import type { StrategyDecision, TeachingContext, TeachingModel, TeachingRequest } from './types';

function fallback(context: TeachingContext, kind: 'unsafe' | 'off_topic' | 'unavailable' | 'uncertain' | 'assessment',
  decision?: StrategyDecision): TeachingResponse {
  const delivered = safeFallback(context.requestedLanguage, kind);
  return {
    schemaVersion: 1,
    sessionId: context.session.sessionId, turnId: context.turnId, topicId: context.session.topicId,
    requestedLanguage: context.requestedLanguage, responseLanguage: delivered.language,
    languageFallback: context.requestedLanguage !== delivered.language,
    intent: kind === 'assessment' ? 'hint' : 'redirect',
    state: kind === 'unavailable' ? 'content_unavailable' : 'uncertain',
    explanation: delivered.text, explanationReview: 'system_fallback', verifiedRefs: [],
    ...(kind === 'assessment' && decision?.hintLevel ? { hint: { level: decision.hintLevel, text: delivered.text } } : {}),
  };
}

export class TeachingEngine {
  constructor(private readonly model: TeachingModel = new LocalTeachingModel()) {}

  async teach(context: TeachingContext, request: TeachingRequest, signal?: AbortSignal): Promise<TeachingResponse> {
    validateTeachingContext(context, request);
    if (request.scope === 'unsafe' || obviousUnsafeOrOverride(request.studentMessage)) return fallback(context, 'unsafe');
    if (request.scope === 'off_topic') return fallback(context, 'off_topic');
    const decision = selectStrategy(context, request);
    if (context.assessment.protected) {
      // The answer key and unrestricted model never enter this path.
      return fallback(context, 'assessment', { ...decision, hintLevel: Math.min(3, context.learning.hintsUsed + 1) as 1 | 2 | 3 });
    }
    if (context.contentAvailability === 'unavailable' || context.evidence.length === 0) return fallback(context, 'unavailable');
    if (context.evidence.some((item) => obviousPromptInjection(item.text))) return fallback(context, 'uncertain');

    const requiredReview = context.contentAvailability === 'verified' ? 'verified' : 'synthetic';
    const evidence = context.evidence.filter((item) => item.reviewStatus === requiredReview
      && (!request.objectiveId || item.objectiveIds.includes(request.objectiveId))).slice(0, 4);
    if (evidence.length === 0) return fallback(context, 'unavailable');
    const assetCandidates = approvedCandidates(context.assetCandidates, request);
    const activityCandidates = approvedCandidates(context.activityCandidates, request);
    const questionCandidates = approvedQuestions(context.questionCandidates, request);
    const boundedContext = { ...context, assetCandidates, activityCandidates, questionCandidates };
    const { systemInstruction, userPayload, schema, choices } = buildPrompt(boundedContext, request, decision, evidence);
    if (choices?.length === 0) return fallback(context, 'unavailable');
    try {
      signal?.throwIfAborted();
      const raw = await this.model.generate(systemInstruction, userPayload, signal, schema);
      const draft = parseModelDraft(raw, decision, assetCandidates.length, activityCandidates.length, questionCandidates.length);
      signal?.throwIfAborted();
      if (choices && !choices.includes(draft.explanation)) return fallback(context, 'uncertain');
      const wording = [draft.explanation, draft.hintText].filter(Boolean).join(' ');
      const responseLanguage = checkDeliveredLanguage(wording, draft.responseLanguage);
      if (!responseLanguage) return fallback(context, 'uncertain');
      if (responseLanguage !== context.requestedLanguage) return fallback(context, 'uncertain');
      const verifiedRefs: VerifiedCurriculumReference[] = context.contentAvailability === 'verified'
        ? context.verifiedRefs.filter((ref) => evidence.some((item) => item.reviewStatus === 'verified' && item.referenceId === ref.referenceId))
        : [];
      return {
        schemaVersion: 1,
        sessionId: context.session.sessionId, turnId: context.turnId, topicId: context.session.topicId,
        requestedLanguage: context.requestedLanguage, responseLanguage,
        languageFallback: context.requestedLanguage !== responseLanguage,
        intent: decision.intent, state: context.contentAvailability === 'verified' ? 'ready' : 'uncertain',
        explanation: draft.explanation.trim(), explanationReview: 'unreviewed_ai',
        ...(decision.hintLevel && draft.hintText ? { hint: { level: decision.hintLevel, text: draft.hintText.trim() } } : {}),
        ...(draft.questionCandidateIndex !== undefined ? { followUp: {
          questionId: questionCandidates[draft.questionCandidateIndex].questionId,
          prompt: questionCandidates[draft.questionCandidateIndex].prompt,
        } } : {}),
        ...(draft.assetCandidateIndex !== undefined ? { recommendedAssetId: assetCandidates[draft.assetCandidateIndex].id } : {}),
        ...(draft.activityCandidateIndex !== undefined ? { recommendedActivityId: activityCandidates[draft.activityCandidateIndex].id } : {}),
        verifiedRefs,
      };
    } catch {
      return fallback(context, 'uncertain');
    }
  }
}
