import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCosmicWorld, syntheticDemo, type Operation } from '../../src/student/missions/world/cosmicWorldState';

function setup() {
  const w = createCosmicWorld(syntheticDemo);
  return { ...w, act: (...args: Operation) => w.apply(w.snapshot(),() => true,...args) };
}

test('missing or malformed fixture, language or operation fails closed', () => {
  for (const fixture of [undefined,null,true,{},Symbol('Cosmic Adventure preview')]) {
    const w = createCosmicWorld(fixture as never);
    assert.equal(w.snapshot().mode,'unavailable');
    assert.equal(w.apply(w.snapshot(),() => true,'enter','solar'),false);
  }
  assert.equal(createCosmicWorld(syntheticDemo,'xx' as never).snapshot().mode,'unavailable');
  const w = setup(), initial = w.snapshot();
  assert.deepEqual(initial,{mode:'map',focus:null,lang:'en',active:null});
  assert.ok(Object.isFrozen(initial));
  for (const args of [[],['enter'],['enter','moon',1],['enter',{}],['language','fr'],['language','en'],['depart'],['unknown']]) {
    assert.equal(w.act(...args as Operation),false);
  }
  assert.equal(w.snapshot(),initial);
});

test('exact view, committed authority, no duplicate entry or early departure', () => {
  const w = setup(), initial = w.snapshot();
  for (const view of [{...initial},setup().snapshot()]) assert.equal(w.apply(view,() => true,'enter','solar'),false);
  assert.equal(w.apply(initial,() => false,'enter','moon'),false);
  assert.equal(w.apply(initial,() => {throw Error();},'enter','moon'),false);
  assert.ok(w.act('enter','sky'));
  const live = w.snapshot();
  assert.equal(w.apply(initial,() => true,'enter','solar'),false);
  assert.equal(w.act('enter','moon'),false);
  assert.equal(w.act(...['depart'] as unknown as Operation),false);
  assert.equal(w.snapshot(),live);
  assert.ok(w.act('language','mr'));
  assert.equal(w.snapshot().active,live.active);
  w.dispose();
  w.dispose();
  assert.equal(live.active!.owner.snapshot().phase,'disposed');
  assert.equal(w.act('enter','light'),false);
  assert.equal(w.snapshot().active,null);
});

test('controller, active view and session expose only their documented operations', () => {
  const world = createCosmicWorld(syntheticDemo);
  assert.deepEqual(Reflect.ownKeys(world).sort(),['apply','dispose','revoke','snapshot','subscribe']);
  assert.deepEqual(Reflect.ownKeys(Object.getPrototypeOf(world)),['constructor']);
  for (const id of ['sky','light','solar','planets','moon','asteroids','satellite','classification','preview'] as const) {
    const w = createCosmicWorld(syntheticDemo);
    assert.ok(w.apply(w.snapshot(),() => true,'enter',id));
    const view = w.snapshot(), demo = view.active!;
    assert.deepEqual(Reflect.ownKeys(view).sort(),['active','focus','lang','mode']);
    assert.deepEqual(Reflect.ownKeys(demo).sort(),id === 'solar' ?
      ['guidance','id','owner','release','session'] : ['id','owner','release','session']);
    assert.deepEqual(Reflect.ownKeys(demo.owner).sort(),['act','dispose','invalidate','snapshot','subscribe']);
    assert.equal(demo.session.owner,demo.owner);
    for (const object of [w,view,demo,demo.owner,demo.session,...(demo.id === 'solar' ? [demo.guidance] : [])]) {
      for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(object))) {
        assert.equal(descriptor.get,undefined);
        if (typeof descriptor.value === 'function') {
          assert.ok(['apply','dispose','revoke','snapshot','subscribe','release','act','invalidate','available']
            .some(key => Reflect.get(object,key) === descriptor.value));
        }
      }
    }
    w.dispose();
  }
});

test('direct disposal cannot become an authorized return before orphan retirement', async () => {
  const w = setup();
  w.act('enter','moon');
  const live = w.snapshot();
  live.active!.owner.dispose();
  assert.equal(live.active!.owner.snapshot().phase,'disposed');
  for (const args of [['depart'],['depart',true],[{kind:'depart'}],['enter','moon']]) {
    assert.equal(w.apply(live,() => true,...args as Operation),false);
    assert.equal(w.snapshot(),live);
  }
  await Promise.resolve();
  assert.equal(w.snapshot().mode,'unavailable');
  assert.equal(w.snapshot().active,null);
});

test('revocation during authority evaluation cancels entry and nested calls', () => {
  const w = setup();
  let inner = true;
  assert.equal(w.apply(w.snapshot(),() => {
    inner = w.act('enter','sky');
    w.revoke();
    return true;
  },'enter','solar'),false);
  assert.equal(inner,false);
  assert.equal(w.snapshot().mode,'unavailable');
  assert.equal(w.act('enter','sky'),false);
});

test('finite cohorts isolate exceptions, skip removals and defer additions', () => {
  const w = setup(), seen: string[] = [], nested: boolean[] = [];
  let remove: () => void;
  w.subscribe(() => {
    seen.push('first');
    nested.push(w.act('enter','preview'));
    remove();
    w.subscribe(() => seen.push('added'));
    throw Error();
  });
  remove = w.subscribe(() => seen.push('removed'));
  w.subscribe(() => seen.push('last'));
  assert.ok(w.act('language','mr'));
  assert.ok(w.act('language','en'));
  assert.deepEqual(seen,['first','last','first','last','added']);
  assert.deepEqual(nested,[false,false]);
  assert.ok(w.act('enter','moon'));
  w.dispose();
});

test('revocation or disposal interrupts publication and passive listeners see only the terminal view', () => {
  for (const end of ['revoke','dispose'] as const) {
    const w = setup(), seen: string[] = [], cleanup: boolean[] = [];
    w.subscribe(() => {
      const demo = w.snapshot().active;
      if (!demo) return;
      demo.owner.subscribe(() => cleanup.push(w.act('enter','light')));
      w[end]();
    });
    w.subscribe(() => seen.push(w.snapshot().mode));
    assert.equal(w.act('enter','sky'),false);
    assert.deepEqual(seen,[end === 'revoke' ? 'unavailable' : 'closed']);
    assert.deepEqual(cleanup,[false]);
    assert.equal(w.snapshot().active,null);
    w.dispose();
    const count = seen.length;
    w.subscribe(() => seen.push('late'));
    w.dispose();
    assert.equal(seen.length,count);
  }
});

test('owner invalidation revokes the world, including cleanup interrupted by disposal', () => {
  const w = setup();
  w.act('enter','solar');
  const demo = w.snapshot().active!;
  demo.owner.invalidate();
  assert.equal(w.snapshot().mode,'unavailable');
  assert.equal(demo.owner.snapshot().phase,'disposed');
  assert.equal(w.act('enter','preview'),false);
  const other = setup();
  other.act('enter','moon');
  other.snapshot().active!.owner.subscribe(() => other.dispose());
  const seen: string[] = [];
  other.subscribe(() => seen.push(other.snapshot().mode));
  other.revoke();
  assert.deepEqual(seen,['closed']);
});
