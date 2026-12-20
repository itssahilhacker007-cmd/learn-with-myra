import React from 'react';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { missionHandlers } from '../../src/student/missions/MissionShell';
import { SolarSystemBuilder, solarPresentation } from '../../src/student/missions/solar/SolarSystemBuilder';
import { createSolarMission, planets, positions, type Language, type SolarMission } from '../../src/student/missions/solar/solarState';
import { PlanetControls } from '../../src/student/missions/solar/PlanetControls';

function props(mission: SolarMission, lang: Language = 'en') {
  return { mission, lang, onExit: () => assert.fail('unexpected Exit') };
}
function render(mission: SolarMission, lang: Language = 'en') {
  const html = renderToStaticMarkup(<SolarSystemBuilder {...props(mission, lang)}/>);
  assert.match(html, /class="mission-shell"/);
  assert.doesNotMatch(html, /<script|foreignObject|https?:|style=|<canvas|mastery|correct|score|grade|badge|submit|activityId|sessionId/i);
  return html;
}
// Exercise the production shell and child callbacks with a simulated committed binding.
function bind(mission: SolarMission) {
  const shell = solarPresentation(props(mission), mission.snapshot());
  const committed = { current: shell };
  const handlers = missionHandlers(shell, mission.owner.snapshot(), committed);
  function controls() {
    const layout = shell.children(handlers.isCurrent) as React.ReactElement<{ children: React.ReactNode }>;
    const column = React.Children.toArray(layout.props.children)[1] as React.ReactElement<{ children: React.ReactElement<React.ComponentProps<typeof PlanetControls>> }>;
    assert.equal(column.props.children.type, PlanetControls);
    return column.props.children.props.act;
  }
  return { ...handlers, controls, committed };
}
function start() {
  const mission = createSolarMission(true);
  bind(mission).perform('enter');
  assert.equal(mission.owner.snapshot().phase, 'active');
  return mission;
}
function choose(mission: SolarMission, planet: typeof planets[number], position: typeof positions[number]) {
  bind(mission).controls()({ kind: 'planet', value: planet });
  bind(mission).controls()({ kind: 'position', value: position });
}
function checkViews(mission: SolarMission) {
  const html = render(mission);
  const list = html.match(/<ol>(.*?)<\/ol>/)![1];
  assert.equal(list.match(/<li>/g)?.length, 8);
  mission.snapshot().slots.forEach((planet, i) => {
    const label = (i + 1) + ' · ' + (planet ?? 'Empty');
    assert.ok(html.includes('<title>' + label + '</title>'));
    assert.ok(list.includes('aria-label="' + label + '"'));
  });
  return html;
}

test('shell requires deliberate entry and keeps the scene out of unavailable and ready states', () => {
  const mission = createSolarMission(true);
  assert.doesNotMatch(render(createSolarMission(false)), />Start<|<svg/);
  assert.match(render(mission), />Start</);
  assert.doesNotMatch(render(mission), /<svg/);
  assert.equal(mission.owner.snapshot().phase, 'ready');
  const html = render(start());
  assert.match(html, /This model is not to scale/);
  assert.match(html, /<svg role="img" width="100%" viewBox=.*<desc .*<\/desc>/);
  assert.match(html, />Sun<\/text>/);
  assert.equal(html.match(/type="radio"/g)?.length, 16);
  assert.match(html, /Select a planet.*Select a position/);
  assert.match(html, /No planet selected/);
  for (const action of ['Place planet', 'Remove planet', 'Undo', 'Reset', 'Review arrangement', 'Finish interaction'])
    assert.ok(html.includes('disabled="">' + action + '</button>'));
});

test('one draft drives controls, SVG and ordered list through move, remove, undo and reset', () => {
  const mission = start();
  choose(mission, 'Mars', 2);
  assert.match(render(mission), /<button type="button">Place planet</);
  bind(mission).controls()({ kind: 'place' });
  const html = checkViews(mission);
  assert.match(html, /<button type="button">Undo<.*<button type="button">Reset</);
  choose(mission, 'Jupiter', 2);
  const occupied = checkViews(mission);
  assert.match(occupied, /Position occupied/);
  assert.match(occupied, /disabled="">Place planet</);
  choose(mission, 'Mars', 4);
  assert.match(render(mission), /<button type="button">Remove planet</);
  for (const kind of ['place', 'remove', 'undo', 'reset'] as const) {
    bind(mission).controls()({ kind });
    checkViews(mission);
  }
});

test('review and explicit shell Finish are required, editing revokes completion', () => {
  const mission = start();
  const finish = () => bind(mission).perform('complete');
  finish();
  assert.equal(mission.owner.snapshot().phase, 'active');
  positions.forEach(id => {
    choose(mission, planets[(id + 2) % 8], id);
    bind(mission).controls()({ kind: 'place' });
  });
  assert.match(checkViews(mission), /All positions filled.*disabled="">Finish interaction</);
  finish();
  assert.equal(mission.owner.snapshot().phase, 'active');
  bind(mission).controls()({ kind: 'review' });
  assert.match(render(mission), /Edit arrangement.*<button type="button">Finish interaction</);
  bind(mission).controls()({ kind: 'edit' });
  finish();
  assert.equal(mission.owner.snapshot().phase, 'active');
  bind(mission).controls()({ kind: 'review' });
  finish();
  assert.equal(mission.owner.snapshot().phase, 'completed');
  assert.match(render(mission), /You finished this interaction/);
  assert.doesNotMatch(render(mission), /<svg|type="radio"/);
});

test('pause hides both views, resume restores them, stale or replaced controls cannot edit', () => {
  const mission = start();
  choose(mission, 'Earth', 5);
  bind(mission).controls()({ kind: 'place' });
  const old = bind(mission);
  const previous = old.controls();
  const before = mission.snapshot();
  old.perform('pause');
  assert.doesNotMatch(render(mission), /<svg|<ol>|type="radio"/);
  bind(mission).perform('resume');
  previous({ kind: 'reset' });
  assert.equal(mission.snapshot(), before);
  checkViews(mission);
  const current = bind(mission);
  const reset = current.controls();
  const next = start();
  const untouched = next.snapshot();
  current.committed.current = bind(next).committed.current;
  reset({ kind: 'reset' });
  assert.equal(mission.snapshot(), before);
  assert.equal(next.snapshot(), untouched);
  mission.owner.invalidate();
  assert.doesNotMatch(render(mission), /<svg|<ol>|type="radio"/);
  next.owner.dispose();
  assert.doesNotMatch(render(next), /<svg|<ol>|type="radio"/);
});

test('Marathi interface includes the schematic disclaimer, native actions and local names', () => {
  const mission = start();
  const html = render(mission, 'mr');
  for (const label of ['lang="mr"', 'प्रमाणानुसार नाहीत', 'सूर्य', 'ग्रह निवडा', 'स्थान निवडा', 'ग्रह ठेवा', 'ग्रह काढा',
    'मागील कृती रद्द करा', 'मांडणी साफ करा', 'मांडणी पाहा', 'ग्रह निवडलेला नाही', 'कृती पूर्ण करा']) assert.ok(html.includes(label));
  choose(mission, 'Mercury', 6);
  bind(mission).controls()({ kind: 'place' });
  choose(mission, 'Earth', 6);
  assert.match(render(mission, 'mr'), /6 · बुध.*या ठिकाणी आधीच ग्रह आहे/);
});
