import type { RequestHandler } from 'express';
import type { AuthorizedLearnerContext } from '../storage/identity';
import { requireAuthorizedLearner } from '../storage/identity';
import type { EducationApiServices } from './types';
import { fail } from './errors';

const contexts = new WeakMap<object, AuthorizedLearnerContext>();
export function learnerFor(request: object): AuthorizedLearnerContext {
  const context = contexts.get(request);
  if (!context) return fail(503, 'SERVICE_UNAVAILABLE', 'Learner access is unavailable.');
  return context;
}
export function resolveLearner(services: EducationApiServices): RequestHandler {
  return (req, _res, next) => {
    try {
      const context = services.identity.resolve();
      requireAuthorizedLearner(services.db, context);
      contexts.set(req, context);
      next();
    } catch (error) { next(error); }
  };
}
