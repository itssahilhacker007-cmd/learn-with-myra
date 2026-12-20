import { test } from 'node:test';
import assert from 'node:assert/strict';
import { choices, copy, headings, material, type GuidanceId } from '../../src/student/missions/solar/solarGuidanceContent';
import { createSolarGuidance, type GuidanceAction, type GuidanceView } from '../../src/student/missions/solar/solarGuidanceState';
import { createSolarMission } from '../../src/student/missions/solar/solarState';

function setup() {
  const mission = createSolarMission(true);
  const { owner } = mission;
  const guidance = createSolarGuidance(mission, choices);
  const { snapshot, apply, subscribe } = guidance;
  const act = (action: GuidanceAction) => apply(action, snapshot(), owner.snapshot(), () => true);
  const show = (id: GuidanceId) => act({ kind: 'show', id });
  owner.act('enter', owner.snapshot());
  owner.act('loaded', owner.snapshot());
  return { guidance, owner, mission, snapshot, apply, subscribe, act, show };
}

test('GR-F01 a changing getter cannot authorize the ready-only objective', () => {
  const { mission, owner } = setup();
  let reads = 0;
  const supplied: GuidanceId[] = [];
  Object.defineProperty(supplied, 0, { get() {
    if (reads >= 3) throw Error('Unexpected fourth read');
    return ++reads < 3 ? 'question' : 'objective';
  } });
  const g = createSolarGuidance(mission, supplied);
  let publications = 0;
  g.subscribe(() => { publications++; });
  const before = g.snapshot();
  const accepted = g.apply({ kind: 'show', id: 'objective' } as unknown as GuidanceAction,
    before, owner.snapshot(), () => true);
  assert.deepEqual({ reads, retained: g.items, accepted, publications },
    { reads: 1, retained: ['question'], accepted: false, publications: 0 });
  assert.equal(g.snapshot(), before);
  assert.ok(g.apply({ kind: 'show', id: 'question' }, before, owner.snapshot(), () => true));
});

test('custom iterators cannot replace, expand or conceal indexed values', () => {
  const { mission, owner } = setup();
  let iterations = 0;
  function custom(values: unknown[]) {
    Object.defineProperty(values, Symbol.iterator, { value: function* () {
      iterations++;
      yield* choices;
      yield 'objective';
    } });
    return values as GuidanceId[];
  }
  const supplied = custom(['example']);
  const g = createSolarGuidance(mission, supplied);
  supplied[0] = 'reflection';
  assert.deepEqual(g.items, ['example']);
  assert.throws(() => createSolarGuidance(mission, custom(['example', 'example'])), TypeError);
  assert.throws(() => createSolarGuidance(mission, custom(['objective'])), TypeError);
  assert.equal(iterations, 0);
  let calls = 0;
  g.subscribe(() => { calls++; });
  const before = g.snapshot();
  for (const id of ['reflection', 'introduction', 'objective', 'unknown', null, {}, ['example']]) {
    assert.equal(g.apply({ kind: 'show', id } as GuidanceAction, before, owner.snapshot(), () => true), false);
  }
  assert.equal(calls, 0);
  assert.equal(g.snapshot(), before);
});

test('rejects sparse, inherited, ready-only and malformed values without coercion', () => {
  const { mission } = setup();
  const inherited = Object.setPrototypeOf(new Array(1), { 0: 'question' });
  const object = { toString() { throw Error('Unexpected coercion'); } };
  for (const input of [null, {}, 'question', new Array(1), inherited, ['introduction'], ['objective'],
    ['unknown'], [undefined], [null], [1], [object], [['question']]]) {
    assert.throws(() => createSolarGuidance(mission, input as GuidanceId[]), TypeError);
  }
});

test('invalid captured lengths fail before reading any position, getter failures precede subscription', () => {
  const { mission, owner } = setup();
  let subscriptions = 0;
  const tracked = { ...mission, owner: { ...owner, subscribe(notify: () => void) {
    subscriptions++;
    return owner.subscribe(notify);
  } } };
  for (const length of [-1, 1.5, NaN, Infinity, '1', 6]) {
    const input = new Proxy<GuidanceId[]>(['question'], { get(_, key) {
      if (key === 'length') return length;
      throw Error('Unexpected position read');
    } });
    assert.throws(() => createSolarGuidance(tracked, input), TypeError);
  }
  const throwing: GuidanceId[] = ['example', 'reflection'];
  const failure = Error('Getter failed');
  Object.defineProperty(throwing, 1, { get() { throw failure; } });
  assert.throws(() => createSolarGuidance(tracked, throwing), error => error === failure);
  assert.equal(subscriptions, 0);
});

test('empty, single and all five selectable items retain the supplied order with one read each', () => {
  const { mission, owner } = setup();
  for (const values of [[], ['guidance'], [...choices].reverse()] as GuidanceId[][]) {
    const reads: PropertyKey[] = [];
    const input = new Proxy(values, { get(target, key) {
      reads.push(key);
      return Reflect.get(target, key);
    } });
    const g = createSolarGuidance(mission, input);
    assert.deepEqual(g.items, values);
    assert.ok(Object.isFrozen(g.items));
    for (const id of choices) {
      assert.equal(g.apply({ kind: 'show', id }, g.snapshot(), owner.snapshot(), () => true), values.includes(id));
    }
    assert.deepEqual(reads, ['length', ...values.map((_, index) => String(index))]);
    g.release();
  }
});

test('seven frozen bilingual items, immutable labels and bounded supplied subset', () => {
  assert.deepEqual(Object.keys(material), ['introduction', 'objective', ...choices]);
  for (const inventory of [copy, headings, material]) {
    assert.ok(Object.isFrozen(inventory));
    for (const pair of Object.values(inventory)) {
      assert.ok(Object.isFrozen(pair));
      assert.match(pair.en, /[a-z]/);
      assert.match(pair.mr, /[\u0900-\u097f]/);
      assert.doesNotMatch(pair.mr, /[a-z]/i);
    }
  }
  const { mission, owner } = setup();
  const supplied: GuidanceId[] = ['question'];
  const subset = createSolarGuidance(mission, supplied);
  supplied.push('reflection');
  assert.deepEqual(subset.items, ['question']);
  assert.ok(Object.isFrozen(subset.items));
  assert.equal(subset.apply({ kind: 'show', id: 'reflection' }, subset.snapshot(), owner.snapshot(), () => true), false);
  assert.throws(() => createSolarGuidance(mission, ['example', 'example']));
  assert.throws(() => createSolarGuidance(mission, ['other' as GuidanceId]));
  assert.throws(() => createSolarGuidance(mission, [...choices, 'question']));
});

test('only explicit valid selection changes the exact current snapshot', () => {
  const { snapshot, act, show, apply, owner } = setup();
  const initial = snapshot();
  assert.ok(Object.isFrozen(initial));
  assert.deepEqual(initial, { selected: null });
  for (const input of [null, [], false, {}, { kind: 'show' }, { kind: 'show', id: 'unknown' },
    { kind: 'show', id: 'objective' }, { kind: 'close', id: 'example' }, { kind: 'grade' },
    { kind: 'show', id: 'example', answer: 'x' }]) assert.equal(act(input as GuidanceAction), false);
  assert.equal(snapshot(), initial);
  assert.ok(show('question'));
  const selected = snapshot();
  assert.ok(Object.isFrozen(selected));
  assert.equal(show('question'), false);
  assert.equal(snapshot(), selected);
  assert.equal(apply({ kind: 'close' }, { ...selected }, owner.snapshot(), () => true), false);
  assert.equal(apply({ kind: 'close' }, initial, owner.snapshot(), () => true), false);
  assert.ok(act({ kind: 'close' }));
  assert.notEqual(snapshot(), initial);
  assert.equal(snapshot().selected, null);
});

test('foreign views, foreign drafts and obsolete bindings cannot act', () => {
  const a = setup(), b = setup();
  const action = { kind: 'show', id: 'alternative' } as const;
  const before = b.snapshot();
  assert.equal(b.apply(action, a.snapshot(), b.owner.snapshot(), () => true), false);
  assert.equal(b.apply(action, before, a.owner.snapshot(), () => true), false);
  assert.equal(b.apply(action, before, b.owner.snapshot(), () => false), false);
  assert.equal(b.snapshot(), before);
  a.guidance.release();
  a.guidance.release();
  assert.equal(a.show('question'), false);
  assert.ok(b.show('example'));
});

test('entry, pause, resume and completion never open or advance guidance', () => {
  const mission = createSolarMission(true);
  const { owner } = mission;
  const g = createSolarGuidance(mission, choices);
  const show = () => g.apply({ kind: 'show', id: 'question' }, g.snapshot(), owner.snapshot(), () => true);
  assert.equal(show(), false);
  owner.act('enter', owner.snapshot());
  assert.equal(show(), false);
  owner.act('loaded', owner.snapshot());
  assert.equal(g.snapshot().selected, null);
  const view = owner.snapshot();
  assert.ok(show());
  owner.act('pause', view);
  assert.equal(g.snapshot().selected, null);
  assert.equal(show(), false);
  assert.equal(owner.snapshot().phase, 'paused');
  owner.act('resume', owner.snapshot());
  assert.equal(g.snapshot().selected, null);
  assert.equal(g.apply({ kind: 'show', id: 'example' }, g.snapshot(), view, () => true), false);
  assert.ok(show());
  owner.act('complete', owner.snapshot());
  assert.equal(g.snapshot().selected, null);
  assert.equal(show(), false);
  owner.act('completed', owner.snapshot());
  assert.equal(show(), false);
  assert.equal(g.available(), false);
});

test('finite observer cohorts isolate failures, recursion, additions and repeated removals', () => {
  const { subscribe, show, snapshot } = setup();
  const calls: string[] = [];
  let nested = 0, attempts = 0;
  subscribe(() => { throw Error('observer'); });
  const off = subscribe(() => {
    remove();
    subscribe(() => calls.push('late'));
    if (++attempts < 6 && show('alternative')) nested++;
  });
  const remove = subscribe(() => calls.push('removed'));
  subscribe(() => calls.push(snapshot().selected!));
  assert.ok(show('example'));
  assert.deepEqual({ attempts, nested, calls }, { attempts: 1, nested: 0, calls: ['example'] });
  off();
  off();
  assert.ok(show('reflection'));
  assert.deepEqual(calls, ['example', 'reflection', 'late']);
});

for (const interrupt of ['invalidate', 'dispose'] as const) {
  test(interrupt + ' supersedes ordinary delivery and clears listeners after the final snapshot', () => {
    const { owner, subscribe, snapshot, show, guidance } = setup();
    const first: GuidanceView[] = [], last: GuidanceView[] = [];
    let depth = 0, peak = 0;
    subscribe(() => first.push(snapshot()));
    subscribe(() => {
      peak = Math.max(peak, ++depth);
      if (snapshot().selected) owner[interrupt]();
      depth--;
    });
    subscribe(() => last.push(snapshot()));
    show('guidance');
    assert.equal(peak, 1);
    assert.deepEqual(first.map(item => item.selected), ['guidance', null]);
    assert.equal(first[1], snapshot());
    assert.deepEqual(last, [snapshot()]);
    assert.equal(last[0], snapshot());
    assert.equal(guidance.available(), false);
    assert.equal(show('example'), false);
    guidance.release();
    owner.dispose();
    assert.equal(last.length, 1);
  });
}

test('pause then terminal interruption during delivery remains bounded to three passes', () => {
  const { owner, subscribe, show, guidance } = setup();
  let calls = 0;
  subscribe(() => {
    calls++;
    if (calls === 1) owner.act('pause', owner.snapshot());
    if (calls === 2) owner.dispose();
  });
  show('reflection');
  assert.equal(calls, 3);
  assert.equal(guidance.available(), false);
});
