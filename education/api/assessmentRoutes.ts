import { Router } from 'express';
import type { ObjectiveId } from '../../shared/education/contracts.v1';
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
    res.json(services.assessmentService.issueOrRecover(learnerFor(req), id,
      requestedObjective, services.clock(), 15 * 60 * 1000));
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
