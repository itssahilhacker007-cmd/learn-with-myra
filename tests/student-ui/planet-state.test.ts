import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPlanetExploration, type Operation } from '../../src/student/missions/planets/planetState';

function setup(active = true, eligible = true) {
  const s = createPlanetExploration(eligible);
  const { owner } = s;
  if (active) {
    owner.act('enter', owner.snapshot());
    owner.act('loaded', owner.snapshot());
  }
  const act = (...args: Operation) => s.apply(s.snapshot(), owner.snapshot(), () => true, ...args);
  return { ...s, act };
}

test('immutable initial state and no equivalent publications', () => {
  const s = setup(), before = s.snapshot();
  assert.deepEqual(before, { selected: null, comparison: [], prompt: null });
  assert.ok(Object.isFrozen(before) && Object.isFrozen(before.comparison));
  let count = 0;
  s.subscribe(() => count++);
  for (const op of ['clear','clearPair','add','close','reset'] as const) assert.equal(s.act(op), false);
  assert.equal(s.snapshot(), before);
  s.act('select','mercury');
  assert.equal(s.act('select','mercury'), false);
  s.act('select','earth');
  assert.equal(s.snapshot().selected,'earth');
  s.act('clear');
  assert.deepEqual(s.snapshot(), before);
  assert.equal(count, 3);
});

test('duplicate and third additions leave the pair untouched, either entry can be removed', () => {
  const s = setup();
  s.act('select','mercury');
  assert.ok(s.act('add'));
  const one = s.snapshot();
  assert.equal(s.act('add'), false);
  assert.equal(s.snapshot(), one);
  s.act('select','earth');
  s.act('add');
  s.act('select','venus');
  const full = s.snapshot();
  assert.ok(Object.isFrozen(full.comparison));
  assert.deepEqual(full.comparison,['mercury','earth']);
  let count = 0;
  s.subscribe(() => count++);
  assert.equal(s.act('add'),false);
  assert.equal(s.act('remove','venus'),false);
  assert.equal(s.snapshot(),full);
  assert.equal(count,0);
  s.act('remove','mercury');
  assert.deepEqual(s.snapshot().comparison,['earth']);
  s.act('add');
  s.act('remove','venus');
  assert.deepEqual(s.snapshot().comparison,['earth']);
  s.act('clearPair');
  assert.deepEqual(s.snapshot().comparison,[]);
  assert.equal(s.snapshot().selected,'venus');
});

for (const scenario of ['selection','pair','single','guidance','combined']) {
  test('Reset after ' + scenario, () => {
    const s = setup(), initial = s.snapshot();
    if (scenario === 'selection') s.act('select','earth');
    if (scenario === 'pair' || scenario === 'combined') {
      s.act('select','earth');
      s.act('add');
      s.act('select','venus');
      s.act('add');
      if (scenario === 'pair') s.act('clear');
    }
    if (scenario === 'single') {
      s.act('select','jupiter');
      s.act('add');
      s.act('clear');
    }
    if (scenario === 'guidance' || scenario === 'combined') s.act('prompt','guide');
    assert.ok(s.act('reset'));
    const restored = s.snapshot();
    assert.deepEqual(restored,initial);
    assert.notEqual(restored,initial);
    assert.equal(s.act('reset'),false);
    assert.equal(s.snapshot(),restored);
    assert.equal(s.apply(initial,s.owner.snapshot(),() => true,'select','neptune'),false);
  });
}

test('unsupported identifiers, coercion and wrong arity cannot change state', () => {
  const s = setup();
  s.act('select','mercury');
  s.act('add');
  let calls = 0;
  const before = s.snapshot();
  s.subscribe(() => calls++);
  const hostile = { get id() { calls++; return 'earth'; }, toString: () => 'mercury' };
  const bad: unknown[][] = [[],[null],['select'],['select','pluto'],['select',hostile],['select',['earth']],
    ['remove',hostile],['remove','earth'],['prompt','constructor'],['prompt',Symbol()],['select','neptune',true],
    ['add','earth'],['reset',null],['select','meteor','earth'],[hostile],['__proto__']];
  for (const args of bad) assert.equal(s.act(...args as Operation),false);
  assert.equal(s.snapshot(),before);
  assert.equal(calls,0);
});

test('exact draft, mission and binding required across instances', () => {
  const s = setup(), other = setup();
  const draft = s.snapshot(), view = s.owner.snapshot();
  for (const token of [{ ...draft },other.snapshot()]) assert.equal(s.apply(token,view,() => true,'select','neptune'),false);
  for (const token of [{ ...view },other.owner.snapshot()]) assert.equal(s.apply(draft,token,() => true,'select','neptune'),false);
  assert.equal(s.apply(draft,view,() => false,'select','neptune'),false);
  assert.equal(s.apply(draft,view,() => { throw Error(); },'select','neptune'),false);
  assert.equal(s.snapshot(),draft);
  assert.ok(s.act('select','neptune'));
  assert.equal(other.snapshot().selected,null);
});

test('active only, pause closes guidance and preserves comparison and selection', () => {
  assert.equal(setup(false,false).act('select','neptune'),false);
  const s = setup(false);
  for (const action of ['enter','loaded'] as const) {
    assert.equal(s.act('select','neptune'),false);
    s.owner.act(action,s.owner.snapshot());
  }
  s.act('select','jupiter');
  s.act('add');
  s.act('select','mercury');
  s.act('add');
  s.act('select','neptune');
  const before = s.snapshot();
  s.act('prompt','reflect');
  s.owner.act('pause',s.owner.snapshot());
  assert.equal(s.act('reset'),false);
  s.owner.act('resume',s.owner.snapshot());
  assert.deepEqual(s.snapshot(),before);
  s.owner.act('complete',s.owner.snapshot());
  assert.equal(s.act('select','neptune'),false);
  s.owner.act('completed',s.owner.snapshot());
  assert.equal(s.act('select','neptune'),false);
});

test('ordinary recursive operations rejected for all changing actions', () => {
  const s = setup();
  const results: boolean[] = [];
  s.subscribe(() => results.push(s.act('select','saturn')));
  s.act('select','mercury');
  s.act('add');
  s.act('remove','mercury');
  s.act('add');
  s.act('clearPair');
  s.act('prompt','example');
  s.act('close');
  s.act('select','neptune');
  s.act('reset');
  assert.deepEqual(results,Array(9).fill(false));
});

test('subscriber cohorts skip removals and defer additions even after exceptions', () => {
  const s = setup();
  const events: string[] = [];
  let remove: () => void;
  s.subscribe(() => {
    events.push('first');
    remove();
    s.subscribe(() => events.push('new'));
    throw Error();
  });
  remove = s.subscribe(() => events.push('removed'));
  s.subscribe(() => events.push('last'));
  s.act('select','earth');
  s.act('select','neptune');
  assert.deepEqual(events, ['first','last','first','last','new']);
});

test('binding evaluation cannot reenter or outlive synchronous invalidation', () => {
  const s = setup();
  let nested = true, count = 0;
  s.subscribe(() => count++);
  assert.equal(s.apply(s.snapshot(), s.owner.snapshot(), () => {
    nested = s.act('select','neptune');
    s.owner.invalidate();
    return true;
  }, 'select','earth'), false);
  assert.equal(nested, false);
  assert.equal(count, 0);
});

for (const end of ['invalidate','release','complete'] as const) {
  test(end + ' interrupts selection change, passive observers get final observation only', () => {
    const s = setup();
    const first = s.snapshot();
    s.act('select','mercury');
    s.act('add');
    const seen: unknown[] = [];
    s.subscribe(() => {
      if (end === 'release') s.release();
      if (end === 'invalidate') s.owner.invalidate();
      if (end === 'complete') s.owner.act('complete',s.owner.snapshot());
    });
    s.subscribe(() => seen.push(s.snapshot()));
    s.act('select','neptune');
    assert.deepEqual(seen, [first]);
    let lateCalls = 0;
    s.subscribe(() => lateCalls++);
    s.release();
    s.release();
    assert.equal(s.act('select','neptune'), false);
    assert.equal(lateCalls, 0);
    assert.equal(seen.length, 1);
  });
}

test('pause and then disposal supersede a guidance delivery', () => {
  const s = setup();
  s.act('select','earth');
  const seen: unknown[] = [];
  s.subscribe(() => {
    if (s.snapshot().prompt) s.owner.act('pause',s.owner.snapshot());
    else s.release();
  });
  s.subscribe(() => seen.push(s.snapshot().selected));
  s.act('prompt','another');
  assert.deepEqual(seen,[null]);
  assert.equal(s.owner.snapshot().phase,'disposed');
});
