import { Router } from 'express';
import type { StartSessionResponse, TopicId } from '../../shared/education/contracts.v1';
import { createLearningSession } from '../storage/sessionRepo';
import type { EducationApiServices } from './types';
import { learnerFor } from './context';
import { fail } from './errors';
import { query, startSession } from './validation';

export function sessionRoutes(services: EducationApiServices): Router {
  const router = Router();
  router.post('/sessions', (req, res, next) => { try {
    query(req, []);
    const input = startSession(req.body);
    const topic = services.curriculum.topics.find((item) => item.topicId === input.topicId);
    if (!topic) fail(404, 'UNKNOWN_ID', 'Resource unavailable.');
    const chapter = services.curriculum.chapters.find((item) => item.chapterId === topic.chapterId);
    if (!chapter) fail(503, 'CONTENT_UNAVAILABLE', 'Curriculum is unavailable.');
    const context = learnerFor(req);
    const session = createLearningSession(services.db, context, services.index, {
      subjectId: chapter.subjectId, chapterId: chapter.chapterId, topicId: input.topicId as TopicId,
      requestedLanguage: input.requestedLanguage, ...(input.lessonId ? { lessonId: input.lessonId } : {}),
    }, services.clock(), 60 * 60 * 1000,
    () => false); // The synthetic package contains no lessons.
    const result: StartSessionResponse = { sessionId: session.sessionId as StartSessionResponse['sessionId'],
      topicId: session.topicId, requestedLanguage: session.requestedLanguage,
      state: session.state, startedAt: new Date(session.startedAtMs).toISOString() };
    res.status(201).json(result);
  } catch (error) { next(error); } });
  return router;
}
