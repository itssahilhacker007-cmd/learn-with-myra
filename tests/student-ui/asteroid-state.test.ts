import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAsteroidExplorer, type Operation } from '../../src/student/missions/asteroids/asteroidState';

function setup(active = true, eligible = true) {
  const s = createAsteroidExplorer(eligible);
  const { owner } = s;
  if (active) {
    owner.act('enter', owner.snapshot());
    owner.act('loaded', owner.snapshot());
  }
  const act = (...args: Operation) => s.apply(s.snapshot(), owner.snapshot(), () => true, ...args);
  return { ...s, act };
}

test('immutable initial draft, switching and independent cyclic motion', () => {
  const s = setup();
  const first = s.snapshot();
  assert.deepEqual(first, { selected:null, comparison:false, prompt:null,
    positions:{'asteroid-a':1,'asteroid-b':1,'asteroid-c':1,'asteroid-d':1} });
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.positions));
  let n = 1;
  for (const id of ['asteroid-a','asteroid-b','asteroid-c','asteroid-d'] as const) {
    assert.ok(s.act('select',id));
    assert.ok(s.act('previous'));
    assert.equal(s.snapshot().positions[id],8);
    assert.ok(s.act('next'));
    assert.equal(s.snapshot().positions[id],1);
    for (let i=0;i<n;i++) assert.ok(s.act('next'));
    n++;
  }
  const positions = s.snapshot().positions;
  assert.ok(Object.isFrozen(positions));
  assert.deepEqual(Object.values(positions),[2,3,4,5]);
  assert.ok(s.act('clear'));
  assert.equal(s.snapshot().selected,null);
  assert.ok(s.act('select','asteroid-b'));
  assert.equal(s.snapshot().positions,positions);
  assert.ok(s.act('compare'));
  assert.ok(s.snapshot().comparison);
  assert.ok(s.act('compare'));
  assert.equal(s.snapshot().comparison,false);
});

test('reset restores every field and never revives initial authority', () => {
  const single: Operation[] = [['select','asteroid-a'],['next']];
  const multi: Operation[] = [...single,['select','asteroid-b'],['previous']];
  const sequences: Operation[][] = [single,multi,[...single,...Array(7).fill(['next'])],
    [['compare']],[['prompt','guide']],[...multi,['compare'],['prompt','reflect']]];
  for (const sequence of sequences) {
    const s = setup(), initial = s.snapshot();
    for (const args of sequence) assert.ok(s.act(...args));
    assert.ok(s.act('reset'));
    const reset = s.snapshot();
    assert.deepEqual(reset, initial);
    assert.equal(s.act('reset'),false);
    assert.equal(s.snapshot(),reset);
    assert.equal(s.apply(initial,s.owner.snapshot(),() => true,'compare'),false);
  }
});

test('no publication for malformed actions or unavailable moves', () => {
  const s = setup(), before = s.snapshot();
  let calls = 0;
  s.subscribe(() => calls++);
  const bad: unknown[][] = [[],['next'],['previous'],['close'],['clear'],['reset'],['select'],
    ['select','asteroid-e'],['select',['asteroid-a']],['select',{toString(){throw Error();}}],
    ['select','asteroid-a',1],['compare',undefined],['prompt','bad'],['next',2],['__proto__'],[null]];
  for (const args of bad) assert.equal(s.act(...args as Operation),false);
  assert.equal(s.snapshot(),before);
  assert.equal(calls,0);
});

test('exact draft, mission and binding required across instances', () => {
  const s = setup(), other = setup();
  const draft = s.snapshot(), view = s.owner.snapshot();
  for (const token of [{ ...draft },other.snapshot()]) assert.equal(s.apply(token,view,() => true,'select','asteroid-d'),false);
  for (const token of [{ ...view },other.owner.snapshot()]) assert.equal(s.apply(draft,token,() => true,'select','asteroid-d'),false);
  assert.equal(s.apply(draft,view,() => false,'select','asteroid-d'),false);
  assert.equal(s.apply(draft,view,() => { throw Error(); },'select','asteroid-d'),false);
  assert.equal(s.snapshot(),draft);
  assert.ok(s.act('select','asteroid-d'));
  assert.equal(other.snapshot().selected,null);
});

test('active only, pause closes guidance and preserves comparison and selection', () => {
  assert.equal(setup(false,false).act('select','asteroid-d'),false);
  const s = setup(false);
  for (const action of ['enter','loaded'] as const) {
    assert.equal(s.act('select','asteroid-d'),false);
    s.owner.act(action,s.owner.snapshot());
  }
  s.act('select','asteroid-b');
  s.act('next');
  s.act('select','asteroid-a');
  s.act('next');
  s.act('select','asteroid-d');
  s.act('compare');
  const before = s.snapshot();
  s.act('prompt','reflect');
  s.owner.act('pause',s.owner.snapshot());
  assert.equal(s.act('reset'),false);
  s.owner.act('resume',s.owner.snapshot());
  assert.deepEqual(s.snapshot(),before);
  s.owner.act('complete',s.owner.snapshot());
  assert.equal(s.act('select','asteroid-d'),false);
  s.owner.act('completed',s.owner.snapshot());
  assert.equal(s.act('select','asteroid-d'),false);
});

test('ordinary recursive operations rejected for all changing actions', () => {
  const s = setup();
  const results: boolean[] = [];
  s.subscribe(() => results.push(s.act('select','asteroid-c')));
  s.act('select','asteroid-a');
  s.act('next');
  s.act('previous');
  s.act('next');
  s.act('compare');
  s.act('prompt','example');
  s.act('close');
  s.act('select','asteroid-d');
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
  s.act('select','asteroid-b');
  s.act('select','asteroid-d');
  assert.deepEqual(events, ['first','last','first','last','new']);
});

test('binding evaluation cannot reenter or outlive synchronous invalidation', () => {
  const s = setup();
  let nested = true, count = 0;
  s.subscribe(() => count++);
  assert.equal(s.apply(s.snapshot(), s.owner.snapshot(), () => {
    nested = s.act('select','asteroid-d');
    s.owner.invalidate();
    return true;
  }, 'select','asteroid-b'), false);
  assert.equal(nested, false);
  assert.equal(count, 0);
});

for (const end of ['invalidate','release','complete'] as const) {
  test(end + ' interrupts selection change, passive observers get final observation only', () => {
    const s = setup();
    const first = s.snapshot();
    s.act('select','asteroid-a');
    s.act('next');
    s.act('compare');
    s.act('prompt','guide');
    const seen: unknown[] = [];
    s.subscribe(() => {
      if (end === 'release') s.release();
      if (end === 'invalidate') s.owner.invalidate();
      if (end === 'complete') s.owner.act('complete',s.owner.snapshot());
    });
    s.subscribe(() => seen.push(s.snapshot()));
    s.act('select','asteroid-d');
    assert.deepEqual(seen, [first]);
    let lateCalls = 0;
    s.subscribe(() => lateCalls++);
    s.release();
    s.release();
    assert.equal(s.act('select','asteroid-d'), false);
    assert.equal(lateCalls, 0);
    assert.equal(seen.length, 1);
  });
}

test('pause and then disposal supersede a guidance delivery', () => {
  const s = setup();
  s.act('select','asteroid-b');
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
