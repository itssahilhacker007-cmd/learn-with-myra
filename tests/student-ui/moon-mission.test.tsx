import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missionHandlers } from '../../src/student/missions/MissionShell';
import { MoonMission, moonControls, moonPresentation } from '../../src/student/missions/moon/MoonMission';
import { createMoonMission } from '../../src/student/missions/moon/moonState';
import { guidance, labels, prompts, reading, type Language } from '../../src/student/missions/moon/moonContent';
import { moonGeometry } from '../../src/student/missions/moon/moonGeometry';

// Exercise production callbacks with a simulated commit boundary, without mounting.
function host(lang: Language = 'en') {
  const session = createMoonMission(true);
  let exits = 0;
  const props = { session, lang, onExit: () => { exits++; } };
  const element = <MoonMission {...props}/>;
  function bind() {
    const shell = moonPresentation(props);
    const committed: { current: typeof shell | null } = { current: shell };
    const handlers = missionHandlers(shell, session.owner.snapshot(), committed);
    return { ...handlers, committed, act: moonControls(session, handlers.isCurrent, session.snapshot()) };
  }
  return { session, element, bind, render: () => renderToStaticMarkup(element), exits: () => exits };
}

const reflectedLight = {
  en: /We see the Moon because sunlight reflects off its surface and reaches our eyes/,
  mr: /सूर्याचा प्रकाश चंद्राच्या पृष्ठभागावरून परावर्तित होऊन आपल्या डोळ्यांपर्यंत पोहोचतो[.।]? त्यामुळे आपल्याला चंद्र दिसतो/,
};

for (const lang of ['en', 'mr'] as const) {
  test(lang + ' deliberate entry, semantic controls, optional reflection and neutral Finish', () => {
    const h = host(lang);
    const ready = h.render();
    assert.ok(ready.includes('lang="' + lang + '"'));
    assert.ok(ready.includes(lang === 'en' ? '>Start<' : '>सुरू करा<'));
    for (const pair of [labels.title, labels.intro, labels.goal, labels.model]) assert.ok(ready.includes(pair[lang]));
    assert.doesNotMatch(ready, /<svg|<fieldset/);
    h.bind().perform('enter');
    const view = h.session.owner.snapshot();
    const active = h.render();
    // Check ordinary caption text before opening any optional prompt.
    const captions = Array.from(active.matchAll(/<figcaption>([\s\S]*?)<\/figcaption>/g), m => m[1]);
    const paragraphs = captions.flatMap(caption =>
      Array.from(caption.matchAll(/<p>([^<]+)<\/p>/g), m => m[1])).join(' ');
    assert.match(paragraphs, reflectedLight[lang]);
    assert.doesNotMatch(active, reflectedLight[lang === 'en' ? 'mr' : 'en']);
    assert.match(captions.join(' '), lang === 'en' ? /About half of the Moon always gets sunlight/
      : /चंद्राचा सुमारे अर्धा भाग नेहमी सूर्यप्रकाशात असतो/);
    assert.match(paragraphs, lang === 'en' ? /different amounts of the sunlit half as the Moon moves/
      : /चंद्र फिरताना.*कधी कमी तर कधी जास्त भाग दिसतो/);
    assert.match(paragraphs, lang === 'en' ? /shadow does not cause these phases/ : /या कला पृथ्वीच्या सावलीमुळे होत नाहीत/);
    assert.match(active, lang === 'en' ? /not to scale.*angles.*not dates or equal times.*orbit is tilted.*leave out eclipses/
      : /प्रमाणात नाहीत.*कोन दाखवतात.*तारखा किंवा समान कालावधी नाहीत.*कक्षा कललेली.*ग्रहणे दाखवलेली नाहीत/);
    assert.match(active, /<h2 .*<h3>.*<svg .*aria-hidden="true".*<figcaption>.*<fieldset><legend>/);
    assert.match(active, /role="status" aria-atomic="true"/);
    for (const pair of [labels.previous, labels.next, labels.reset, labels.cycle, labels.help, labels.earth,
      labels.moon, labels.sun, labels.rays, labels.view, labels.disk, labels.orbit]) assert.ok(active.includes(pair[lang]));
    for (const key of prompts) {
      assert.ok(!active.includes(guidance[key][lang]));
      assert.ok(h.bind().act(key));
      const html = h.render();
      assert.ok(html.includes(guidance[key][lang]));
      assert.ok(html.includes(labels.close[lang]));
      assert.doesNotMatch(html, /<form|<input|<textarea|<audio|<script|https?:|score|mastery|submit/i);
      assert.equal(h.session.owner.snapshot(), view);
      assert.equal(h.session.snapshot().position, 1);
    }
    h.bind().perform('complete');
    assert.equal(h.session.owner.snapshot().phase, 'completed');
    assert.doesNotMatch(h.render(), /<svg|<fieldset/);
  });

  test(lang + ' coordinated positions, fixed rays and textual equivalents throughout orbit', () => {
    const h = host(lang);
    h.bind().perform('enter');
    for (let n = 1; n <= 8; n++) {
      const html = h.render();
      const { x, y, path } = moonGeometry(n);
      assert.ok(html.includes('translate(' + x + ' ' + y + ')"><circle r="20"'));
      assert.ok(html.includes('M0 -15A15 15 0 0 1 0 15Z'));
      assert.ok(html.includes('M202 0H149m8 -6 -8 6 8 6'));
      assert.equal(html.match(/<use /g)?.length, 5);
      assert.doesNotMatch(html, /rotate|NaN|Infinity/);
      if (path) assert.ok(html.includes('d="' + path + '"'));
      else assert.doesNotMatch(html, /fill="url/);
      for (const value of Object.values(reading(n, lang))) assert.ok(html.includes(value));
      assert.ok(h.bind().act('next'));
    }
    assert.equal(h.session.snapshot().position, 1);
  });
}

test('old controls never revive after a cycle, reset or pause/resume', () => {
  const h = host();
  h.bind().perform('enter');
  const first = h.bind();
  for (let i = 0; i < 8; i++) h.bind().act('next');
  assert.equal(first.act('next'), false);
  const before = h.bind();
  before.act('previous');
  assert.equal(h.session.snapshot().position, 8);
  h.bind().act('reflect');
  h.bind().act('reset');
  assert.equal(before.act('next'), false);
  assert.doesNotMatch(h.render(), /As the Moon moved/);
  const active = h.bind();
  active.perform('pause');
  assert.doesNotMatch(h.render(), /<svg/);
  h.bind().perform('resume');
  assert.equal(active.act('next'), false);
  assert.ok(h.bind().act('next'));
});

test('simultaneous sessions use distinct local SVG and heading identifiers', () => {
  const a = host(), b = host('mr');
  for (const h of [a,b]) {
    h.bind().perform('enter');
    h.bind().act('next');
  }
  const html = renderToStaticMarkup(<>{a.element}{b.element}</>);
  const ids = Array.from(html.matchAll(/ id="([^"]+)"/g), match => match[1]);
  assert.equal(new Set(ids).size, 6);
  for (const id of ids) assert.ok(html.includes('#' + id) || html.includes('aria-labelledby="' + id + '"'));
  a.session.release();
  assert.ok(b.bind().act('next'));
});

test('binding replacement revokes interaction, Exit and Finish even with the same owner', () => {
  const h = host();
  h.bind().perform('enter');
  const old = h.bind();
  old.committed.current = h.bind().committed.current;
  assert.equal(old.act('next'), false);
  old.perform('complete');
  old.exit();
  assert.equal(h.session.owner.snapshot().phase, 'active');
  const current = h.bind();
  current.exit();
  current.exit();
  assert.equal(h.exits(), 1);
  assert.equal(h.session.owner.snapshot().phase, 'disposed');
});

for (const phase of ['loading', 'completing', 'disposed'] as const) {
  test('replacement during ' + phase + ' suppresses obsolete host delegation', () => {
    const h = host(), replacement = host();
    if (phase !== 'loading') h.bind().perform('enter');
    const old = h.bind();
    h.session.owner.subscribe(() => { old.committed.current = replacement.bind().committed.current; });
    if (phase === 'disposed') old.exit();
    else old.perform(phase === 'loading' ? 'enter' : 'complete');
    assert.equal(h.session.owner.snapshot().phase, phase);
    assert.equal(h.exits(), 0);
    assert.equal(replacement.session.owner.snapshot().phase, 'ready');
    assert.equal(old.act('next'), false);
    h.session.release();
  });
}
