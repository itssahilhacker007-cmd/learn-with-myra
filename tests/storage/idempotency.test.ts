import assert from 'node:assert/strict';
import test from 'node:test';
import { REQUEST_IDS, SYNTHETIC_LEDGER, withSyntheticLearningDatabase } from '../../fixtures/education/learning-services.synthetic';
import { canonicalPayload, finish, reserve, reserveInTransaction,
  type LedgerKey } from '../../education/storage/idempotencyRepo';
import { writeTransaction } from '../../education/storage/transaction';

function isResult(value: unknown): value is { ok: boolean } {
  return !!value && typeof value === 'object' && typeof (value as { ok?: unknown }).ok === 'boolean';
}

test('canonical HMAC replay is exact, ordered arrays conflict and raw input is absent', async () =>
  withSyntheticLearningDatabase(({ db, learners }) => {
    const one = learners[0];
    const key: LedgerKey = { operation: 'assessment_answer', resourceId: one.sessionId,
      clientRequestId: REQUEST_IDS.first };
    const first = reserve(db, one.context, SYNTHETIC_LEDGER, key,
      { answer: { optionId: 'marked-side', kind: 'choice' }, items: ['a', 'b'] }, 1_500, isResult);
    assert.equal(first.kind, 'reserved');
    if (first.kind !== 'reserved') return;
    finish(db, one.context, SYNTHETIC_LEDGER, key, first.leaseToken, 1_600, 200, { ok: true }, isResult);
    const replay = reserve(db, one.context, SYNTHETIC_LEDGER, key,
      { items: ['a', 'b'], answer: { kind: 'choice', optionId: 'marked-side' } }, 1_700, isResult);
    assert.deepEqual(replay, { kind: 'replay', status: 200, response: { ok: true } });
    assert.throws(() => reserve(db, one.context, SYNTHETIC_LEDGER, key,
      { answer: { kind: 'choice', optionId: 'marked-side' }, items: ['b', 'a'] }, 1_700, isResult), /CONFLICT/);
    const stored = db.prepare('SELECT payload_mac, response_json FROM idempotency_ledger').get() as Record<string, string>;
    assert.match(stored.payload_mac, /^[a-f0-9]{64}$/);
    assert.doesNotMatch(JSON.stringify(stored), /marked-side|items|optionId/);
    assert.notEqual(canonicalPayload({ a: 1, b: 2 }), canonicalPayload({ a: 1, b: 3 }));
  }));

test('pending duplicates are busy, expired leases recover, and stale workers cannot finalize', async () =>
  withSyntheticLearningDatabase(({ db, learners }) => {
    const key: LedgerKey = { operation: 'teaching_message', resourceId: learners[0].sessionId,
      clientRequestId: REQUEST_IDS.second };
    const first = reserve(db, learners[0].context, SYNTHETIC_LEDGER, key, { message: 'fictional' }, 1_500, isResult);
    assert.equal(first.kind, 'reserved');
    assert.equal(reserve(db, learners[0].context, SYNTHETIC_LEDGER, key,
      { message: 'fictional' }, 1_600, isResult).kind, 'busy');
    const recovered = reserve(db, learners[0].context, SYNTHETIC_LEDGER, key,
      { message: 'fictional' }, 6_500, isResult);
    assert.equal(recovered.kind, 'reserved');
    if (first.kind !== 'reserved' || recovered.kind !== 'reserved') return;
    assert.notEqual(first.leaseToken, recovered.leaseToken);
    assert.throws(() => finish(db, learners[0].context, SYNTHETIC_LEDGER,
      key, first.leaseToken, 6_600, 200, { ok: true }, isResult), /STALE_LEASE/);
    finish(db, learners[0].context, SYNTHETIC_LEDGER,
      key, recovered.leaseToken, 6_600, 200, { ok: true }, isResult);
    assert.throws(() => finish(db, learners[0].context, SYNTHETIC_LEDGER,
      key, recovered.leaseToken, 6_700, 200, { ok: false }, isResult), /STALE_LEASE/);
    assert.equal(reserve(db, learners[0].context, SYNTHETIC_LEDGER,
      key, { message: 'fictional' }, 6_700, isResult).kind, 'replay');
  }));

test('keys isolate learners, operations and resources; ownership is checked before replay', async () =>
  withSyntheticLearningDatabase(({ db, learners }) => {
    const one = learners[0]; const two = learners[1];
    for (const key of [
      { operation: 'teaching_message' as const, resourceId: one.sessionId, clientRequestId: REQUEST_IDS.third },
      { operation: 'assessment_answer' as const, resourceId: one.sessionId, clientRequestId: REQUEST_IDS.third },
      { operation: 'teaching_message' as const, resourceId: one.topicWideSessionId, clientRequestId: REQUEST_IDS.third },
      { operation: 'teaching_message' as const, resourceId: two.sessionId, clientRequestId: REQUEST_IDS.third },
    ]) {
      const owner = key.resourceId === two.sessionId ? two.context : one.context;
      assert.equal(reserve(db, owner, SYNTHETIC_LEDGER, key, { value: 1 }, 1_500, isResult).kind, 'reserved');
    }
    assert.equal(db.prepare('SELECT count(*) AS n FROM idempotency_ledger').get()?.n, 4);
    assert.throws(() => reserve(db, two.context, SYNTHETIC_LEDGER,
      { operation: 'teaching_message', resourceId: one.sessionId, clientRequestId: REQUEST_IDS.third },
      { value: 1 }, 1_500, isResult), /RESOURCE_NOT_FOUND/);
  }));

test('invalid identifiers, payloads and oversized responses fail without partial records', async () =>
  withSyntheticLearningDatabase(({ db, learners }) => {
    const key: LedgerKey = { operation: 'teaching_message', resourceId: learners[0].sessionId,
      clientRequestId: REQUEST_IDS.first };
    assert.throws(() => reserve(db, learners[0].context, SYNTHETIC_LEDGER,
      { ...key, clientRequestId: 'not-a-uuid' }, { message: 'x' }, 1_500, isResult), /INVALID_REQUEST/);
    assert.throws(() => reserve(db, learners[0].context, SYNTHETIC_LEDGER,
      key, { message: 'x'.repeat(2_001) }, 1_500, isResult), /INVALID_REQUEST/);
    const cycle: Record<string, unknown> = {}; cycle.self = cycle;
    assert.throws(() => canonicalPayload(cycle), /INVALID_REQUEST/);
    assert.throws(() => canonicalPayload(Array(2)), /INVALID_REQUEST/);
    assert.throws(() => canonicalPayload({ get changing() { return 1; } }), /INVALID_REQUEST/);
    assert.throws(() => reserveInTransaction(db, learners[0].context, SYNTHETIC_LEDGER,
      key, {}, 1_500, isResult), /INVALID_REQUEST/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM idempotency_ledger').get()?.n, 0);
    const reservation = reserve(db, learners[0].context, SYNTHETIC_LEDGER, key, {}, 1_500, isResult);
    if (reservation.kind !== 'reserved') throw new Error('Expected reservation');
    assert.throws(() => finish(db, learners[0].context, SYNTHETIC_LEDGER, key,
      reservation.leaseToken, 1_600, 200, { ok: true, filler: 'x'.repeat(32_768) },
      (value): value is { ok: boolean; filler: string } => !!value), /RESPONSE_TOO_LARGE/);
    assert.equal(db.prepare('SELECT state FROM idempotency_ledger').get()?.state, 'pending');
  }));

test('malformed stored terminal response and expired retry key fail closed', async () =>
  withSyntheticLearningDatabase(({ db, learners }) => {
    const key: LedgerKey = { operation: 'teaching_message', resourceId: learners[0].sessionId,
      clientRequestId: REQUEST_IDS.first };
    const reservation = reserve(db, learners[0].context, SYNTHETIC_LEDGER,
      key, { message: 'safe' }, 1_500, isResult);
    if (reservation.kind !== 'reserved') throw new Error('Expected reservation');
    // Seed each corrupt terminal result at finalization. Terminal teaching rows are immutable.
    const seed = db.prepare(`UPDATE idempotency_ledger SET state='completed', response_json=?, response_status=?,
      lease_token=NULL, lease_until_ms=NULL WHERE client_request_id=? AND state='pending'`);
    seed.run('{bad', 200, key.clientRequestId);
    assert.throws(() => reserve(db, learners[0].context, SYNTHETIC_LEDGER,
      key, { message: 'safe' }, 1_700, isResult), /CORRUPT_RESPONSE/);
    const second = { ...key, clientRequestId: REQUEST_IDS.second };
    assert.equal(reserve(db, learners[0].context, SYNTHETIC_LEDGER, second, { message: 'safe' },
      1_500, isResult).kind, 'reserved');
    seed.run('{"ok":true}', 500, second.clientRequestId);
    assert.throws(() => reserve(db, learners[0].context, SYNTHETIC_LEDGER,
      second, { message: 'safe' }, 1_700, isResult), /CORRUPT_RESPONSE/);
    assert.throws(() => reserve(db, learners[0].context, SYNTHETIC_LEDGER,
      key, { message: 'safe' }, 61_500, isResult), /EXPIRED_KEY/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM idempotency_ledger').get()?.n, 2);
  }));
