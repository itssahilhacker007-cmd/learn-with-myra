import express, { Router } from 'express';
import type { EducationApiServices } from './types';
import { resolveLearner } from './context';
import { catalogRoutes } from './catalogRoutes';
import { sessionRoutes } from './sessionRoutes';
import { instructionRoutes } from './instructionRoutes';
import { teachingRoutes } from './teachingRoutes';
import { assessmentRoutes } from './assessmentRoutes';
import { assetRoutes } from './assetRoutes';
import { activityRoutes } from './activityRoutes';
import { progressRoutes } from './progressRoutes';
import { educationError } from './errors';

import { voiceRoutes,type VoiceServices } from './voiceRoutes';
export function educationRouter(services: EducationApiServices,
  track: (controller: AbortController) => void, release: (controller: AbortController) => void, voice:VoiceServices): Router {
  const router = Router();
  router.use(voiceRoutes(services,voice));
  router.use(express.json({ limit: '8kb', strict: true }));
  router.use((req, res, next) => {
    if (req.method === 'POST' && !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) {
      res.status(415).json({ error: { code: 'INVALID_REQUEST', message: 'JSON is required.' } });
      return;
    }
    next();
  });
  router.use(resolveLearner(services));
  router.use(catalogRoutes(services));
  router.use(sessionRoutes(services));
  router.use(teachingRoutes(services, track, release));
  router.use(instructionRoutes(services, track, release));
  router.use(assessmentRoutes(services));
  router.use(assetRoutes(services));
  router.use(activityRoutes(services));
  router.use(progressRoutes(services));
  router.use(educationError);
  return router;
}
