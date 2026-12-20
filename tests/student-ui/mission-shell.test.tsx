import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MissionShell, missionHandlers } from '../../src/student/missions/MissionShell';
import type { MissionSnapshot } from '../../src/student/missions/missionState';
import { createMissionOwner, type MissionOwner } from '../../src/student/missions/missionState';

function render(owner: MissionOwner, overrides: Partial<React.ComponentProps<typeof MissionShell>> = {}) {
  const unexpected = () => assert.fail('render must not perform an operation');
  const before = owner.snapshot();
  const html = renderToStaticMarkup(
    <MissionShell owner={owner} title="Sample" description="Explore & revise"
      actions={['enter', 'pause', 'resume', 'complete']} onPending={unexpected} onExit={unexpected}
      guidance="Sample guidance" {...overrides}>
      {() => <button type="button">Select shape</button>}
    </MissionShell>);
  assert.equal(owner.snapshot(), before);
  assert.equal(html.match(/role="status"/g)?.length, 1);
  assert.doesNotMatch(html, /<script|autofocus|type="submit"|score|mastery|unlock|correct|progressRevision|sessionId/i);
  return html;
}

test('unavailable permits exit only, disposal removes every action', () => {
  const owner = createMissionOwner(false);
  const html = render(owner);
  assert.match(html, /Interaction unavailable/);
  assert.match(html, />Exit<\/button>/);
  assert.doesNotMatch(html, />Start<|Select shape|Sample guidance/);
  owner.dispose();
  assert.doesNotMatch(render(owner), /<button|Sample guidance/);
});

test('semantic heading, native controls and explicit entry with supplied permission', () => {
  const owner = createMissionOwner(true);
  const html = render(owner);
  assert.match(html, /aria-labelledby="([^"]+)".*<h2 id="\1"/);
  assert.match(html, /Explore &amp; revise/);
  assert.match(html, /<button type="button">Start<\/button>/);
  assert.doesNotMatch(html, /Select shape|Sample guidance/);
  assert.match(render(owner, { actions: [] }), /disabled="">Start</);
});

test('active content and guidance are absent during loading, pause and completion', () => {
  const owner = createMissionOwner(true);
  owner.act('enter', owner.snapshot());
  assert.match(render(owner), /Loading interaction/);
  assert.doesNotMatch(render(owner), /Select shape|Sample guidance|>Start</);
  owner.act('loaded', owner.snapshot());
  const html = render(owner);
  assert.match(html, /aria-label="Interaction".*Select shape/);
  assert.match(html, /aria-label="Guidance">Sample guidance/);
  assert.match(html, />Pause</);
  assert.equal(html.match(/>Finish interaction</g)?.length, 1);
  const restricted = render(owner, { actions: ['pause'], guidance: null });
  assert.match(restricted, /disabled="">Finish interaction</);
  assert.doesNotMatch(restricted, /<aside/);
  owner.act('pause', owner.snapshot());
  assert.match(render(owner), />Resume</);
  assert.doesNotMatch(render(owner), /Select shape|Sample guidance|>Finish interaction</);
  owner.act('resume', owner.snapshot());
  owner.act('complete', owner.snapshot());
  assert.match(render(owner), /Finishing interaction/);
  assert.doesNotMatch(render(owner), /Select shape|Sample guidance|>Finish interaction</);
  owner.act('completed', owner.snapshot());
  assert.match(render(owner), /You finished this interaction/);
  assert.doesNotMatch(render(owner), /passed|success|>Finish interaction</i);
});

test('access loss hides previously active children and actions', () => {
  const owner = createMissionOwner(true);
  owner.act('enter', owner.snapshot());
  owner.act('loaded', owner.snapshot());
  owner.invalidate();
  assert.doesNotMatch(render(owner), /Select shape|Sample guidance|>Pause<|>Finish interaction</);
});

test('Marathi labels and plain text content are preserved without HTML interpretation', () => {
  const html = render(createMissionOwner(true), { lang: 'mr', title: 'नमुना <script>',
    description: 'आकार निवडा', statusText: { ready: 'तयार' }, labels: { enter: 'सुरू करा', exit: 'बाहेर पडा' } });
  assert.match(html, /lang="mr".*नमुना &lt;script&gt;.*आकार निवडा.*तयार.*सुरू करा.*बाहेर पडा/);
});

// Simulate the committed ref only. Dispatch through the shell's production handlers.
function binding() {
  const owner = createMissionOwner(true);
  const exits: MissionSnapshot[] = [];
  const pending: MissionSnapshot[] = [];
  const props: React.ComponentProps<typeof MissionShell> = {
    owner, title: 'Sample', description: 'Explore', children: () => null,
    actions: ['enter', 'complete', 'pause', 'resume'],
    onExit: () => exits.push(owner.snapshot()), onPending: view => pending.push(view),
  };
  const committed: { current: typeof props | null } = { current: props };
  const handlers = () => missionHandlers(props, owner.snapshot(), committed);
  return { props, owner, exits, pending, committed, handlers };
}

test('completion guard is synchronous, optional and cannot supersede shell authority', () => {
  for (const mode of ['allow', 'deny', 'replace', 'pause', 'revoke', 'stale binding', 'stale view', 'disabled']) {
    const { owner, props, pending, committed, handlers } = binding();
    let calls = 0;
    props.canComplete = () => {
      calls++;
      if (mode === 'replace') committed.current = binding().props;
      if (mode === 'pause') owner.act('pause', owner.snapshot());
      if (mode === 'revoke') props.actions = ['pause'];
      return mode !== 'deny';
    };
    handlers().perform('enter');
    assert.ok(owner.act('loaded', pending[0]));
    const captured = handlers();
    if (mode === 'stale binding') committed.current = null;
    if (mode === 'stale view') owner.act('pause', owner.snapshot());
    if (mode === 'disabled') props.actions = ['pause'];
    captured.perform('complete');
    assert.equal(calls, ['stale binding', 'stale view', 'disabled'].includes(mode) ? 0 : 1, mode);
    assert.equal(owner.snapshot().phase, mode === 'allow' ? 'completing'
      : mode === 'pause' || mode === 'stale view' ? 'paused' : 'active', mode);
    assert.equal(pending.length, mode === 'allow' ? 2 : 1, mode);
  }
});

for (const change of ['unmount', 'replacement', 'same-owner rebind'] as const) {
  test('MR-F01 suppresses obsolete Exit on synchronous ' + change, () => {
    const origin = binding();
    const next = binding();
    const before = next.owner.snapshot();
    origin.owner.subscribe(() => {
      origin.committed.current = change === 'unmount' ? null : change === 'replacement'
        ? next.props : { ...origin.props, onExit: next.props.onExit };
    });
    origin.handlers().exit();
    assert.equal(origin.owner.snapshot().phase, 'disposed');
    assert.deepEqual(origin.exits, []);
    assert.deepEqual(next.exits, []);
    assert.equal(next.owner.snapshot(), before);
  });
}

test('Exit delegates once after disposal and rejects repeated or terminal handlers', () => {
  const { owner, handlers, exits } = binding();
  const { exit } = handlers();
  const before = owner.snapshot();
  owner.subscribe(exit);
  exit();
  assert.notEqual(owner.snapshot(), before);
  assert.equal(owner.snapshot().phase, 'disposed');
  exit();
  handlers().exit();
  assert.equal(exits.length, 1);
  assert.equal(exits[0], owner.snapshot());
});

test('previous handlers cannot act after replacement, disposal or revocation', () => {
  for (const change of ['replacement', 'disposal', 'revocation']) {
    const { owner, handlers, committed, exits, pending } = binding();
    const previous = handlers();
    if (change === 'replacement') committed.current = binding().props;
    else if (change === 'disposal') owner.dispose();
    else owner.invalidate();
    const before = owner.snapshot();
    previous.perform('enter');
    previous.exit();
    assert.equal(owner.snapshot(), before);
    assert.deepEqual(exits, []);
    assert.deepEqual(pending, []);
  }
});

test('only accepted entry and completion delegate the exact pending tokens', () => {
  const { owner, handlers, pending } = binding();
  handlers().perform('complete');
  assert.equal(pending.length, 0);
  handlers().perform('enter');
  assert.equal(pending[0], owner.snapshot());
  assert.equal(pending[0].phase, 'loading');
  assert.ok(owner.act('loaded', pending[0]));
  handlers().perform('pause');
  assert.equal(owner.snapshot().phase, 'paused');
  handlers().perform('resume');
  assert.equal(owner.snapshot().phase, 'active');
  assert.equal(pending.length, 1);
  handlers().perform('complete');
  assert.equal(pending.length, 2);
  assert.equal(pending[1], owner.snapshot());
  assert.equal(pending[1].phase, 'completing');
});

test('pending delegation requires both live operation and committed binding', () => {
  for (const action of ['enter', 'complete'] as const) {
    for (const change of ['replacement', 'invalidation', 'disposal']) {
      const { owner, committed, handlers, pending } = binding();
      if (action === 'complete') {
        owner.act('enter', owner.snapshot());
        owner.act('loaded', owner.snapshot());
      }
      const next = binding();
      owner.subscribe(() => {
        if (change === 'replacement') committed.current = next.props;
        else if (change === 'invalidation') owner.invalidate();
        else owner.dispose();
      });
      handlers().perform(action);
      assert.equal(owner.snapshot().phase, change === 'replacement'
        ? (action === 'enter' ? 'loading' : 'completing')
        : change === 'invalidation' ? 'unavailable' : 'disposed');
      assert.deepEqual(pending, []);
      assert.deepEqual(next.pending, []);
    }
  }
});
