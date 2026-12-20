import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MissionShell } from '../../src/student/missions/MissionShell';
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
