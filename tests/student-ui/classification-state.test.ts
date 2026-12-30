import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groups, objects } from '../../src/student/missions/classification/classificationObjects';
import { canReset, createCosmicClassification, membersOf, type Operation } from '../../src/student/missions/classification/classificationState';

function setup(active = true, eligible = true) {
  const s = createCosmicClassification(eligible);
  const { owner } = s;
  if (active) {
    owner.act('enter', owner.snapshot());
    owner.act('loaded', owner.snapshot());
  }
  const act = (...args: Operation) => s.apply(s.snapshot(), owner.snapshot(), () => true, ...args);
  function check() {
    const ids = [...groups, null].flatMap(group => membersOf(s.snapshot(), group).map(item => item.id));
    assert.deepEqual(ids.sort(), objects.map(item => item.id).sort());
    assert.ok(Object.isFrozen(s.snapshot()) && Object.isFrozen(s.snapshot().members));
  }
  return { ...s, act, check };
}

test('initial, selection, clearing, guidance and unchanged operations have no history', () => {
  const s = setup();
  s.check();
  const first = s.snapshot();
  assert.deepEqual(membersOf(first, null), objects);
  assert.equal(canReset(first), false);
  for (const action of ['clear','close','reset','remove','undo','edit'] as const) assert.equal(s.act(action), false);
  assert.equal(s.snapshot(), first);
  assert.ok(s.act('select','moon'));
  assert.equal(s.act('select','moon'), false);
  assert.ok(s.act('prompt','guide'));
  assert.equal(s.act('prompt','guide'), false);
  assert.ok(s.act('close'));
  assert.ok(s.act('clear'));
  assert.equal(s.act('undo'), false);
  assert.deepEqual(s.snapshot(), first);
});

test('every object can move through every group without losing or duplicating any member', () => {
  const s = setup();
  for (const { id } of objects) {
    s.act('select', id);
    for (const group of groups) {
      const before = s.snapshot().members;
      assert.ok(s.act('place', group));
      const after = s.snapshot();
      assert.deepEqual(after.members, { ...before, [id]: group });
      assert.equal(after.selected, id);
      assert.equal(s.act('place', group), false);
      assert.equal(s.snapshot(), after);
      s.check();
    }
  }
  assert.deepEqual(membersOf(s.snapshot(), 'C'), objects);
  for (const { id } of objects) {
    s.act('select', id);
    assert.ok(s.act('remove'));
    assert.equal(s.snapshot().members[id], null);
    assert.equal(s.snapshot().selected, id);
    s.check();
  }
  assert.deepEqual(membersOf(s.snapshot(), null), objects);
});

test('Undo restores only membership after removal, transfer and placement', () => {
  const s = setup();
  s.act('select','earth');
  const first = s.snapshot();
  s.act('place','A');
  s.act('place','A');
  s.act('place','B');
  s.act('remove');
  s.act('select','comet');
  s.act('prompt','reflect');
  for (const expected of ['B','A',null]) {
    assert.ok(s.act('undo'));
    assert.equal(s.snapshot().members.earth, expected);
    assert.equal(s.snapshot().selected, 'comet');
    assert.equal(s.snapshot().prompt, 'reflect');
    s.check();
  }
  assert.equal(s.act('undo'), false);
  assert.notEqual(s.snapshot(), first);
});

test('only latest twenty changes retained, Reset clears history, guidance and selection', () => {
  const s = setup();
  const first = s.snapshot();
  s.act('select','sun');
  for (let i = 0; i < 21; i++) assert.ok(s.act('place', i % 2 ? 'C' : 'A'));
  for (let i = 0; i < 20; i++) assert.ok(s.act('undo'));
  assert.equal(s.act('undo'), false);
  assert.equal(s.snapshot().members.sun, 'A');
  s.act('remove');
  s.act('prompt','question');
  assert.ok(s.act('reset'));
  assert.deepEqual(s.snapshot(), first);
  assert.equal(s.act('undo'), false);
  assert.equal(s.act('reset'), false);
});

test('invalid identifiers, action shapes and changing properties cannot publish', () => {
  const s = setup();
  assert.equal(s.act('place','B'), false);
  s.act('select','sun');
  const before = s.snapshot();
  let reads = 0, count = 0;
  s.subscribe(() => count++);
  const hostile = { get id() { reads++; return reads === 1 ? 'sun' : 'bad'; }, toString: () => 'A' };
  const invalid: unknown[][] = [[], ['reset',true], ['place'], ['place','D'], ['place',null], ['remove','sun'],
    ['select','venus'], ['prompt','answer'], ['select',hostile], ['place',hostile], [hostile], ['__proto__'],
    ['place',['A']], ['select',Symbol()], ['place','A','B'], ['prompt',undefined], ['select','constructor']];
  for (const args of invalid) assert.equal(s.act(...args as Operation), false);
  assert.equal(reads, 0);
  assert.equal(count, 0);
  assert.equal(s.snapshot(), before);
});

test('exact draft, mission and binding required, even after equivalent Undo', () => {
  const s = setup(), other = setup();
  const draft = s.snapshot(), view = s.owner.snapshot();
  let count = 0;
  s.subscribe(() => count++);
  for (const token of [{ ...draft }, other.snapshot()]) assert.equal(s.apply(token, view, () => true, 'review'), false);
  for (const token of [{ ...view }, other.owner.snapshot()]) assert.equal(s.apply(draft, token, () => true, 'review'), false);
  assert.equal(s.apply(draft, view, () => false, 'review'), false);
  assert.equal(s.apply(draft, view, () => { throw Error(); }, 'review'), false);
  assert.equal(count, 0);
  s.act('select','sun');
  const selected = s.snapshot();
  s.act('place','C');
  s.act('undo');
  assert.deepEqual(s.snapshot(), selected);
  assert.equal(s.apply(selected, view, () => true, 'review'), false);
  assert.equal(other.snapshot().selected, null);
});

test('review locks arrangement, permits reflection and preserves history through pause', () => {
  const s = setup();
  s.act('select','saturn');
  s.act('place','C');
  assert.ok(s.act('review'));
  const frozen = s.snapshot();
  for (const op of [['select','earth'],['clear'],['place','A'],['remove'],['undo'],['reset'],['review']] as const) {
    assert.equal(s.act(...op), false);
  }
  assert.equal(s.snapshot(), frozen);
  assert.ok(s.act('prompt','reflect'));
  s.owner.act('pause', s.owner.snapshot());
  assert.deepEqual(s.snapshot(), frozen);
  assert.equal(s.act('edit'), false);
  s.owner.act('resume', s.owner.snapshot());
  assert.deepEqual(s.snapshot(), frozen);
  assert.ok(s.act('edit'));
  assert.ok(s.act('undo'));
  assert.equal(s.snapshot().members.saturn, null);
});

test('mutations restricted to active, pause preserves editing and closes guidance', () => {
  assert.equal(setup(false,false).act('review'), false);
  const s = setup(false);
  for (const action of ['enter','loaded'] as const) {
    assert.equal(s.act('review'), false);
    s.owner.act(action,s.owner.snapshot());
  }
  s.act('select','moon');
  s.act('place','A');
  const prior = s.snapshot();
  s.act('prompt','guide');
  s.owner.act('pause',s.owner.snapshot());
  assert.equal(s.act('undo'), false);
  s.owner.act('resume',s.owner.snapshot());
  assert.deepEqual(s.snapshot(), prior);
  assert.ok(s.act('undo'));
  s.owner.act('complete',s.owner.snapshot());
  assert.equal(s.act('review'), false);
  s.owner.act('completed',s.owner.snapshot());
  assert.equal(s.act('review'), false);
});

test('recursive edits rejected across every changing operation without corrupting history', () => {
  const s = setup();
  const results: boolean[] = [];
  s.subscribe(() => results.push(s.snapshot().review ? s.act('edit') : s.act('select','comet')));
  s.act('select','sun');
  s.act('place','A');
  s.act('place','B');
  s.act('remove');
  s.act('undo');
  assert.equal(s.snapshot().members.sun,'B');
  s.act('review');
  s.act('edit');
  s.act('prompt','guide');
  s.act('reset');
  assert.deepEqual(results, Array(9).fill(false));
  assert.equal(s.act('undo'), false);
  s.check();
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
  s.act('place','C');
  assert.deepEqual(events, ['first','last','first','last','new']);
});

test('binding evaluation cannot reenter or outlive synchronous invalidation', () => {
  const s = setup();
  let nested = true, count = 0;
  s.subscribe(() => count++);
  assert.equal(s.apply(s.snapshot(), s.owner.snapshot(), () => {
    nested = s.act('review');
    s.owner.invalidate();
    return true;
  }, 'select','earth'), false);
  assert.equal(nested, false);
  assert.equal(count, 0);
});

for (const end of ['invalidate','release','complete'] as const) {
  test(end + ' interrupts transfer, passive observers get final arrangement only', () => {
    const s = setup();
    const first = s.snapshot();
    s.act('select','sun');
    s.act('place','A');
    const seen: unknown[] = [];
    s.subscribe(() => {
      if (end === 'release') s.release();
      if (end === 'invalidate') s.owner.invalidate();
      if (end === 'complete') s.owner.act('complete',s.owner.snapshot());
    });
    s.subscribe(() => seen.push(s.snapshot()));
    s.act('place','C');
    assert.deepEqual(seen, [first]);
    let lateCalls = 0;
    s.subscribe(() => lateCalls++);
    s.release();
    s.release();
    assert.equal(s.act('review'), false);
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
