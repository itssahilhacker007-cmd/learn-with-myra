import { Router, type Request, type Response, type NextFunction } from 'express';
import { getOwnedSession } from '../storage/sessionRepo';
import type { TeachingRequest } from '../teaching/types';
import type { EducationApiServices } from './types';
import { learnerFor } from './context';
import { ApiFailure, fail } from './errors';
import { message, query, sessionId, teaching } from './validation';

export function teachingRoutes(services: EducationApiServices, track: (controller: AbortController) => void,
  release: (controller: AbortController) => void): Router {
  const router = Router();
  async function invoke(req: Request, res: Response, next: NextFunction, explicit: boolean): Promise<void> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    const disconnected = () => { if (!res.writableEnded) controller.abort(); };
    res.once('close', disconnected);
    try {
      query(req, []);
      const id = sessionId(req.params.sessionId);
      const context = learnerFor(req);
      const session = getOwnedSession(services.db, context, id);
      if (session.state !== 'active' || services.clock() >= session.expiresAtMs) {
        fail(409, 'SESSION_NOT_ACTIVE', 'Learning session is not active.');
      }
      const chapter = services.curriculum.chapters.find((item) => item.chapterId === session.chapterId);
      if (!chapter) fail(503, 'CONTENT_UNAVAILABLE', 'Curriculum is unavailable.');
      const explicitBody = explicit ? teaching(req.body) : undefined;
      const messageBody = explicit ? undefined : message(req.body);
      const request: TeachingRequest = explicitBody ? {
        purpose: explicitBody.intent, conceptId: explicitBody.conceptId,
        studentMessage: explicitBody.intent === 'hint'
          ? `Please give approved hint level ${explicitBody.hintLevel ?? 1} for this concept.`
          : 'Please explain this concept.', scope: 'in_scope',
      } : { purpose: 'explain', studentMessage: messageBody!.message, scope: 'in_scope' };
      if (explicitBody && !services.curriculum.concepts.some((concept) => concept.conceptId === explicitBody.conceptId
        && concept.topicId === session.topicId)) fail(404, 'UNKNOWN_ID', 'Resource unavailable.');
      const policy = { subjectId: chapter.subjectId,
        learning: { lastAnswer: 'unknown' as const, hintsUsed: explicitBody?.intent === 'hint'
          ? (explicitBody.hintLevel ?? 1) - 1 : 0, difficulty: 1 as const },
        assessment: { protected: false }, assetCandidates: [], activityCandidates: [] };
      const hintLevel = explicitBody?.intent === 'hint' ? explicitBody.hintLevel ?? 1 : undefined;
      const preferred = session.requestedLanguage === 'mr' ? 'mr' : 'en';
      const hints = hintLevel === undefined ? [] : services.index.recordsFor('concept', explicitBody!.conceptId)
        .filter((record) => record.kind === 'hint' && record.hintLevel === hintLevel
          && record.topicId === session.topicId && record.publicationStatus === 'development'
          && record.verificationStatus === 'synthetic');
      const chosenHint = hints.find((record) => record.language === preferred) ?? hints[0];
      if (hintLevel !== undefined && !chosenHint) fail(503, 'CONTENT_UNAVAILABLE', 'Approved hint is unavailable.');
      const teacher = hintLevel === undefined ? services.teacher : { teach: async (input: Parameters<typeof services.teacher.teach>[0]) => {
        if (input.backend.assessment.protected) return services.teacher.teach(input);
        const chosen = chosenHint!;
        return { response: { schemaVersion: 1 as const,
          sessionId: input.backend.session.sessionId, turnId: input.backend.turnId,
          topicId: session.topicId, requestedLanguage: session.requestedLanguage,
          responseLanguage: chosen.language,
          languageFallback: chosen.language !== session.requestedLanguage,
          intent: 'hint' as const, state: 'ready' as const, explanation: chosen.text,
          explanationReview: 'system_fallback' as const,
          hint: { level: hintLevel, text: chosen.text }, verifiedRefs: [] } };
      } };
      track(controller);
      const result = explicitBody
        ? await services.learning.handleExplicitTeachingAction(context, services.index, teacher,
          id, request, policy, controller.signal)
        : await services.learning.handleTeachingMessage(context, services.index, services.teacher,
          id, messageBody!.clientRequestId, request, policy, controller.signal);
      res.json(result);
    } catch (error) {
      next(controller.signal.aborted
        ? new ApiFailure(504, 'TIMEOUT', 'Local teaching timed out.') : error);
    } finally {
      clearTimeout(timeout);
      res.off('close', disconnected);
      release(controller);
    }
  }
  router.post('/sessions/:sessionId/messages', (req, res, next) => { void invoke(req, res, next, false); });
  router.post('/sessions/:sessionId/teaching', (req, res, next) => { void invoke(req, res, next, true); });
  return router;
}
