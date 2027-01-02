import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSatelliteStation, type SatelliteAction } from '../../src/student/missions/satellite/satelliteState';
import { applications, prompts, guidance } from '../../src/student/missions/satellite/satelliteContent';

function setup(active = true, eligible = true) {
  const session = createSatelliteStation(eligible);
  const { owner, snapshot, apply } = session;
  const act = (action: SatelliteAction, check = () => true) => apply(action, snapshot(), owner.snapshot(), check);
  if (active) {
    owner.act('enter', owner.snapshot());
    owner.act('loaded', owner.snapshot());
  }
  return { ...session, act };
}

test('immutable initial state, no-op selection, prompt closure and reset', () => {
  const s = setup();
  const initial = s.snapshot();
  assert.deepEqual(initial, { position: 1, application: 'communication', prompt: null });
  assert.ok([initial, applications, prompts, guidance, ...Object.values(guidance)].every(Object.isFrozen));
  let count = 0;
  s.subscribe(() => count++);
  assert.equal(s.act('reset'), false);
  assert.equal(s.act('close'), false);
  assert.equal(s.snapshot(), initial);
  s.act('guide');
  assert.equal(s.act('guide'), false);
  assert.equal(count, 1);
  s.act('close');
  assert.equal(s.snapshot().prompt, null);
  s.act('previous');
  s.act('reflect');
  s.act('reset');
  assert.deepEqual(s.snapshot(), initial);
  assert.notEqual(s.snapshot(), initial);
  assert.equal(count, 5);
});

test('both wrap boundaries and complete cycle revoke old snapshot', () => {
  const s = setup();
  const first = s.snapshot();
  for (const n of [2,3,4,5,6,7,8,1]) {
    assert.ok(s.act('next'));
    assert.equal(s.snapshot().position, n);
  }
  assert.equal(s.apply('next', first, s.owner.snapshot(), () => true), false);
  for (const n of [8,7,6,5,4,3,2,1]) {
    assert.ok(s.act('previous'));
    assert.equal(s.snapshot().position, n);
  }
});

test('copies, foreign owners, malformed inputs and rejected bindings never publish', () => {
  const s = setup(), other = setup();
  const view = s.owner.snapshot(), draft = s.snapshot();
  let count = 0;
  s.subscribe(() => count++);
  for (const bad of [null, undefined, 1, true, 'advance', 'astronomy', 'hint', 'weather ', { application: 'weather' }, '__proto__', ['next'], { toString: () => 'next' }]) {
    assert.equal(s.act(bad as SatelliteAction), false);
  }
  for (const token of [{ ...draft }, other.snapshot()]) assert.equal(s.apply('next', token, view, () => true), false);
  for (const token of [{ ...view }, other.owner.snapshot()]) assert.equal(s.apply('next', draft, token, () => true), false);
  assert.equal(s.act('next', () => false), false);
  assert.equal(s.act('next', () => { throw Error(); }), false);
  assert.equal(count, 0);
  assert.ok(s.act('next'));
  assert.equal(other.snapshot().position, 1);
});

test('only active accepts changes, pause keeps position and drops help', () => {
  assert.equal(setup(false, false).act('next'), false);
  const s = setup(false);
  for (const action of ['enter', 'loaded'] as const) {
    assert.equal(s.act('next'), false);
    s.owner.act(action, s.owner.snapshot());
  }
  s.act('next');
  s.act('guide');
  s.act('weather');
  s.owner.act('pause', s.owner.snapshot());
  assert.deepEqual(s.snapshot(), { position: 2, application: 'weather', prompt: null });
  assert.equal(s.act('reset'), false);
  s.owner.act('resume', s.owner.snapshot());
  assert.deepEqual(s.snapshot(), { position: 2, application: 'weather', prompt: null });
  s.owner.act('complete', s.owner.snapshot());
  assert.equal(s.act('next'), false);
  s.owner.act('completed', s.owner.snapshot());
  assert.equal(s.act('next'), false);
});

test('binding check cannot smuggle nested actions or outlive synchronous revocation', () => {
  const s = setup();
  let nested = true;
  let count = 0;
  s.subscribe(() => count++);
  assert.equal(s.act('next', () => {
    nested = s.act('previous');
    s.owner.invalidate();
    return true;
  }), false);
  assert.equal(nested, false);
  assert.equal(count, 0);
});

test('finite cohorts, unsubscribe, recursive rejection and throwing observers', () => {
  const s = setup();
  const events: string[] = [];
  let remove: () => void;
  s.subscribe(() => {
    events.push(String(s.act('next')));
    remove();
    s.subscribe(() => events.push('later'));
    throw Error();
  });
  remove = s.subscribe(() => events.push('removed'));
  s.subscribe(() => events.push('last'));
  s.act('next');
  s.act('next');
  assert.deepEqual(events, ['false','last','false','last','later']);
  assert.equal(s.snapshot().position, 3);
});

for (const end of ['invalidate', 'release', 'complete'] as const) {
  test(end + ' supersedes delivery and leaves no interaction authority', () => {
    const s = setup();
    const seen: number[] = [];
    s.subscribe(() => {
      if (end === 'release') s.release();
      if (end === 'invalidate') s.owner.invalidate();
      if (end === 'complete') s.owner.act('complete', s.owner.snapshot());
    });
    s.subscribe(() => seen.push(s.snapshot().position));
    s.act('next');
    assert.equal(s.act('next'), false);
    s.subscribe(() => seen.push(-1));
    s.release();
    s.release();
    assert.deepEqual(seen, [1]);
  });
}

test('pause interrupts prompt publication and disposal wins the restarted pass', () => {
  const s = setup();
  s.act('next');
  const seen: number[] = [];
  s.subscribe(() => {
    if (s.snapshot().prompt) s.owner.act('pause', s.owner.snapshot());
    else s.release();
  });
  s.subscribe(() => seen.push(s.snapshot().position));
  s.act('example');
  assert.deepEqual(seen, [1]);
  assert.equal(s.owner.snapshot().phase, 'disposed');
});

test('application, movement and guidance are independent and reset together', () => {
  const s = setup();
  const initial = s.snapshot();
  let count = 0;
  s.subscribe(() => count++);
  assert.equal(s.act('communication'), false);
  s.act('next');
  s.act('weather');
  s.act('question');
  s.act('next');
  assert.deepEqual(s.snapshot(), { position: 3, application: 'weather', prompt: 'question' });
  s.act('navigation');
  const selected = s.snapshot();
  assert.equal(s.act('navigation'), false);
  assert.equal(s.snapshot(), selected);
  assert.deepEqual(selected, { position: 3, application: 'navigation', prompt: 'question' });
  s.act('close');
  assert.deepEqual(s.snapshot(), { position: 3, application: 'navigation', prompt: null });
  s.act('example');
  s.act('reset');
  assert.deepEqual(s.snapshot(), initial);
  assert.notEqual(s.snapshot(), initial);
  assert.equal(count, 8);
});

test('invalid identifiers cannot trigger binding evaluation or publish state', () => {
  const s = setup();
  let calls = 0;
  const initial = s.snapshot();
  s.subscribe(() => calls++);
  for (const bad of ['map', 'clouds', 'help', 'constructor', Symbol(), Object('guide'),
    { get prompt() { calls++; return 'guide'; } }]) {
    assert.equal(s.act(bad as SatelliteAction, () => { calls++; return true; }), false);
  }
  assert.equal(calls, 0);
  assert.equal(s.snapshot(), initial);
});
