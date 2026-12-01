import { Router } from 'express';
import type { EducationApiServices } from './types';
import { learnerFor } from './context';
import { activityRunId, completeActivityRequest, query, startActivityRequest } from './validation';

export function activityRoutes(services: EducationApiServices): Router {
  const router = Router();
  router.post('/activities/start', (req, res, next) => { try {
    query(req, []);
    const input = startActivityRequest(req.body);
    res.json(services.activityService.start(learnerFor(req), input.sessionId, input.activityId, services.clock()));
  } catch (error) { next(error); } });
  router.post('/activities/:activityRunId/complete', (req, res, next) => { try {
    query(req, []);
    res.json(services.activityService.complete(learnerFor(req), activityRunId(req.params.activityRunId),
      completeActivityRequest(req.body)));
  } catch (error) { next(error); } });
  return router;
}
