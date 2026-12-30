import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLightLaboratory, type Experiment, type LightAction } from '../../src/student/missions/light/lightState';

function setup(active = true, eligible = true) {
  const lab = createLightLaboratory(eligible);
  const { owner, apply, snapshot } = lab;
  const act = (action: LightAction) => apply(action, snapshot(), owner.snapshot(), () => true);
  if (active) {
    owner.act('enter', owner.snapshot());
    owner.act('loaded', owner.snapshot());
  }
  return { ...lab, act };
}

test('immutable initial and bounded positions, explicit reset and no equivalent publications', () => {
  const { snapshot, act, subscribe } = setup();
  const initial = snapshot();
  assert.ok(Object.isFrozen(initial));
  assert.deepEqual(initial, { position: 4, prompt: null });
  const positions: number[] = [];
  subscribe(() => positions.push(snapshot().position));
  assert.equal(act('reset'), false);
  assert.equal(act('close'), false);
  assert.equal(snapshot(), initial);
  for (let i = 0; i < 3; i++) assert.ok(act('left'));
  assert.equal(act('left'), false);
  for (let i = 0; i < 6; i++) assert.ok(act('right'));
  assert.equal(act('right'), false);
  assert.deepEqual(positions, [3, 2, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(snapshot().prompt, null);
  assert.ok(act('reflect'));
  assert.equal(act('reflect'), false);
  assert.ok(act('reset'));
  assert.deepEqual(snapshot(), initial);
  assert.notEqual(snapshot(), initial);
  assert.equal(positions.length, 11);
});

test('invalid actions, copied, foreign and obsolete identities are inert', () => {
  const a = setup(), b = setup();
  const draft = a.snapshot(), view = a.owner.snapshot();
  for (const bad of [null, undefined, 1, [], {}, 'complete', 'toString', 'constructor', { kind: 'left' }])
    assert.equal(a.act(bad as LightAction), false);
  for (const wrong of [{ ...draft }, b.snapshot()]) assert.equal(a.apply('left', wrong, view, () => true), false);
  for (const wrong of [{ ...view }, b.owner.snapshot()]) assert.equal(a.apply('left', draft, wrong, () => true), false);
  assert.equal(a.apply('left', draft, view, () => false), false);
  assert.equal(a.snapshot(), draft);
  a.act('question');
  assert.equal(a.apply('left', draft, view, () => true), false);
  assert.deepEqual(b.snapshot(), { position: 4, prompt: null });
});

test('only active permits changes, pause retains position and deliberately closes guidance', () => {
  assert.equal(setup(false, false).act('left'), false);
  const { owner, snapshot, act, apply } = setup(false);
  assert.equal(act('right'), false);
  owner.act('enter', owner.snapshot());
  assert.equal(act('left'), false);
  owner.act('loaded', owner.snapshot());
  act('guide');
  act('right');
  assert.equal(snapshot().prompt, 'guide');
  const previous = owner.snapshot();
  owner.act('pause', previous);
  const paused = snapshot();
  assert.deepEqual(paused, { position: 5, prompt: null });
  assert.equal(act('reset'), false);
  assert.equal(act('reflect'), false);
  owner.act('resume', owner.snapshot());
  assert.equal(snapshot(), paused);
  assert.equal(apply('left', paused, previous, () => true), false);
  assert.ok(act('left'));
  owner.act('complete', owner.snapshot());
  assert.equal(act('left'), false);
  owner.act('completed', owner.snapshot());
  assert.equal(act('right'), false);
});

test('observer cohorts handle exceptions, recursion, addition, removal and repeated cleanup', () => {
  const { act, subscribe, snapshot } = setup();
  const seen: string[] = [];
  let nested = 0, attempts = 0;
  subscribe(() => { throw Error('observer'); });
  const detach = subscribe(() => {
    remove();
    if (++attempts < 5 && act('right')) nested++;
    subscribe(() => seen.push('late'));
  });
  const remove = subscribe(() => seen.push('removed'));
  subscribe(() => seen.push(String(snapshot().position)));
  act('left');
  assert.deepEqual({ attempts, nested, seen }, { attempts: 1, nested: 0, seen: ['3'] });
  detach();
  detach();
  assert.ok(act('right'));
  assert.deepEqual(seen, ['3', '4', 'late']);
});

for (const interrupt of ['invalidate', 'dispose', 'complete'] as const) {
  test(interrupt + ' supersedes ordinary publication before final cleanup', () => {
    const { owner, snapshot, release, act, subscribe } = setup();
    const early: Experiment[] = [], late: Experiment[] = [];
    let depth = 0, peak = 0;
    subscribe(() => early.push(snapshot()));
    subscribe(() => {
      peak = Math.max(peak, ++depth);
      if (snapshot().position !== 4) {
        if (interrupt === 'complete') owner.act('complete', owner.snapshot());
        else owner[interrupt]();
      }
      depth--;
    });
    subscribe(() => late.push(snapshot()));
    act('left');
    assert.deepEqual(early.map(s => s.position), [3, 4]);
    assert.equal(peak, 1);
    assert.equal(late.length, 1);
    assert.equal(late[0], snapshot());
    assert.equal(act('right'), false);
    release();
    release();
    assert.equal(owner.snapshot().phase, 'disposed');
    assert.equal(late.length, 1);
  });
}

test('synchronous pause and subsequent disposal permit only bounded cleanup passes', () => {
  const { owner, snapshot, subscribe, act } = setup();
  act('left');
  const seen: Experiment[] = [];
  subscribe(() => {
    seen.push(snapshot());
    if (seen.length === 1) owner.act('pause', owner.snapshot());
    else if (seen.length === 2) owner.dispose();
  });
  act('example');
  assert.deepEqual(seen, [{ position: 3, prompt: 'example' }, { position: 3, prompt: null }, { position: 4, prompt: null }]);
  assert.equal(act('left'), false);
});

test('authority revoked inside the binding check cannot permit a nested action', () => {
  const { apply, act, owner, snapshot } = setup();
  const before = snapshot();
  assert.equal(apply('right', before, owner.snapshot(), () => {
    assert.equal(act('left'), false);
    owner.invalidate();
    return true;
  }), false);
  assert.equal(snapshot(), before);
});
