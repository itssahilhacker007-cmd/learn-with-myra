import { createHmac } from 'node:crypto';
import type { StudentDatabase } from './sqlite';

const issued = new WeakMap<object, StudentDatabase>();
const authorizedBrand: unique symbol = Symbol('backend-authorized-learner');

export interface AuthorizedLearnerContext {
  readonly learnerId: string;
  readonly bindingId: string;
  readonly [authorizedBrand]: true;
}

export interface SyntheticBindingConfig { readonly bindingKey: string; readonly secret: Uint8Array }

export class IdentityError extends Error {
  constructor(readonly code: 'INVALID_BACKEND_IDENTITY' | 'UNAUTHORIZED') { super(code); }
}

export function syntheticBindingDigest(config: SyntheticBindingConfig): string {
  if (typeof config.bindingKey !== 'string' || !config.bindingKey.trim()
    || config.bindingKey.length > 160 || !(config.secret instanceof Uint8Array) || config.secret.byteLength < 32) {
    throw new IdentityError('INVALID_BACKEND_IDENTITY');
  }
  return createHmac('sha256', config.secret).update(`synthetic_dev\0${config.bindingKey}`).digest('hex');
}

/** Config is supplied by backend startup, never decoded from a student request. */
export class SyntheticIdentityResolver {
  constructor(private readonly db: StudentDatabase, private readonly config: SyntheticBindingConfig) {
    syntheticBindingDigest(config);
  }

  resolve(): AuthorizedLearnerContext {
    const digest = syntheticBindingDigest(this.config);
    const row = this.db.prepare(`SELECT b.binding_id, b.learner_id FROM access_bindings b
      JOIN learners l ON l.learner_id = b.learner_id
      WHERE b.issuer = 'synthetic_dev' AND b.principal_digest = ? AND b.state = 'active' AND l.state = 'active'`)
      .get(digest) as { binding_id: string; learner_id: string } | undefined;
    if (!row) throw new IdentityError('UNAUTHORIZED');
    const context = Object.freeze({ learnerId: row.learner_id, bindingId: row.binding_id,
      [authorizedBrand]: true as const });
    issued.set(context, this.db);
    return context;
  }
}

/** Rechecks current binding and learner state, so revocation also invalidates an issued context. */
export function requireAuthorizedLearner(db: StudentDatabase, context: AuthorizedLearnerContext): string {
  if (!context || issued.get(context) !== db) throw new IdentityError('UNAUTHORIZED');
  const row = db.prepare(`SELECT 1 AS allowed FROM access_bindings b JOIN learners l ON l.learner_id = b.learner_id
    WHERE b.binding_id = ? AND b.learner_id = ? AND b.state = 'active' AND l.state = 'active'`)
    .get(context.bindingId, context.learnerId);
  if (!row) throw new IdentityError('UNAUTHORIZED');
  return context.learnerId;
}
