import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

export const STUDENT_CAPABILITY_HEADER = 'x-myra-student-launch';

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
    if (req.path.startsWith('/api/') && !isValidLaunchCapability(req.header(STUDENT_CAPABILITY_HEADER), capability)) {
      res.status(401).json({ error: { code: 'ACCESS_DENIED', message: 'Student launch access is required.' } });
      return;
    }
    next();
  };
}
