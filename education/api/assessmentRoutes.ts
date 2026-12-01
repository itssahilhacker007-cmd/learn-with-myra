import { Router } from 'express';
import type { ObjectiveId } from '../../shared/education/contracts.v1';
import { getOwnedSession } from '../storage/sessionRepo';
import { requireAuthorizedLearner } from '../storage/identity';
import type { EducationApiServices } from './types';
import { learnerFor } from './context';
import { fail } from './errors';
import { answer, identifier, query, sessionId } from './validation';

export function assessmentRoutes(services: EducationApiServices): Router {
  const router = Router();
  router.get('/sessions/:sessionId/questions', (req, res, next) => { try {
    const params = query(req, ['objectiveId']);
    const requestedObjective = params.has('objectiveId')
      ? identifier(params.get('objectiveId'), 'objective') as ObjectiveId : undefined;
    const id = sessionId(req.params.sessionId);
    const context = learnerFor(req);
    const session = getOwnedSession(services.db, context, id);
    if (session.state !== 'active' || services.clock() >= session.expiresAtMs) {
      fail(409, 'SESSION_NOT_ACTIVE', 'Learning session is not active.');
    }
    if (session.objectiveId && requestedObjective && session.objectiveId !== requestedObjective) {
      fail(404, 'UNKNOWN_ID', 'Resource unavailable.');
    }
    const learnerId = requireAuthorizedLearner(services.db, context);
    const outstanding = services.db.prepare(`SELECT 1 FROM question_issues WHERE learner_id = ? AND session_id = ?
      AND state = 'issued' AND issued_at_ms <= ? AND expires_at_ms > ? LIMIT 1`)
      .get(learnerId, id, services.clock(), services.clock());
    if (outstanding) fail(409, 'BUSY', 'A question is already outstanding.');
    const issued = services.db.prepare(`SELECT question_id, COUNT(*) AS count FROM question_issues
      WHERE learner_id = ? AND session_id = ? GROUP BY question_id`).all(learnerId, id) as Array<{ question_id: string; count: number }>;
    const counts = new Map(issued.map((row) => [row.question_id, row.count]));
    const definition = services.definitions.filter((item) => item.topicId === session.topicId
      && item.objectiveId === (requestedObjective ?? session.objectiveId ?? item.objectiveId))
      .sort((left, right) => (counts.get(left.questionId) ?? 0) - (counts.get(right.questionId) ?? 0)
        || left.questionId.localeCompare(right.questionId))[0];
    if (!definition) fail(404, 'UNKNOWN_ID', 'Question unavailable.');
    res.json(services.assessmentService.issue(context, id, definition.questionId, 15 * 60 * 1000));
  } catch (error) { next(error); } });
  router.post('/sessions/:sessionId/answers', (req, res, next) => { try {
    query(req, []);
    const id = sessionId(req.params.sessionId);
    const result = services.assessmentService.submit(learnerFor(req), id, answer(req.body));
    if (result.kind === 'unscored') {
      // The v1 success DTO represents graded results only. This leaves the issue untouched.
      if (result.status === 'uncertain') fail(422, 'CONTENT_UNAVAILABLE',
        'Answer could not be graded. Please clarify and retry.');
      fail(400, 'INVALID_REQUEST', 'Answer format is not valid. Please retry.');
    }
    res.json(result.response);
  } catch (error) { next(error); } });
  return router;
}
