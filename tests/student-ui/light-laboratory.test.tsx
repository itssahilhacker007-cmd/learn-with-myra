import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missionHandlers } from '../../src/student/missions/MissionShell';
import { LightLaboratory, lightControls, lightPresentation } from '../../src/student/missions/light/LightLaboratory';
import { createLightLaboratory } from '../../src/student/missions/light/lightState';
import { guidance, labels, observation, prompts, type Language } from '../../src/student/missions/light/lightContent';
import { projection } from '../../src/student/missions/light/lightGeometry';

// Use production handlers with a controlled committed ref. No mounted events or effects.
function host(lang: Language = 'en', eligible = true) {
  const lab = createLightLaboratory(eligible);
  let exits = 0;
  const props = { lab, lang, onExit: () => { exits++; } };
  const element = <LightLaboratory {...props}/>;
  function bind() {
    const shell = lightPresentation(props);
    const committed: { current: typeof shell | null } = { current: shell };
    const handlers = missionHandlers(shell, lab.owner.snapshot(), committed);
    return { ...handlers, committed, act: lightControls(lab, handlers.isCurrent, lab.snapshot()) };
  }
  const render = () => {
    const html = renderToStaticMarkup(element);
    assert.doesNotMatch(html, /<script|<form|<audio|<textarea|<input|foreignObject|https?:|style=|score|grade|mastery|correct|sessionId|submit/i);
    return html;
  };
  return { lab, element, bind, render, exits: () => exits };
}

for (const lang of ['en', 'mr'] as const) {
  test(lang + ' deliberate entry, accessible experiment, optional guidance and neutral Finish', () => {
    const h = host(lang);
    const ready = h.render();
    assert.ok(ready.includes('lang="' + lang + '"'));
    for (const item of [labels.title, labels.intro, labels.goal, labels.model]) assert.ok(ready.includes(item[lang]));
    assert.doesNotMatch(ready, /<svg|<fieldset/);
    assert.equal(h.lab.owner.snapshot().phase, 'ready');
    h.bind().perform('enter');
    const view = h.lab.owner.snapshot();
    assert.equal(view.phase, 'active');
    const html = h.render();
    assert.match(html, /<h2 .*<svg .*aria-hidden="true".*<figcaption>.*<fieldset><legend>.*<h3>/);
    assert.match(html, /role="status" aria-atomic="true"/);
    for (const item of [labels.left, labels.right, labels.reset, labels.light, labels.object, labels.shadow,
      labels.screen, labels.diagram, labels.help]) assert.ok(html.includes(item[lang]));
    assert.ok(html.includes(observation(4, lang)));
    assert.ok(html.includes('disabled="">' + labels.reset[lang]));
    for (const prompt of prompts) {
      assert.ok(!html.includes(guidance[prompt][lang]));
      assert.ok(h.bind().act(prompt));
      const shown = h.render();
      assert.ok(shown.includes(guidance[prompt][lang]));
      assert.ok(!shown.includes(guidance[prompt][lang === 'mr' ? 'en' : 'mr']));
      assert.ok(shown.includes(labels.close[lang]));
      assert.equal(h.lab.snapshot().position, 4);
      assert.equal(h.lab.owner.snapshot(), view);
    }
    assert.ok(h.bind().act('close'));
    h.bind().perform('complete');
    assert.equal(h.lab.owner.snapshot().phase, 'completed');
    assert.match(h.render(), lang === 'en' ? /You finished this interaction/ : /तुम्ही हा प्रयोग पूर्ण केला/);
    assert.doesNotMatch(h.render(), /<svg|<fieldset/);
  });
}

test('every rendered position matches both rays, the striped shadow and the observation', () => {
  const h = host();
  h.bind().perform('enter');
  for (let i = 0; i < 3; i++) h.bind().act('left');
  for (let step = 1; step <= 7; step++) {
    const html = h.render();
    const g = projection(step);
    for (const y of [g.shadowTop, g.shadowBottom]) assert.ok(html.includes('x1="42" y1="110" x2="342" y2="' + y + '"'));
    assert.ok(html.includes(`x="342" y="${g.shadowTop}" width="24" height="${g.shadowHeight}"`));
    assert.ok(html.includes(`x1="${g.objectX}" x2="${g.objectX}" y1="95" y2="125"`));
    assert.ok(html.includes(`Position ${step} of 7. The shadow on the screen is about ${Number((300 / (g.objectX - 42)).toFixed(2))} times`));
    assert.equal(html.includes('disabled=""><span aria-hidden="true">←'), step === 1);
    assert.equal(html.includes('disabled="">Move toward the screen'), step === 7);
    assert.equal(h.bind().act('right'), step < 7);
  }
  h.bind().act('guide');
  h.bind().act('reset');
  assert.deepEqual(h.lab.snapshot(), { position: 4, prompt: null });
  assert.ok(h.render().includes(observation(4, 'en')));
});

test('pause, resume, stale drafts, replacement and simulated unmount reject old callbacks', () => {
  const h = host(), next = host();
  h.bind().perform('enter');
  next.bind().perform('enter');
  const old = h.bind();
  old.act('left');
  assert.equal(old.act('right'), false);
  h.bind().act('example');
  h.bind().perform('pause');
  assert.doesNotMatch(h.render(), /<svg|Compare the shadow/);
  h.bind().perform('resume');
  const current = h.bind();
  current.perform('pause');
  h.bind().perform('resume');
  assert.equal(current.act('right'), false);
  const stale = h.bind();
  stale.committed.current = next.bind().committed.current;
  assert.equal(stale.act('reset'), false);
  stale.committed.current = null;
  assert.equal(stale.act('right'), false);
  assert.deepEqual(h.lab.snapshot(), { position: 3, prompt: null });
  assert.equal(next.lab.snapshot().position, 4);
  h.lab.owner.invalidate();
  assert.doesNotMatch(h.render(), /<svg|<fieldset/);
  assert.doesNotMatch(host('en', false).render(), />Start<|<svg/);
});

test('pending and Exit delegation honor synchronous replacement', () => {
  for (const replacement of [true, false]) {
    const h = host();
    const shell = h.bind();
    if (replacement) h.lab.owner.subscribe(() => { shell.committed.current = null; });
    shell.perform('enter');
    assert.equal(h.lab.owner.snapshot().phase, replacement ? 'loading' : 'active');
    const exit = h.bind();
    if (replacement) h.lab.owner.subscribe(() => { exit.committed.current = null; });
    exit.exit();
    exit.exit();
    assert.equal(h.lab.owner.snapshot().phase, 'disposed');
    assert.equal(h.exits(), replacement ? 0 : 1);
  }
});

test('two labs render distinct SVG references and maintain independent state', () => {
  const a = host(), b = host('mr');
  a.bind().perform('enter');
  b.bind().perform('enter');
  a.bind().act('right');
  assert.equal(b.lab.snapshot().position, 4);
  const html = renderToStaticMarkup(<>{a.element}{b.element}</>);
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(match => match[1]);
  assert.equal(ids.length, 6);
  assert.equal(new Set(ids).size, ids.length);
  for (const match of html.matchAll(/url\(#([^)]+)\)/g)) assert.ok(ids.includes(match[1]));
});
