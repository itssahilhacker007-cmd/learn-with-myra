import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayControls } from '../../src/student/classroom/presentation/ClassroomPresentation';
import { sampleLesson } from '../../src/student/classroom/presentation/presentationContent';

type Binding = Parameters<typeof displayControls>[0];
type Action = Parameters<ReturnType<typeof displayControls>>;
const original: Binding = Object.freeze({lesson:sampleLesson,condition:'ready',lang:'en',panel:'explanation'});

// Exercise the production callbacks across simulated commits.
function host() {
  let changes = 0;
  let pending: Binding = original;
  const ref: {current: Binding | null} = {current:null};
  function commit(binding: Binding = pending) {
    ref.current = binding;
    return displayControls(binding,ref,next => {
      changes++;
      pending = {...binding,...next};
    });
  }
  return {commit,ref,read:() => pending,changes:() => changes};
}

test('deliberate panel and language changes preserve the supplied lesson and current choice', () => {
  const h = host();
  const first = h.commit();
  assert.equal(first('view','explanation'),false);
  assert.ok(first('view','example'));
  assert.equal(first('view','question'),false);
  assert.ok(h.commit()('language','mr'));
  assert.equal(h.read().lesson,sampleLesson);
  assert.equal(h.read().panel,'example');
  assert.ok(h.commit()('view','alternative'));
  assert.ok(h.commit()('view','question'));
  assert.ok(h.commit()('language','en'));
  assert.equal(h.read().panel,'question');
  assert.ok(h.commit()('view','explanation'));
  h.commit();
  assert.deepEqual(h.read(),original);
  assert.equal(first('language','mr'),false);
  assert.equal(h.changes(),6);
});

test('commands, unsupported panels, missing translations and invalid arguments never publish', () => {
  const h = host();
  const act = h.commit({...original,lesson:{...sampleLesson,example:undefined}});
  for (const args of [[],['view','example'],['view','constructor'],['view',['alternative']],
    ['view','hint'],['view','question',1],['back'],['back',true],['language','mixed'],['language','en'],
    ['send'],['continue'],['retry'],['submit'],['answer'],['grade'],['play'],['clarify'],['start']]) {
    assert.equal(act(...args as Action),false);
  }
  assert.equal(h.changes(),0);
});

test('non-ready conditions reject material actions while retaining display language access', () => {
  for (const condition of ['loading','temporary','recoverable','terminal','clarification','empty','initial'] as const) {
    const h = host(), act = h.commit({...original,condition});
    assert.equal(act('view','question'),false);
    assert.equal(act('view','example'),false);
    assert.ok(act('language','mr'));
    assert.equal(h.read().condition,condition);
    assert.equal(h.changes(),1);
  }
});

test('replacement and unmount revoke stale navigation and presentation callbacks', () => {
  const h = host();
  let returns = 0;
  const binding = {...original,back:() => { returns++; }};
  const old = h.commit(binding);
  const fresh = h.commit({...binding,lesson:{...sampleLesson}});
  assert.equal(old('back'),false);
  assert.equal(old('view','alternative'),false);
  assert.equal(old('language','mr'),false);
  assert.equal(returns,0);
  assert.ok(fresh('back'));
  h.ref.current = null;
  assert.equal(fresh('back'),false);
  assert.equal(fresh('language','mr'),false);
  assert.equal(returns,1);
  assert.equal(h.changes(),0);
});

test('two display bindings sharing the same immutable lesson remain independent', () => {
  const a = host(), b = host();
  const left = a.commit(), right = b.commit();
  assert.ok(left('view','alternative'));
  assert.ok(right('language','mr'));
  assert.equal(a.read().lang,'en');
  assert.equal(b.read().panel,'explanation');
  assert.equal(a.read().lesson,b.read().lesson);
});
