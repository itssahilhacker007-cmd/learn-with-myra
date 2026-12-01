import type { ErrorRequestHandler } from 'express';
import type { EducationErrorCode } from '../../shared/education/contracts.v1';
import { RequestValidationError } from './validation';

export class ApiFailure extends Error {
  constructor(readonly status: number, readonly code: EducationErrorCode, readonly publicMessage: string) { super(code); }
}
export function fail(status: number, code: EducationErrorCode, message: string): never {
  throw new ApiFailure(status, code, message);
}
export const educationError: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
  if (res.headersSent) return;
  if (error instanceof ApiFailure) {
    res.status(error.status).json({ error: { code: error.code, message: error.publicMessage } });
    return;
  }
  if (error instanceof RequestValidationError || (error instanceof SyntaxError && 'body' in error)) {
    res.status(400).json({ error: { code: 'INVALID_REQUEST', message: 'Invalid request.' } });
    return;
  }
  if (error && typeof error === 'object' && 'type' in error && error.type === 'entity.too.large') {
    res.status(413).json({ error: { code: 'INVALID_REQUEST', message: 'Request body is too large.' } });
    return;
  }
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
  const knownMessage = error instanceof Error ? error.message : '';
  if (['NOT_FOUND', 'QUESTION_NOT_FOUND', 'ASSESSMENT_SESSION_NOT_FOUND', 'RESOURCE_NOT_FOUND', 'ISSUE_NOT_FOUND'].includes(code)
    || knownMessage === 'ASSESSMENT_SESSION_NOT_FOUND') {
    res.status(404).json({ error: { code: 'UNKNOWN_ID', message: 'Resource unavailable.' } });
  } else if (['SESSION_NOT_ACTIVE', 'ISSUE_EXPIRED'].includes(code)) {
    res.status(409).json({ error: { code: 'SESSION_NOT_ACTIVE', message: 'Learning session is not active.' } });
  } else if (['CONFLICT', 'EXPIRED_KEY'].includes(code)) {
    res.status(409).json({ error: { code: 'IDEMPOTENCY_CONFLICT', message: 'Request key conflicts with an earlier request.' } });
  } else if (code === 'ISSUE_OBJECTIVE_CONFLICT') {
    res.status(409).json({ error: { code: 'BUSY',
      message: 'A question for another objective is outstanding. Request without objectiveId to recover it.' } });
  } else if (['BUSY', 'ISSUE_OUTSTANDING', 'STALE_LEASE'].includes(code)) {
    res.status(409).json({ error: { code: 'BUSY', message: 'A learning request is already active.' } });
  } else if (['UNAUTHORIZED'].includes(code)) {
    res.status(403).json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Learner access is unavailable.' } });
  } else if (['INFERENCE_FAILED'].includes(code)) {
    res.status(503).json({ error: { code: 'MODEL_UNAVAILABLE', message: 'Local teaching is unavailable.' } });
  } else if (['INVALID_TEACHING_RESPONSE'].includes(code)) {
    res.status(409).json({ error: { code: 'BUSY', message: 'Teaching is unavailable during this assessment.' } });
  } else if (['INVALID_SESSION', 'INVALID_REQUEST', 'INVALID_QUESTION'].includes(code)) {
    res.status(400).json({ error: { code: 'INVALID_REQUEST', message: 'Invalid learning request.' } });
  } else {
    res.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Educational service is unavailable.' } });
  }
};
