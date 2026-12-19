import { Router } from 'express';
import { getInstruction, postInstruction } from '../instruction/controller';
import type { EducationApiServices } from './types';
import { learnerFor } from './context';
import { ApiFailure } from './errors';
import { instructionRequest, RequestValidationError, sessionId } from './validation';

function publicError(error: unknown) {
  // Preserve the controller's bounded clarification instead of treating it as a service outage.
  if (error instanceof ApiFailure && error.status === 422 && error.code === 'CONTENT_UNAVAILABLE') return error;
  if (!(error instanceof Error)) return error;
  switch (error.message) {
    case 'IDEMPOTENCY_CONFLICT': case 'Instruction request conflict': case 'Stale instructional step': case 'Instruction dependencies changed':
      return new ApiFailure(409, 'IDEMPOTENCY_CONFLICT', 'Refresh the instructional step.');
    case 'BUSY': case 'Stale instruction lease':
      return new ApiFailure(409, 'BUSY', 'A learning request is already active.');
    case 'CONTENT_UNAVAILABLE': case 'Material unavailable': case 'Changed assessment definition':
      return new ApiFailure(503, 'CONTENT_UNAVAILABLE', 'Instructional content is unavailable.');
    case 'MODEL_UNAVAILABLE':
      return new ApiFailure(503, 'MODEL_UNAVAILABLE', 'Local teaching is unavailable.');
    case 'SESSION_NOT_ACTIVE': return new ApiFailure(409, 'SESSION_NOT_ACTIVE', 'Learning session is not active.');
    case 'TIMEOUT': return new ApiFailure(504, 'TIMEOUT', 'Local teaching timed out.');
    case 'NOT_FOUND': return new ApiFailure(404, 'UNKNOWN_ID', 'Resource unavailable.');
    default: return error;
  }
}

export function instructionRoutes(services: EducationApiServices, track: (controller: AbortController) => void,
  release: (controller: AbortController) => void) {
  const router = Router();
  const path = '/sessions/:sessionId/instruction';
  router.get(path, (req, res, next) => {
    try {
      if (req.originalUrl.includes('?') || req.headers['transfer-encoding']
        || Number(req.headers['content-length'] ?? 0) !== 0) throw new RequestValidationError();
      res.json(getInstruction({ db: services.db, index: services.index, owner: learnerFor(req),
        sessionId: sessionId(req.params.sessionId), now: services.clock() }));
    } catch (error) { next(publicError(error)); }
  });
  router.post(path, async (req, res, next) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    const disconnect = () => { if (!res.writableEnded) controller.abort(); };
    res.once('close', disconnect);
    track(controller);
    try {
      if (req.originalUrl.includes('?')) throw new RequestValidationError();
      res.json(await postInstruction(services, learnerFor(req), sessionId(req.params.sessionId),
        instructionRequest(req.body), controller.signal));
    } catch (error) {
      next(publicError(controller.signal.aborted ? Error('TIMEOUT') : error));
    } finally {
      clearTimeout(timeout);
      res.off('close', disconnect);
      release(controller);
    }
  });
  return router;
}
