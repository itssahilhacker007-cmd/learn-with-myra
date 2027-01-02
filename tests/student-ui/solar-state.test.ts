import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSolarMission, full, historyLimit, marathi, planets, positions, type Action,
  type Planet } from '../../src/student/missions/solar/solarState';

function setup() {
  const mission = createSolarMission(true);
  const { owner, snapshot, apply } = mission;
  owner.act('enter', owner.snapshot());
  owner.act('loaded', owner.snapshot());
  const act = (action: Action) => apply(action, snapshot(), owner.snapshot(), () => true);
  function place(planet: Planet, value: typeof positions[number]) {
    act({ kind: 'planet', value: planet });
    act({ kind: 'position', value });
    return act({ kind: 'place' });
  }
  return { mission, owner, snapshot, apply, act, place };
}

test('SR-F02 bounded alternating selection rejects fresh recursive mutations', () => {
  const { mission, act, snapshot } = setup();
  let calls = 0, accepted = 0, depth = 0, peak = 0;
  mission.subscribe(() => {
    peak = Math.max(peak, ++depth);
    if (++calls < 8 && act({ kind: 'planet', value: snapshot().planet === 'Earth' ? 'Mars' : 'Earth' })) accepted++;
    depth--;
  });
  assert.ok(act({ kind: 'planet', value: 'Earth' }));
  assert.deepEqual({ accepted, calls, peak }, { accepted: 0, calls: 1, peak: 1 });
  assert.equal(snapshot().planet, 'Earth');
});

test('recursive place, reset and undo cannot change the published selection or its history', () => {
  const { mission, snapshot, act, place } = setup();
  place('Mars', 2);
  act({ kind: 'planet', value: 'Earth' });
  const original = snapshot();
  const before: typeof original[] = [];
  const after: typeof original[] = [];
  const results: boolean[] = [];
  let attempted = false;
  mission.subscribe(() => before.push(snapshot()));
  const stop = mission.subscribe(() => {
    if (attempted || !snapshot().position) return;
    attempted = true;
    for (const kind of ['place', 'reset', 'undo'] as const) results.push(act({ kind }));
  });
  mission.subscribe(() => after.push(snapshot()));
  assert.ok(act({ kind: 'position', value: 3 }));
  stop();
  assert.deepEqual(results, [false, false, false]);
  assert.equal(before.length, 1);
  assert.equal(after.length, 1);
  assert.equal(before[0], snapshot());
  assert.equal(after[0], snapshot());
  assert.equal(snapshot().slots, original.slots);
  assert.deepEqual(snapshot(), { ...original, position: 3 });
  assert.ok(act({ kind: 'place' }));
  assert.ok(act({ kind: 'undo' }));
  assert.equal(snapshot().slots, original.slots);
  assert.ok(act({ kind: 'undo' }));
  assert.equal(snapshot().canUndo, false);
});

test('subscriber failure and nested Edit preserve review and permit a later explicit edit', () => {
  const { mission, snapshot, act, place } = setup();
  positions.forEach(id => place(planets[id - 1], id));
  const observed: boolean[] = [];
  let nested: boolean | undefined;
  mission.subscribe(() => { throw Error('observer'); });
  mission.subscribe(() => {
    if (snapshot().reviewed) nested = act({ kind: 'edit' });
    observed.push(snapshot().reviewed);
  });
  assert.ok(act({ kind: 'review' }));
  assert.equal(nested, false);
  assert.ok(snapshot().reviewed);
  assert.ok(act({ kind: 'edit' }));
  assert.deepEqual(observed, [true, false]);
});

for (const interrupt of ['invalidate', 'dispose'] as const) {
  test(interrupt + ' supersedes one ordinary publication with one final empty draft', () => {
    const { mission, owner, snapshot, act, place } = setup();
    place('Mars', 2);
    const before: ReturnType<typeof snapshot>[] = [];
    const after: ReturnType<typeof snapshot>[] = [];
    let depth = 0, peak = 0;
    mission.subscribe(() => before.push(snapshot()));
    mission.subscribe(() => {
      peak = Math.max(peak, ++depth);
      if (snapshot().planet) owner[interrupt]();
      depth--;
    });
    mission.subscribe(() => after.push(snapshot()));
    act({ kind: 'planet', value: 'Earth' });
    assert.equal(owner.snapshot().phase, interrupt === 'dispose' ? 'disposed' : 'unavailable');
    assert.equal(peak, 2);
    assert.equal(before.length, 2);
    assert.equal(before[0].planet, 'Earth');
    assert.equal(before[1], snapshot());
    assert.equal(after.length, 1);
    assert.equal(after[0], snapshot());
    assert.deepEqual(snapshot(), createSolarMission(false).snapshot());
    owner.dispose();
    assert.equal(after.length, 1);
  });
}

test('eight local objects and eight positions with immutable snapshots', () => {
  assert.deepEqual(planets, ['Earth', 'Jupiter', 'Mars', 'Mercury', 'Neptune', 'Saturn', 'Uranus', 'Venus']);
  assert.deepEqual(planets.map(p => marathi[p]), ['पृथ्वी', 'गुरू', 'मंगळ', 'बुध', 'वरुण', 'शनी', 'अरुण', 'शुक्र']);
  assert.deepEqual(positions, [1, 2, 3, 4, 5, 6, 7, 8]);
  const { snapshot, act } = setup();
  const initial = snapshot();
  for (const value of [null, 'Sun', 'other', -1, 0, 9, 1.5, '2', undefined, NaN]) {
    for (const kind of ['planet', 'position']) assert.equal(act({ kind, value } as Action), false);
  }
  for (const input of [null, [], {}, { kind: 'place', value: 1 }, { kind: 'grade' }])
    assert.equal(act(input as Action), false);
  assert.equal(initial, snapshot());
  assert.ok([initial, initial.slots, planets, positions].every(Object.isFrozen));
});

test('explicit selections do not place or create history, invalid operations are inert', () => {
  const { act, snapshot } = setup();
  assert.equal(act({ kind: 'place' }), false);
  assert.ok(act({ kind: 'planet', value: 'Mars' }));
  assert.equal(act({ kind: 'place' }), false);
  assert.ok(act({ kind: 'position', value: 4 }));
  const draft = snapshot();
  for (const kind of ['undo', 'remove', 'review'] as const) assert.equal(act({ kind }), false);
  assert.equal(snapshot(), draft);
  assert.ok(act({ kind: 'place' }));
  assert.ok(draft.slots.every(item => item === null));
  assert.equal(snapshot().slots[3], 'Mars');
  assert.equal(act({ kind: 'place', extra: 1 } as Action), false);
  assert.ok(act({ kind: 'undo' }));
  assert.equal(snapshot().canUndo, false);
});

test('occupied destinations reject duplicates and swaps, moves and removal are reversible', () => {
  const { act, snapshot, place } = setup();
  assert.ok(place('Venus', 5));
  assert.ok(place('Earth', 8));
  const slots = snapshot().slots;
  assert.equal(place('Venus', 5), false);
  assert.equal(place('Venus', 8), false);
  assert.equal(snapshot().slots, slots);
  assert.ok(place('Venus', 1));
  assert.equal(snapshot().slots[4], null);
  assert.equal(snapshot().slots[0], 'Venus');
  act({ kind: 'planet', value: 'Venus' });
  assert.ok(act({ kind: 'remove' }));
  assert.ok(!snapshot().slots.includes('Venus'));
  assert.ok(act({ kind: 'undo' }));
  assert.equal(snapshot().slots[0], 'Venus');
  assert.ok(act({ kind: 'undo' }));
  assert.equal(snapshot().slots, slots);
});

test('reset clears selections and is reversible only for placement changes', () => {
  const { act, snapshot, place } = setup();
  act({ kind: 'position', value: 7 });
  assert.ok(act({ kind: 'reset' }));
  assert.equal(act({ kind: 'undo' }), false);
  place('Neptune', 2);
  act({ kind: 'planet', value: 'Mars' });
  act({ kind: 'position', value: 6 });
  act({ kind: 'reset' });
  assert.equal(snapshot().planet, null);
  assert.equal(snapshot().position, null);
  assert.ok(snapshot().slots.every(item => item === null));
  assert.equal(act({ kind: 'reset' }), false);
  assert.ok(act({ kind: 'undo' }));
  assert.equal(snapshot().slots[1], 'Neptune');
});

test('only the last 16 mutations are reversible', () => {
  const { act, place } = setup();
  assert.equal(historyLimit, 16);
  for (let i = 0; i < 40; i++) assert.ok(place('Uranus', i % 2 ? 2 : 1));
  for (let i = 0; i < historyLimit; i++) assert.ok(act({ kind: 'undo' }));
  assert.equal(act({ kind: 'undo' }), false);
});

test('structural fullness allows different permutations and does not advance the mission', () => {
  const { act, snapshot, owner, place } = setup();
  assert.equal(full([...planets.slice(1), 'Mars']), false);
  assert.equal(full([...planets, null]), false);
  assert.equal(full(planets), true);
  positions.forEach(id => assert.ok(place(planets[8 - id], id)));
  assert.ok(full(snapshot().slots));
  assert.equal(snapshot().reviewed, false);
  assert.ok(act({ kind: 'review' }));
  assert.equal(owner.snapshot().phase, 'active');
  assert.equal(act({ kind: 'reset' }), false);
  assert.ok(act({ kind: 'edit' }));
  assert.ok(act({ kind: 'undo' }));
  assert.equal(full(snapshot().slots), false);
});

test('stale drafts, paused, resumed, replaced and revoked handlers cannot mutate', () => {
  const { owner, snapshot, act, apply, place } = setup();
  const other = setup();
  const old = snapshot();
  const view = owner.snapshot();
  const reset = { kind: 'reset' } as const;
  place('Saturn', 3);
  const draft = snapshot();
  assert.equal(apply(reset, old, view, () => true), false);
  assert.equal(apply(reset, draft, view, () => false), false);
  assert.equal(apply(reset, draft, other.owner.snapshot(), () => true), false);
  assert.equal(other.apply(reset, draft, view, () => true), false);
  owner.act('pause', view);
  assert.equal(act(reset), false);
  owner.act('resume', owner.snapshot());
  assert.equal(apply(reset, draft, view, () => true), false);
  assert.equal(snapshot(), draft);
  owner.invalidate();
  assert.equal(act({ kind: 'planet', value: 'Earth' }), false);
  assert.equal(snapshot().canUndo, false);
  assert.ok(snapshot().slots.every(item => !item));
  assert.equal(other.owner.snapshot().phase, 'active');
});

test('nonactive phases reject selection, disposal clears the draft and history', () => {
  const mission = createSolarMission(true);
  const { owner, apply, snapshot } = mission;
  const select = () => apply({ kind: 'planet', value: 'Earth' }, snapshot(), owner.snapshot(), () => true);
  assert.equal(select(), false);
  owner.act('enter', owner.snapshot());
  assert.equal(select(), false);
  owner.act('loaded', owner.snapshot());
  assert.ok(select());
  owner.act('complete', owner.snapshot());
  assert.equal(select(), false);
  owner.act('completed', owner.snapshot());
  assert.equal(select(), false);
  const active = setup();
  active.place('Neptune', 6);
  active.owner.dispose();
  assert.equal(active.snapshot().canUndo, false);
  assert.ok(active.snapshot().slots.every(item => !item));
  assert.equal(active.act({ kind: 'position', value: 1 }), false);
});
