import { createHmac, randomUUID } from 'node:crypto';
import type { AuthorizedLearnerContext } from './identity';
import { requireAuthorizedLearner } from './identity';
import { getOwnedSession } from './sessionRepo';
import type { StudentDatabase } from './sqlite';
import { writeTransaction } from './transaction';

export type LedgerOperation = 'teaching_message' | 'assessment_answer' | 'activity_complete';
export interface LedgerKey { operation: LedgerOperation; resourceId: string; clientRequestId: string }
export interface LedgerConfig { secret: Uint8Array; retryWindowMs: number; leaseMs: number; maxResponseBytes?: number }
export type ResponseValidator<T> = (value: unknown) => value is T;
export type Reservation<T> = { kind: 'reserved'; leaseToken: string } | { kind: 'busy' }
  | { kind: 'replay'; status: number; response: T; unrestrictedEpoch?: number };

export class IdempotencyError extends Error {
  constructor(readonly code: 'INVALID_REQUEST' | 'CONFLICT' | 'EXPIRED_KEY' | 'STALE_LEASE'
    | 'CORRUPT_RESPONSE' | 'RESPONSE_TOO_LARGE' | 'RESOURCE_NOT_FOUND') { super(code); }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const encoder = new TextEncoder();

function configValid(config: LedgerConfig): void {
  if (!(config.secret instanceof Uint8Array) || config.secret.byteLength < 32
    || !Number.isSafeInteger(config.retryWindowMs) || config.retryWindowMs < 1_000
    || config.retryWindowMs > 7 * 86_400_000 || !Number.isSafeInteger(config.leaseMs)
    || config.leaseMs < 100 || config.leaseMs > config.retryWindowMs
    || !Number.isSafeInteger(config.maxResponseBytes ?? 32_768)
    || (config.maxResponseBytes ?? 32_768) < 128 || (config.maxResponseBytes ?? 32_768) > 32_768) {
    throw new IdempotencyError('INVALID_REQUEST');
  }
}

function canonical(value: unknown, depth: number, seen: Set<object>): string {
  if (depth > 16) throw new IdempotencyError('INVALID_REQUEST');
  if (value === null || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'string') {
    if (value.length > 2_000) throw new IdempotencyError('INVALID_REQUEST');
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new IdempotencyError('INVALID_REQUEST');
    return JSON.stringify(value);
  }
  if (!value || typeof value !== 'object' || seen.has(value)) throw new IdempotencyError('INVALID_REQUEST');
  if (Object.getOwnPropertySymbols(value).length > 0
    || Object.values(Object.getOwnPropertyDescriptors(value)).some((descriptor) => 'get' in descriptor || 'set' in descriptor)) {
    throw new IdempotencyError('INVALID_REQUEST');
  }
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      if (value.length > 100 || Object.keys(value).length !== value.length
        || !Object.keys(value).every((key) => /^(0|[1-9][0-9]*)$/.test(key))) {
        throw new IdempotencyError('INVALID_REQUEST');
      }
      return `[${value.map((item) => canonical(item, depth + 1, seen)).join(',')}]`;
    }
    if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) {
      throw new IdempotencyError('INVALID_REQUEST');
    }
    const object = value as Record<string, unknown>;
    const keys = Object.keys(object).sort();
    if (keys.length > 64) throw new IdempotencyError('INVALID_REQUEST');
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(object[key], depth + 1, seen)}`).join(',')}}`;
  } finally { seen.delete(value); }
}

/** Object keys are sorted; array and answer order is preserved. No request body is stored. */
export function canonicalPayload(value: unknown): string {
  const result = canonical(value, 0, new Set());
  if (encoder.encode(result).byteLength > 16_384) throw new IdempotencyError('INVALID_REQUEST');
  return result;
}

function validatedKey(key: LedgerKey, privateLease?:string): LedgerKey {
  if (!['teaching_message', 'assessment_answer', 'activity_complete'].includes(key.operation)
    || typeof key.clientRequestId !== 'string' || (!UUID.test(key.clientRequestId) && !(privateLease && key.operation==='teaching_message' && key.clientRequestId.startsWith('instr:') && UUID.test(key.clientRequestId.slice(6))))
    || typeof key.resourceId !== 'string' || key.resourceId.length > 160
    || !new RegExp(`^${key.operation === 'activity_complete' ? 'run' : 'session'}:[0-9a-f-]{36}$`, 'i')
      .test(key.resourceId)) throw new IdempotencyError('INVALID_REQUEST');
  return { ...key, clientRequestId: key.clientRequestId.toLowerCase() };
}

function ownedResource(db: StudentDatabase, context: AuthorizedLearnerContext, key: LedgerKey): string {
  const learnerId = requireAuthorizedLearner(db, context);
  if (key.operation === 'activity_complete') {
    const row = db.prepare('SELECT 1 FROM activity_runs WHERE learner_id = ? AND run_id = ?')
      .get(learnerId, key.resourceId);
    if (!row) throw new IdempotencyError('RESOURCE_NOT_FOUND');
  } else {
    try { getOwnedSession(db, context, key.resourceId); }
    catch { throw new IdempotencyError('RESOURCE_NOT_FOUND'); }
  }
  return learnerId;
}

function payloadMac(config: LedgerConfig, key: LedgerKey, payload: unknown): string {
  const body = canonicalPayload(payload);
  return createHmac('sha256', config.secret)
    .update(`${key.operation}\0${key.resourceId}\0${body}`).digest('hex');
}

function currentTime(nowMs: number, config: LedgerConfig): void {
  if (!Number.isSafeInteger(nowMs) || nowMs < 0
    || !Number.isSafeInteger(nowMs + config.retryWindowMs)
    || !Number.isSafeInteger(nowMs + config.leaseMs)) throw new IdempotencyError('INVALID_REQUEST');
}

function pairedLease(db:StudentDatabase, learner:string, key:LedgerKey, token:string, now:number) {
  const row=db.prepare(`SELECT expires_ms,lease_until_ms FROM instruction_commands WHERE learner_id=? AND session_id=?
    AND teaching_key=? AND lease_token=? AND state='pending' AND expires_ms>? AND lease_until_ms>?`)
    .get(learner,key.resourceId,key.clientRequestId,token,now,now);
  if (!row) throw new IdempotencyError('STALE_LEASE');
  return {until:Number(row.lease_until_ms),expiry:Number(row.expires_ms)};
}

/** Must run inside a short write transaction. Resource ownership precedes every ledger lookup. */
export function reserveInTransaction<T>(db: StudentDatabase, context: AuthorizedLearnerContext,
  config: LedgerConfig, rawKey: LedgerKey, payload: unknown, nowMs: number,
  validateResponse: ResponseValidator<T>, privateLease?:string): Reservation<T> {
  if (!db.isTransaction) throw new IdempotencyError('INVALID_REQUEST');
  configValid(config); currentTime(nowMs, config);
  const key = validatedKey(rawKey,privateLease);
  const learnerId = ownedResource(db, context, key);
  const pair=privateLease ? pairedLease(db,learnerId,key,privateLease,nowMs) : undefined;
  const until=pair?.until ?? nowMs+config.leaseMs;
  const expiry=pair?.expiry ?? nowMs+config.retryWindowMs;
  const mac = payloadMac(config, key, payload);
  const row = db.prepare(`SELECT *
    FROM idempotency_ledger WHERE learner_id = ? AND operation = ? AND resource_id = ? AND client_request_id = ?`)
    .get(learnerId, key.operation, key.resourceId, key.clientRequestId) as Record<string, unknown> | undefined;
  if (row) {
    if (row.payload_mac !== mac) throw new IdempotencyError('CONFLICT');
    if (Number(row.expires_at_ms) <= nowMs) throw new IdempotencyError('EXPIRED_KEY');
    if (row.state === 'completed' || row.state === 'failed') {
      if (typeof row.response_json !== 'string' || typeof row.response_status !== 'number'
        || (row.state === 'completed' && (row.response_status < 200 || row.response_status >= 400))
        || (row.state === 'failed' && (row.response_status < 400 || row.response_status > 599))
        || encoder.encode(row.response_json).byteLength > (config.maxResponseBytes ?? 32_768)) {
        throw new IdempotencyError('CORRUPT_RESPONSE');
      }
      let parsed: unknown;
      try { parsed = JSON.parse(row.response_json); }
      catch { throw new IdempotencyError('CORRUPT_RESPONSE'); }
      if (!validateResponse(parsed)) throw new IdempotencyError('CORRUPT_RESPONSE');
      const unrestricted = row.teaching_unrestricted === 1 && typeof row.teaching_epoch === 'number'
        && Number.isSafeInteger(row.teaching_epoch) && row.teaching_epoch >= 0;
      return { kind: 'replay', status: row.response_status, response: parsed,
        ...(unrestricted ? { unrestrictedEpoch: row.teaching_epoch as number } : {}) };
    }
    if (row.state !== 'pending' || typeof row.lease_token !== 'string' || !UUID.test(row.lease_token) || !Number.isSafeInteger(row.lease_until_ms)) {
      throw new IdempotencyError('CORRUPT_RESPONSE');
    }
    if (Number(row.lease_until_ms) > nowMs) return { kind: 'busy' };
    const leaseToken = randomUUID();
    const changed=db.prepare(`UPDATE idempotency_ledger SET lease_token = ?, lease_until_ms = ?, updated_at_ms = ?
      WHERE learner_id = ? AND operation = ? AND resource_id = ? AND client_request_id = ? AND state = 'pending'
        AND lease_token=? AND lease_until_ms<=? AND expires_at_ms>?`)
      .run(leaseToken, until, nowMs, learnerId, key.operation, key.resourceId, key.clientRequestId,
        row.lease_token,nowMs,nowMs);
    if (changed.changes!==1) throw new IdempotencyError('STALE_LEASE');
    return { kind: 'reserved', leaseToken };
  }
  const leaseToken = randomUUID();
  db.prepare(`INSERT INTO idempotency_ledger(learner_id, operation, resource_id, client_request_id,
    payload_mac, state, lease_token, lease_until_ms, response_status, response_json,
    created_at_ms, updated_at_ms, expires_at_ms)
    VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, NULL, NULL, ?, ?, ?)`).run(learnerId, key.operation,
    key.resourceId, key.clientRequestId, mac, leaseToken, until,
    nowMs, nowMs, expiry);
  return { kind: 'reserved', leaseToken };
}

export function finishInTransaction<T>(db: StudentDatabase, context: AuthorizedLearnerContext,
  config: LedgerConfig, rawKey: LedgerKey, leaseToken: string, nowMs: number,
  status: number, response: T, validateResponse: ResponseValidator<T>,
  teaching?: { epoch: number; unrestricted: boolean }, privateLease?:string): void {
  if (!db.isTransaction) throw new IdempotencyError('INVALID_REQUEST');
  configValid(config); currentTime(nowMs, config);
  const key = validatedKey(rawKey,privateLease);
  const learnerId = ownedResource(db, context, key);
  if (privateLease) pairedLease(db,learnerId,key,privateLease,nowMs);
  if (!UUID.test(leaseToken) || !Number.isInteger(status) || status < 200 || status > 599
    || !validateResponse(response)) throw new IdempotencyError('INVALID_REQUEST');
  const json = JSON.stringify(response);
  if (encoder.encode(json).byteLength > (config.maxResponseBytes ?? 32_768)) {
    throw new IdempotencyError('RESPONSE_TOO_LARGE');
  }
  const authorizationFields = teaching ? 'teaching_epoch = ?, teaching_unrestricted = ?,' : '';
  const result = db.prepare(`UPDATE idempotency_ledger SET ${authorizationFields} state = ?, lease_token = NULL,
    lease_until_ms = NULL, response_status = ?, response_json = ?, updated_at_ms = ?
    WHERE learner_id = ? AND operation = ? AND resource_id = ? AND client_request_id = ?
      AND state = 'pending' AND lease_token = ? AND lease_until_ms > ? AND expires_at_ms > ?`)
    .run(...(teaching ? [teaching.epoch, Number(teaching.unrestricted)] : []),
      status < 400 ? 'completed' : 'failed', status, json, nowMs, learnerId,
      key.operation, key.resourceId, key.clientRequestId, leaseToken, nowMs, nowMs);
  if (result.changes !== 1) throw new IdempotencyError('STALE_LEASE');
}

export function reserve<T>(db: StudentDatabase, context: AuthorizedLearnerContext,
  config: LedgerConfig, key: LedgerKey, payload: unknown, nowMs: number,
  validateResponse: ResponseValidator<T>): Reservation<T> {
  return writeTransaction(db, () => reserveInTransaction(db, context, config, key, payload, nowMs, validateResponse));
}

export function finish<T>(db: StudentDatabase, context: AuthorizedLearnerContext,
  config: LedgerConfig, key: LedgerKey, leaseToken: string, nowMs: number,
  status: number, response: T, validateResponse: ResponseValidator<T>): void {
  writeTransaction(db, () => finishInTransaction(db, context, config, key, leaseToken,
    nowMs, status, response, validateResponse));
}
