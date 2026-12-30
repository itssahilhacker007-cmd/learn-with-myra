import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createChallenge, type Operation } from '../../src/student/missions/challenge/challengeState';

function setup(active = true, eligible = true) {
  const s = createChallenge(eligible);
  const { owner } = s;
  if (active) {
    owner.act('enter', owner.snapshot());
    owner.act('loaded', owner.snapshot());
  }
  const act = (...args: Operation) => s.apply(s.snapshot(), owner.snapshot(), () => true, ...args);
  return { ...s, act };
}

const choose: Operation = ['choose','preview-sky-0'];

test('stable frozen snapshots, replacement, independent choices, markers and clearing', () => {
  const s = setup(), first = s.snapshot();
  assert.deepEqual(first,{current:'preview-sky',choices:{},marked:{},review:false});
  assert.equal(s.snapshot(),first);
  assert.ok(s.act(...choose));
  assert.equal(s.snapshot().current,'preview-sky');
  assert.equal(s.act(...choose),false);
  assert.ok(s.act('choose','preview-sky-2'));
  assert.ok(s.act('mark'));
  assert.ok(s.act('next'));
  assert.ok(s.act('choose','preview-light-1'));
  const draft = s.snapshot();
  for (const d of [first,draft]) assert.ok(Object.isFrozen(d) && Object.isFrozen(d.choices) && Object.isFrozen(d.marked));
  assert.deepEqual(draft.choices,{'preview-sky':'preview-sky-2','preview-light':'preview-light-1'});
  assert.deepEqual(draft.marked,{'preview-sky':true});
  assert.ok(s.act('previous'));
  assert.ok(s.act('clear'));
  assert.equal(s.snapshot().marked,draft.marked);
  assert.deepEqual(s.snapshot().choices,{'preview-light':'preview-light-1'});
  assert.ok(s.act('mark'));
  assert.deepEqual(s.snapshot().marked,{});
});

test('bounded navigation without choices or auto finish, review empty, partial and full', () => {
  const s = setup();
  assert.equal(s.act('previous'),false);
  for (let i=1;i<8;i++) assert.ok(s.act('next'));
  assert.equal(s.act('next'),false);
  assert.equal(s.owner.snapshot().phase,'active');
  assert.equal(s.snapshot().current,'preview-compare');
  const ids = ['preview-sky','preview-light','preview-solar','preview-planet','preview-moon',
    'preview-rock','preview-satellite','preview-compare'] as const;
  for (const [i,id] of ids.entries()) {
    assert.ok(s.act('review'));
    assert.equal(Object.keys(s.snapshot().choices).length,i);
    assert.ok(s.act('revisit',id));
    assert.ok(s.act('choose',id+'-1'));
  }
  assert.ok(s.act('review'));
  assert.equal(Object.keys(s.snapshot().choices).length,8);
  assert.ok(s.act('edit'));
  assert.equal(s.snapshot().current,'preview-compare');
  assert.ok(s.act('go','preview-light'));
});

test('invalid input, other-card options and editing during review never publish', () => {
  const s = setup();
  let calls = 0;
  s.subscribe(() => calls++);
  function reject(list: unknown[][]) {
    const before = s.snapshot(), count = calls;
    for (const args of list) assert.equal(s.act(...args as Operation),false);
    assert.equal(s.snapshot(),before);
    assert.equal(calls,count);
  }
  reject([[],[null],['go',-1],['go',8],['go',1.5],['go','constructor'],['go',['preview-light']],
    ['choose'],['choose','preview-light-1'],['choose',{toString(){throw Error();}}],
    ['choose','preview-sky-0','extra'],['clear'],['mark',null],['edit'],['revisit','preview-sky'],['submit']]);
  s.act(...choose);
  s.act('mark');
  s.act('review');
  reject([['clear'],['mark'],['choose','preview-sky-1'],['next'],['previous'],['go','preview-light'],
    ['review'],['reset'],['revisit','unknown'],['revisit',0]]);
  assert.ok(s.act('revisit','preview-sky'));
});

test('complete reset restores initial values once and revokes earlier authority', () => {
  const paths: Operation[][] = [[choose],[['mark']],[['next']],[choose,['next'],['choose','preview-light-1']],
    [choose,['mark'],['go','preview-planet'],['choose','preview-planet-0'],['mark']]];
  for (const path of paths) {
    const s = setup(), before = s.snapshot();
    for (const op of path) assert.ok(s.act(...op));
    let calls = 0;
    s.subscribe(() => calls++);
    assert.ok(s.act('reset'));
    const reset = s.snapshot();
    assert.deepEqual(reset,before);
    assert.equal(s.act('reset'),false);
    assert.equal(s.apply(before,s.owner.snapshot(),() => true,...choose),false);
    assert.equal(s.snapshot(),reset);
    assert.equal(calls,1);
  }
});

test('exact draft, mission and binding required across instances', () => {
  const s = setup(), other = setup();
  const draft = s.snapshot(), view = s.owner.snapshot();
  for (const token of [{ ...draft },other.snapshot()]) assert.equal(s.apply(token,view,() => true,'go','preview-solar'),false);
  for (const token of [{ ...view },other.owner.snapshot()]) assert.equal(s.apply(draft,token,() => true,'go','preview-solar'),false);
  assert.equal(s.apply(draft,view,() => false,'go','preview-solar'),false);
  assert.equal(s.apply(draft,view,() => { throw Error(); },'go','preview-solar'),false);
  assert.equal(s.snapshot(),draft);
  assert.ok(s.act('go','preview-solar'));
  assert.deepEqual(other.snapshot(),{ current:'preview-sky', choices:{}, marked:{}, review:false });
});

test('active only, pause and resume retain editing and review while revoking callbacks', () => {
  assert.equal(setup(false,false).act('mark'),false);
  const s = setup(false);
  const change = (action: Parameters<typeof s.owner.act>[0]) => assert.ok(s.owner.act(action,s.owner.snapshot()));
  assert.equal(s.act('mark'),false);
  change('enter');
  assert.equal(s.act('mark'),false);
  change('loaded');
  s.act(...choose);
  s.act('mark');
  s.act('next');
  for (const review of [false,true]) {
    if (review) s.act('review');
    const before = s.snapshot(), view = s.owner.snapshot();
    change('pause');
    const op: Operation = review ? ['edit'] : ['mark'];
    assert.equal(s.act(...op),false);
    change('resume');
    assert.equal(s.snapshot(),before);
    assert.equal(s.apply(before,view,() => true,...op),false);
  }
  change('complete');
  assert.equal(s.act('mark'),false);
  change('completed');
  assert.equal(s.act('mark'),false);
  assert.deepEqual(s.snapshot(),setup().snapshot());
});

test('terminal interruptions supersede every editing and review operation', () => {
  const paths: Operation[][] = [[choose],[choose,['choose','preview-sky-1']],[choose,['clear']],
    [choose,['next']],[choose,['mark']],[choose,['review']],[choose,['review'],['edit']],
    [choose,['review'],['revisit','preview-light']],[choose,['mark'],['reset']]];
  for (const end of ['invalidate','dispose','complete']) for (const path of paths) {
    const s = setup(), first = s.snapshot();
    for (const op of path.slice(0,-1)) assert.ok(s.act(...op));
    const seen: unknown[] = [], nested: boolean[] = [];
    s.subscribe(() => {
      nested.push(s.act(s.snapshot().review ? 'edit' : 'mark'));
      if (end === 'dispose') s.release();
      else if (end === 'invalidate') s.owner.invalidate();
      else s.owner.act('complete',s.owner.snapshot());
    });
    s.subscribe(() => seen.push(s.snapshot()));
    assert.ok(s.act(...path[path.length-1]));
    assert.deepEqual(seen,[first]);
    assert.equal(seen[0],s.snapshot());
    assert.ok(nested.length && nested.every(value => !value));
    assert.equal(s.act(...choose),false);
    let lateCalls = 0;
    s.subscribe(() => lateCalls++);
    s.release();
    s.release();
    assert.equal(lateCalls,0);
    assert.equal(seen.length,1);
  }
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
  s.act('go','preview-light');
  s.act('go','preview-solar');
  assert.deepEqual(events, ['first','last','first','last','new']);
});

test('binding evaluation cannot reenter or outlive synchronous invalidation', () => {
  const s = setup();
  let nested = true, count = 0;
  s.subscribe(() => count++);
  assert.equal(s.apply(s.snapshot(), s.owner.snapshot(), () => {
    nested = s.act('go','preview-solar');
    s.owner.invalidate();
    return true;
  }, 'go','preview-light'), false);
  assert.equal(nested, false);
  assert.equal(count, 0);
});
