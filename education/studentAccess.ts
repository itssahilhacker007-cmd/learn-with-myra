import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

export const STUDENT_CAPABILITY_HEADER = 'x-myra-student-launch';

// Every exposed method and path must be listed here before Express can route it.
// A future educational endpoint must explicitly opt in to launch protection.
const STUDENT_ROUTES: ReadonlyArray<{ method: string; path: string; launchRequired: boolean }> = [
  { method: 'GET', path: '/api/education/internal/smoke', launchRequired: true },
  { method: 'GET', path: '/api/education/v1/catalog', launchRequired: true },
  { method: 'GET', path: '/api/education/v1/chapters/:chapterId', launchRequired: true },
  { method: 'GET', path: '/api/education/v1/topics/:topicId', launchRequired: true },
  { method: 'POST', path: '/api/education/v1/sessions', launchRequired: true },
  { method: 'POST', path: '/api/education/v1/sessions/:sessionId/messages', launchRequired: true },
  { method: 'POST', path: '/api/education/v1/sessions/:sessionId/teaching', launchRequired: true },
  { method: 'GET', path: '/api/education/v1/sessions/:sessionId/questions', launchRequired: true },
  { method: 'POST', path: '/api/education/v1/sessions/:sessionId/answers', launchRequired: true },
  { method: 'POST', path: '/api/education/v1/sessions/:sessionId/voice/speech', launchRequired: true },
  { method: 'POST', path: '/api/education/v1/sessions/:sessionId/voice/transcriptions', launchRequired: true },
  { method: 'POST', path: '/api/education/v1/assets/select', launchRequired: true },
  { method: 'POST', path: '/api/education/v1/activities/start', launchRequired: true },
  { method: 'POST', path: '/api/education/v1/activities/:activityRunId/complete', launchRequired: true },
  { method: 'GET', path: '/api/education/v1/sessions/:sessionId/instruction', launchRequired: true },
  { method: 'POST', path: '/api/education/v1/sessions/:sessionId/instruction', launchRequired: true },
  { method: 'GET', path: '/api/education/v1/progress', launchRequired: true },
  { method: 'GET', path: '/', launchRequired: false },
  { method: 'GET', path: '/student.html', launchRequired: false },
];
const STUDENT_ASSET_PATH = /^\/assets\/[A-Za-z0-9_-][A-Za-z0-9_.-]*$/;
const sessionSegment = 'session:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const runSegment = 'run:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
function matchesRoute(pattern: string, actual: string): boolean {
  if (!pattern.includes(':')) return pattern === actual;
  const expression = pattern.split('/').map((part) => part === ':sessionId' ? sessionSegment
    : part === ':activityRunId' ? runSegment
    : part === ':chapterId' ? '[A-Za-z0-9_-]+:chapter:[A-Za-z0-9_-]+'
      : part === ':topicId' ? '[A-Za-z0-9_-]+:topic:[A-Za-z0-9_-]+' : part).join('/');
  return new RegExp(`^${expression}$`).test(actual);
}

/** One process lifetime. Never persist or place this value in a URL. */
export function createLaunchCapability(): string {
  return randomBytes(32).toString('hex');
}

export function isValidLaunchCapability(candidate: unknown, expected: string): boolean {
  if (typeof candidate !== 'string' || !/^[a-f0-9]{64}$/.test(candidate)) return false;
  const actual = Buffer.from(candidate, 'hex');
  const wanted = Buffer.from(expected, 'hex');
  return actual.length === wanted.length && timingSafeEqual(actual, wanted);
}

/** Exact origin check for browsers; direct clients must present the capability. */
export function studentAccess(expectedOrigin: string, capability: string) {
  const expectedHost = new URL(expectedOrigin).host;
  return (req: Request, res: Response, next: NextFunction): void => {
    const host = req.headers.host;
    const origin = req.headers.origin;
    if (host !== expectedHost || (origin !== undefined && origin !== expectedOrigin)) {
      res.status(403).json({ error: { code: 'ACCESS_DENIED', message: 'Request origin is not trusted.' } });
      return;
    }
    const route = STUDENT_ROUTES.find((item) => item.method === req.method && matchesRoute(item.path, req.path));
    const publicAsset = req.method === 'GET' && STUDENT_ASSET_PATH.test(req.path);
    if (!route && !publicAsset) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not available.' } });
      return;
    }
    if (route?.launchRequired && !isValidLaunchCapability(req.header(STUDENT_CAPABILITY_HEADER), capability)) {
      res.status(401).json({ error: { code: 'ACCESS_DENIED', message: 'Student launch access is required.' } });
      return;
    }
    next();
  };
}
