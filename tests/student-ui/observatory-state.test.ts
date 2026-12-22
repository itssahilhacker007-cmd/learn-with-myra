import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNightSkyObservatory, type Operation } from '../../src/student/missions/observatory/observatoryState';

function setup(active = true, eligible = true) {
  const s = createNightSkyObservatory(eligible);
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
  assert.deepEqual(before, { selected: null, comparison: [], prompt: null, overlay: false });
  assert.ok(Object.isFrozen(before) && Object.isFrozen(before.comparison));
  let count = 0;
  s.subscribe(() => count++);
  for (const op of ['clear','clearPair','add','close','reset'] as const) assert.equal(s.act(op), false);
  assert.equal(s.snapshot(), before);
  s.act('select','star');
  assert.equal(s.act('select','star'), false);
  s.act('select','moon');
  assert.equal(s.snapshot().selected,'moon');
  s.act('clear');
  assert.deepEqual(s.snapshot(), before);
  assert.equal(count, 3);
});

test('duplicate and third additions leave the pair untouched, either entry can be removed', () => {
  const s = setup();
  s.act('select','star');
  assert.ok(s.act('add'));
  const one = s.snapshot();
  assert.equal(s.act('add'), false);
  assert.equal(s.snapshot(), one);
  s.act('select','moon');
  s.act('add');
  s.act('select','venus');
  const full = s.snapshot();
  assert.ok(Object.isFrozen(full.comparison));
  assert.deepEqual(full.comparison,['star','moon']);
  let count = 0;
  s.subscribe(() => count++);
  assert.equal(s.act('add'),false);
  assert.equal(s.act('remove','venus'),false);
  assert.equal(s.snapshot(),full);
  assert.equal(count,0);
  s.act('remove','star');
  assert.deepEqual(s.snapshot().comparison,['moon']);
  s.act('add');
  s.act('remove','venus');
  assert.deepEqual(s.snapshot().comparison,['moon']);
  s.act('clearPair');
  assert.deepEqual(s.snapshot().comparison,[]);
  assert.equal(s.snapshot().selected,'venus');
});

test('pattern toggles preserve prompt, selection and exact comparison reference', () => {
  const s = setup();
  s.act('select','meteor');
  s.act('add');
  s.act('prompt','guide');
  const before = s.snapshot();
  assert.equal(s.act('prompt','guide'),false);
  s.act('toggle');
  assert.deepEqual(s.snapshot(),{ ...before, overlay: true });
  assert.equal(s.snapshot().comparison,before.comparison);
  s.act('toggle');
  assert.deepEqual(s.snapshot(),before);
  assert.notEqual(s.snapshot(),before);
});

for (const scenario of ['selection','pair','pattern','guidance','combined']) {
  test('Reset after ' + scenario, () => {
    const s = setup(), initial = s.snapshot();
    if (scenario === 'selection') s.act('select','moon');
    if (scenario === 'pair' || scenario === 'combined') {
      s.act('select','moon');
      s.act('add');
      s.act('select','venus');
      s.act('add');
      if (scenario === 'pair') s.act('clear');
    }
    if (scenario === 'pattern' || scenario === 'combined') s.act('toggle');
    if (scenario === 'guidance' || scenario === 'combined') s.act('prompt','guide');
    assert.ok(s.act('reset'));
    const restored = s.snapshot();
    assert.deepEqual(restored,initial);
    assert.notEqual(restored,initial);
    assert.equal(s.act('reset'),false);
    assert.equal(s.snapshot(),restored);
    assert.equal(s.apply(initial,s.owner.snapshot(),() => true,'toggle'),false);
  });
}

test('unsupported identifiers, coercion and wrong arity cannot change state', () => {
  const s = setup();
  s.act('select','star');
  s.act('add');
  let calls = 0;
  const before = s.snapshot();
  s.subscribe(() => calls++);
  const hostile = { get id() { calls++; return 'moon'; }, toString: () => 'star' };
  const bad: unknown[][] = [[],[null],['select'],['select','mars'],['select',hostile],['select',['moon']],
    ['remove',hostile],['remove','earth'],['prompt','constructor'],['prompt',Symbol()],['toggle',true],
    ['add','moon'],['reset',null],['select','meteor','moon'],[hostile],['__proto__']];
  for (const args of bad) assert.equal(s.act(...args as Operation),false);
  assert.equal(s.snapshot(),before);
  assert.equal(calls,0);
});

test('exact draft, mission and binding required across instances', () => {
  const s = setup(), other = setup();
  const draft = s.snapshot(), view = s.owner.snapshot();
  for (const token of [{ ...draft },other.snapshot()]) assert.equal(s.apply(token,view,() => true,'toggle'),false);
  for (const token of [{ ...view },other.owner.snapshot()]) assert.equal(s.apply(draft,token,() => true,'toggle'),false);
  assert.equal(s.apply(draft,view,() => false,'toggle'),false);
  assert.equal(s.apply(draft,view,() => { throw Error(); },'toggle'),false);
  assert.equal(s.snapshot(),draft);
  assert.ok(s.act('toggle'));
  assert.equal(other.snapshot().overlay,false);
});

test('active only, pause closes guidance and preserves comparison, selection and overlay', () => {
  assert.equal(setup(false,false).act('toggle'),false);
  const s = setup(false);
  for (const action of ['enter','loaded'] as const) {
    assert.equal(s.act('toggle'),false);
    s.owner.act(action,s.owner.snapshot());
  }
  s.act('select','dipper');
  s.act('add');
  s.act('select','star');
  s.act('add');
  s.act('toggle');
  const before = s.snapshot();
  s.act('prompt','reflect');
  s.owner.act('pause',s.owner.snapshot());
  assert.equal(s.act('reset'),false);
  s.owner.act('resume',s.owner.snapshot());
  assert.deepEqual(s.snapshot(),before);
  s.owner.act('complete',s.owner.snapshot());
  assert.equal(s.act('toggle'),false);
  s.owner.act('completed',s.owner.snapshot());
  assert.equal(s.act('toggle'),false);
});

test('ordinary recursive operations rejected for all changing actions', () => {
  const s = setup();
  const results: boolean[] = [];
  s.subscribe(() => results.push(s.act('toggle')));
  s.act('select','star');
  s.act('add');
  s.act('remove','star');
  s.act('add');
  s.act('clearPair');
  s.act('prompt','example');
  s.act('close');
  s.act('toggle');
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
  s.act('select','moon');
  s.act('toggle');
  assert.deepEqual(events, ['first','last','first','last','new']);
});

test('binding evaluation cannot reenter or outlive synchronous invalidation', () => {
  const s = setup();
  let nested = true, count = 0;
  s.subscribe(() => count++);
  assert.equal(s.apply(s.snapshot(), s.owner.snapshot(), () => {
    nested = s.act('toggle');
    s.owner.invalidate();
    return true;
  }, 'select','moon'), false);
  assert.equal(nested, false);
  assert.equal(count, 0);
});

for (const end of ['invalidate','release','complete'] as const) {
  test(end + ' interrupts overlay change, passive observers get final observation only', () => {
    const s = setup();
    const first = s.snapshot();
    s.act('select','star');
    s.act('add');
    const seen: unknown[] = [];
    s.subscribe(() => {
      if (end === 'release') s.release();
      if (end === 'invalidate') s.owner.invalidate();
      if (end === 'complete') s.owner.act('complete',s.owner.snapshot());
    });
    s.subscribe(() => seen.push(s.snapshot()));
    s.act('toggle');
    assert.deepEqual(seen, [first]);
    let lateCalls = 0;
    s.subscribe(() => lateCalls++);
    s.release();
    s.release();
    assert.equal(s.act('toggle'), false);
    assert.equal(lateCalls, 0);
    assert.equal(seen.length, 1);
  });
}

test('pause and then disposal supersede a guidance delivery', () => {
  const s = setup();
  s.act('select','moon');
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
