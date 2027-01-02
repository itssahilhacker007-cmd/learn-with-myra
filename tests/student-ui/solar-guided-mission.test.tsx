import React from 'react';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { missionHandlers } from '../../src/student/missions/MissionShell';
import { SolarSystemBuilder, solarPresentation } from '../../src/student/missions/solar/SolarSystemBuilder';
import { createSolarMission, planets, positions, type Language } from '../../src/student/missions/solar/solarState';
import { choices, copy, headings, material, type GuidanceId } from '../../src/student/missions/solar/solarGuidanceContent';
import { createSolarGuidance } from '../../src/student/missions/solar/solarGuidanceState';
import { guidanceHandler, SolarGuidancePanel } from '../../src/student/missions/solar/SolarGuidancePanel';
import { SolarGuidedMission } from '../../src/student/missions/solar/SolarGuidedMission';

// Exercise real delegates using the wrapper's props and simulated committed refs.
function host(lang: Language = 'en', supplied: readonly GuidanceId[] = choices, eligible = true) {
  const mission = createSolarMission(eligible);
  const { owner } = mission;
  const guidance = createSolarGuidance(mission, supplied);
  let exits = 0;
  const props = { guidance, lang, onExit: () => { exits++; } };
  const [panel, builder] = SolarGuidedMission(props).props.children;
  assert.equal(panel.type, SolarGuidancePanel);
  assert.equal(builder.type, SolarSystemBuilder);
  assert.equal(builder.props.mission, mission);
  assert.equal(panel.props.guidance.mission, mission);
  const render = () => renderToStaticMarkup(<SolarGuidedMission {...props}/>);
  function shell() {
    const presentation = solarPresentation(builder.props, mission.snapshot());
    const committed = { current: presentation };
    return { ...missionHandlers(presentation, owner.snapshot(), committed), committed };
  }
  function controls() {
    const binding: React.ComponentProps<typeof SolarGuidancePanel> = panel.props;
    const committed: { current: typeof binding | null } = { current: binding };
    return { committed, act: guidanceHandler(binding, committed, guidance.snapshot(), owner.snapshot()) };
  }
  const show = (id: GuidanceId) => controls().act({ kind: 'show', id });
  return { guidance, mission, owner, render, shell, controls, show, exits: () => exits };
}

for (const lang of ['en', 'mr'] as const) {
  test(lang + ' introduction, deliberate entry and supplied bilingual items', () => {
    const h = host(lang);
    const ready = h.render();
    assert.equal(h.owner.snapshot().phase, 'ready');
    for (const item of [headings.introduction, material.introduction, headings.objective, material.objective])
      assert.ok(ready.includes(item[lang]));
    assert.match(ready, lang === 'en' ? /Solar System Builder.*not to scale/ : /सूर्यमाला तयार करा.*प्रमाणानुसार नाहीत/);
    assert.equal(ready.match(lang === 'en' ? />Start</g : />सुरू करा</g)?.length, 1);
    assert.ok(!ready.includes(copy.show[lang]));
    h.shell().perform('enter');
    const arrangement = h.mission.snapshot();
    const view = h.owner.snapshot();
    assert.equal(view.phase, 'active');
    assert.ok(h.render().includes(copy.show[lang]));
    for (const id of choices) {
      assert.ok(h.show(id));
      const html = h.render();
      assert.ok(html.includes(material[id][lang]));
      assert.ok(!html.includes(material[id][lang === 'en' ? 'mr' : 'en']));
      assert.ok(html.includes(headings[id][lang]));
      for (const label of [copy.previous, copy.next, copy.close]) assert.ok(html.includes(label[lang]));
      assert.match(html, /<button type="button" aria-pressed="true"/);
      assert.match(html, /role="status" aria-atomic="true"><aside><h3>/);
      assert.doesNotMatch(html, /<textarea|type="text"|<form|submit|score|mastery|correct|<script|https?:|style=/i);
      assert.equal(h.mission.snapshot(), arrangement);
      assert.equal(h.owner.snapshot(), view);
    }
    assert.ok(h.controls().act({ kind: 'close' }));
    assert.ok(!h.render().includes(material.reflection[lang]));
    h.shell().perform('complete');
    assert.equal(h.owner.snapshot(), view);
  });
}

test('only supplied items appear and previous/next controls respect their boundaries', () => {
  const h = host('en', ['guidance', 'reflection']);
  h.shell().perform('enter');
  assert.equal(h.show('alternative'), false);
  h.show('guidance');
  assert.match(h.render(), /disabled="">Previous guidance<.*<button type="button">Next guidance</);
  assert.doesNotMatch(h.render(), /Alternative explanation|Exploratory question/);
  h.show('reflection');
  assert.match(h.render(), /disabled="">Next guidance</);
  const empty = host('en', []);
  empty.shell().perform('enter');
  assert.doesNotMatch(empty.render(), /Show guidance|Reflection/);
});

test('captured guidance operations lose authority on draft change, pause, unmount and replacement', () => {
  const h = host(), next = host();
  h.shell().perform('enter');
  next.shell().perform('enter');
  const stale = h.controls();
  h.show('question');
  assert.equal(stale.act({ kind: 'close' }), false);
  const active = h.controls();
  h.shell().perform('pause');
  assert.doesNotMatch(h.render(), /Show guidance|Exploratory question|<svg/);
  h.shell().perform('resume');
  assert.ok(!h.render().includes(material.question.en));
  assert.equal(active.act({ kind: 'show', id: 'example' }), false);
  const old = h.controls();
  old.committed.current = next.controls().committed.current;
  assert.equal(old.act({ kind: 'show', id: 'reflection' }), false);
  old.committed.current = null;
  assert.equal(old.act({ kind: 'show', id: 'example' }), false);
  assert.equal(h.guidance.snapshot().selected, null);
  assert.equal(next.guidance.snapshot().selected, null);
  h.owner.invalidate();
  assert.doesNotMatch(h.render(), /Show guidance|<svg/);
  assert.doesNotMatch(host('en', choices, false).render(), /Introduction|Show guidance|>Start</);
});

test('reflection preserves exact arrangement, history and live Finish review requirement', () => {
  const h = host();
  h.shell().perform('enter');
  const { mission, owner } = h;
  function change(action: Parameters<typeof mission.apply>[0]) {
    assert.ok(mission.apply(action, mission.snapshot(), owner.snapshot(), h.shell().isCurrent));
  }
  for (const value of positions) {
    change({ kind: 'planet', value: planets[value - 1] });
    change({ kind: 'position', value });
    change({ kind: 'place' });
  }
  change({ kind: 'review' });
  const reviewed = mission.snapshot();
  const old = h.shell();
  h.show('reflection');
  assert.equal(mission.snapshot(), reviewed);
  assert.equal(owner.snapshot().phase, 'active');
  change({ kind: 'edit' });
  old.perform('complete');
  assert.equal(owner.snapshot().phase, 'active');
  change({ kind: 'undo' });
  assert.equal(mission.snapshot().slots[7], null);
  change({ kind: 'planet', value: planets[7] });
  change({ kind: 'position', value: 8 });
  change({ kind: 'place' });
  change({ kind: 'review' });
  old.perform('complete');
  assert.equal(owner.snapshot().phase, 'active');
  h.shell().perform('complete');
  assert.equal(owner.snapshot().phase, 'completed');
  assert.doesNotMatch(h.render(), /Show guidance|Reflection|<svg/);
});

test('Exit releases guidance and preserves callback suppression on replacement during disposal', () => {
  for (const replace of [false, true]) {
    const h = host();
    h.shell().perform('enter');
    h.show('example');
    const shell = h.shell();
    if (replace) h.owner.subscribe(() => { shell.committed.current = host().shell().committed.current; });
    shell.exit();
    shell.exit();
    assert.equal(h.exits(), replace ? 0 : 1);
    assert.equal(h.owner.snapshot().phase, 'disposed');
    assert.equal(h.guidance.available(), false);
    assert.doesNotMatch(h.render(), /Show guidance|Example|<svg/);
  }
});
