import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMissionOwner, type MissionAction } from '../../src/student/missions/missionState';

const actions: MissionAction[] = ['enter', 'loaded', 'pause', 'resume', 'complete', 'completed'];

test('eligibility is explicit and snapshots are frozen, stable and presentation only', () => {
  const blocked = createMissionOwner(false);
  const initial = blocked.snapshot();
  assert.equal(initial.phase, 'unavailable');
  assert.deepEqual(Object.keys(initial), ['identity', 'phase']);
  assert.ok(Object.isFrozen(initial));
  for (const action of actions) assert.equal(blocked.act(action, initial), false);
  blocked.invalidate();
  assert.equal(blocked.snapshot(), initial);
  const ready = createMissionOwner(true);
  assert.equal(ready.snapshot().phase, 'ready');
  assert.notEqual(ready.snapshot().identity, initial.identity);
});

test('only valid edges advance, with no repeated entry or completion', () => {
  const owner = createMissionOwner(true);
  const phases = ['ready', 'loading', 'active', 'paused', 'active', 'completing', 'completed'];
  for (const [index, phase] of phases.entries()) {
    const view = owner.snapshot();
    assert.equal(view.phase, phase);
    for (const action of actions) {
      if (action === actions[index] || (phase === 'active' && ['pause', 'complete'].includes(action))) continue;
      assert.equal(owner.act(action, view), false);
      assert.equal(owner.snapshot(), view);
    }
    if (index < actions.length) {
      assert.ok(owner.act(actions[index], view));
      assert.equal(owner.act(actions[index], owner.snapshot()), false);
    }
  }
});

test('return to active does not restore handlers from a previous active view', () => {
  const owner = createMissionOwner(true);
  for (const action of ['enter', 'loaded'] as const) owner.act(action, owner.snapshot());
  const old = owner.snapshot();
  owner.act('pause', old);
  owner.act('resume', owner.snapshot());
  assert.equal(owner.act('complete', old), false);
  assert.equal(owner.act('pause', { ...owner.snapshot() }), false);
  assert.equal(owner.snapshot().phase, 'active');
});

for (const done of ['loaded', 'completed'] as const) {
  test(done + ' rejects replaced, invalidated and disposed operations', () => {
    function pending() {
      const owner = createMissionOwner(true);
      owner.act('enter', owner.snapshot());
      if (done === 'completed') {
        owner.act('loaded', owner.snapshot());
        owner.act('complete', owner.snapshot());
      }
      return owner;
    }
    const old = pending();
    const token = old.snapshot();
    const fresh = pending();
    assert.equal(fresh.act(done, token), false);
    old.invalidate();
    assert.equal(old.act(done, token), false);
    assert.equal(old.snapshot().phase, 'unavailable');
    old.dispose();
    const terminal = old.snapshot();
    old.dispose();
    old.invalidate();
    for (const action of actions) assert.equal(old.act(action, terminal), false);
    assert.equal(old.act(done, token), false);
    assert.equal(old.snapshot(), terminal);
    assert.equal(terminal.phase, 'disposed');
    assert.ok(fresh.act(done, fresh.snapshot()));
  });
}

test('independent subscriptions, removal during notification and repeated cleanup', () => {
  const owner = createMissionOwner(true);
  let calls = 0;
  const count = () => { calls++; };
  const first = owner.subscribe(count);
  owner.subscribe(() => { first(); remove(); remove(); });
  const remove = owner.subscribe(count);
  const last = owner.subscribe(count);
  owner.act('enter', owner.snapshot());
  assert.equal(calls, 2);
  last();
  last();
  owner.dispose();
  owner.subscribe(count)();
  assert.equal(calls, 2);
});

test('subscriber exceptions cannot suppress cleanup or outdated-pass cancellation', () => {
  const owner = createMissionOwner(true);
  const observed: string[] = [];
  let depth = 0;
  let maximum = 0;
  owner.subscribe(() => { throw Error('observer failure'); });
  owner.subscribe(() => {
    maximum = Math.max(maximum, ++depth);
    if (owner.snapshot().phase === 'loading') owner.invalidate();
    else owner.dispose();
    depth--;
  });
  owner.subscribe(() => observed.push(owner.snapshot().phase));
  assert.equal(owner.act('enter', owner.snapshot()), false);
  assert.deepEqual(observed, ['disposed']);
  assert.equal(maximum, 1);
  owner.dispose();
  assert.deepEqual(observed, ['disposed']);
});

test('ordinary transitions cannot recursively advance an operation from a notification', () => {
  const owner = createMissionOwner(true);
  let advanced: boolean | undefined;
  owner.subscribe(() => { advanced = owner.act('loaded', owner.snapshot()); });
  assert.ok(owner.act('enter', owner.snapshot()));
  assert.equal(advanced, false);
  assert.equal(owner.snapshot().phase, 'loading');
});

test('passive observers on both sides of revocation receive the final unavailable snapshot', () => {
  const owner = createMissionOwner(true);
  const before: string[] = [];
  const after: string[] = [];
  owner.subscribe(() => before.push(owner.snapshot().phase));
  owner.subscribe(owner.invalidate);
  owner.subscribe(() => after.push(owner.snapshot().phase));
  assert.equal(owner.act('enter', owner.snapshot()), false);
  assert.deepEqual(before, ['loading', 'unavailable']);
  assert.deepEqual(after, ['unavailable']);
  assert.equal(owner.snapshot().phase, 'unavailable');
});

test('a subscriber added mid-pass joins the next notification', () => {
  const owner = createMissionOwner(true);
  const phases: string[] = [];
  owner.subscribe(() => {
    if (owner.snapshot().phase === 'loading') owner.subscribe(() => phases.push(owner.snapshot().phase));
  });
  owner.act('enter', owner.snapshot());
  assert.deepEqual(phases, []);
  owner.act('loaded', owner.snapshot());
  owner.dispose();
  owner.dispose();
  assert.deepEqual(phases, ['active', 'disposed']);
});

test('direct reentrant disposal rejects pending tokens and delivers the terminal snapshot', () => {
  for (const done of ['loaded', 'completed'] as const) {
    const owner = createMissionOwner(true);
    if (done === 'completed') {
      owner.act('enter', owner.snapshot());
      owner.act('loaded', owner.snapshot());
    }
    const seen: ReturnType<typeof owner.snapshot>[] = [];
    owner.subscribe(() => seen.push(owner.snapshot()));
    owner.subscribe(owner.dispose);
    assert.equal(owner.act(done === 'loaded' ? 'enter' : 'complete', owner.snapshot()), false);
    assert.deepEqual(seen.map(view => view.phase), [done === 'loaded' ? 'loading' : 'completing', 'disposed']);
    assert.equal(seen[1], owner.snapshot());
    assert.equal(owner.act(done, seen[0]), false);
  }
});
