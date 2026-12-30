import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missionHandlers } from '../../src/student/missions/MissionShell';
import { PlanetExploration, planetControls, planetPresentation } from '../../src/student/missions/planets/PlanetExploration';
import { createPlanetExploration } from '../../src/student/missions/planets/planetState';
import { guidance, labels, prompts } from '../../src/student/missions/planets/planetContent';

import { removalHandler } from '../../src/student/missions/planets/PlanetComparison';
import { planets, types, type Language } from '../../src/student/missions/planets/planetInventory';

// Exercise production callbacks with a simulated commit boundary, without mounting.
function host(lang: Language = 'en') {
  const session = createPlanetExploration(true);
  let exits = 0;
  const props = { session, lang, onExit: () => { exits++; } };
  const element = <PlanetExploration {...props}/>;
  function bind() {
    const shell = planetPresentation(props);
    const committed: { current: typeof shell | null } = { current: shell };
    const handlers = missionHandlers(shell, session.owner.snapshot(), committed);
    return { ...handlers, committed, act: planetControls(session, handlers.isCurrent, session.snapshot()) };
  }
  return { props, session, element, bind, render: () => renderToStaticMarkup(element), exits: () => exits };
}

const comparison = (html: string) => html.match(/<section class="planet-comparison">([\s\S]*?)<\/section>/)![1];
const bodies = (svg: string) => Array.from(svg.matchAll(/<circle data-planet-body="([^"]+)" r="([^"]+)"/g),
  m => ({ id: m[1], diameter: 2 * Number(m[2]) }));

for (const lang of ['en','mr'] as const) {
  const english = lang === 'en';
  test(lang + ' entry, distance order, motion, light and size limitations', () => {
    const h = host(lang);
    const ready = h.render();
    assert.ok(ready.includes('lang="' + lang + '"'));
    assert.match(ready, english ? />Start</ : />सुरू करा</);
    assert.match(ready, english ? /enlarged.*do not show relative sizes or real distances.*approximate diameter ratios/
      : /चित्रे मोठी.*आकार आणि अंतरे खऱ्या प्रमाणात नाहीत.*व्यासांचे अंदाजे गुणोत्तर/);
    assert.doesNotMatch(ready, /<svg/);
    h.bind().perform('enter');
    const html = h.render();
    assert.match(html, english ? /Average distance from the Sun · nearest first/ : /सूर्यापासूनचे सरासरी अंतर/);
    assert.match(html, english ? /Rotation means spinning around an axis.*Revolution means travelling around another body.*Planets travel around the Sun.*directions can differ.*different times.*complete an orbit/
      : /परिवलन.*अक्षाभोवती फिरणे.*परिभ्रमण.*दुसऱ्या खगोलीय वस्तूभोवती.*ग्रह सूर्याभोवती.*दिशा वेगळी.*वेगवेगळा वेळ/);
    assert.match(html, english ? /Stars make their own visible light.*mainly because they reflect sunlight/
      : /तारे स्वतःचा दृश्य प्रकाश.*मुख्यतः सूर्यप्रकाश परावर्तित/);
    assert.match(html, english ? /Rocky planets.*solid surfaces.*Gas giants.*mostly gas.*Ice giants.*not solid balls of frozen water/
      : /खडकाळ ग्रहांना घन पृष्ठभाग.*वायुरूप महाग्रह.*हिम महाग्रह.*गोठलेल्या पाण्याचे घन गोळे नाहीत/);
    h.bind().perform('complete');
    assert.equal(h.session.owner.snapshot().phase,'completed');
  });

  test(lang + ' all eight named cards match their enlarged body, order, type and descriptions', () => {
    const h = host(lang);
    h.bind().perform('enter');
    const start = h.render();
    const cards = start.match(/<button [^>]*><svg .*?<\/button>/gs)!;
    assert.equal(cards.length,8);
    for (const [i,p] of planets.entries()) {
      assert.ok(cards[i].includes((i+1) + ' · ' + p.name[lang]));
      assert.ok(cards[i].includes(types[p.type][lang]));
      assert.deepEqual(bodies(cards[i]),[{ id:p.id, diameter:200 }]);
      assert.ok(h.bind().act('select',p.id));
      const html = h.render();
      assert.equal(html.match(/aria-pressed="true"/g)?.length,1);
      const detail = html.match(/<div class="planet-detail".*?<\/figure>.*?<\/div>/s)![0];
      assert.deepEqual(bodies(detail),[{ id:p.id, diameter:200 }]);
      for (const text of [labels.detail[lang],p.description[lang],p.feature[lang],p.name[lang],types[p.type][lang]]) {
        assert.ok(detail.includes(text));
      }
      assert.ok(!detail.includes(p.feature[english ? 'mr' : 'en']));
    }
    h.bind().act('clear');
    assert.equal(h.render(),start);
  });

  test(lang + ' comparison membership, explicit capacity, stable slots, removal and Reset', () => {
    const h = host(lang);
    h.bind().perform('enter');
    const start = h.render();
    assert.ok(comparison(start).includes('aria-disabled="true">' + labels.add[lang]));
    for (const id of ['earth','jupiter'] as const) {
      h.bind().act('select',id);
      assert.ok(comparison(h.render()).includes('aria-disabled="false">' + labels.add[lang]));
      h.bind().act('add');
      assert.ok(comparison(h.render()).includes('aria-disabled="true">' + labels.add[lang]));
    }
    h.bind().act('select','venus');
    const pair = comparison(h.render());
    assert.match(pair, english ? /2 \/ 2.*Remove one before adding another/ : /2 \/ 2.*एक ग्रह काढा/);
    assert.match(pair, english ? /Same scale.*excluding rings.*Earth = 1/ : /समान प्रमाण.*कडी वगळून.*पृथ्वी = 1/);
    for (const p of [planets[2],planets[4]]) {
      assert.ok(pair.includes(labels.remove[lang] + ' · ' + p.name[lang]));
      assert.ok(pair.includes(labels.position[lang] + ' · ' + p.order + ' · ' + types[p.type][lang]));
      assert.ok(pair.includes(labels.diameter[lang] + ' ≈ ' + p.diameter));
      assert.ok(pair.includes(p.description[lang]) && pair.includes(p.feature[lang]));
    }
    assert.equal(h.bind().act('add'),false);
    assert.equal(comparison(h.render()),pair);
    h.bind().act('remove','earth');
    assert.ok(!comparison(h.render()).includes(planets[2].description[lang]));
    h.bind().act('clearPair');
    assert.equal(comparison(h.render()).match(/<article>/g)?.length,2);
    h.bind().act('add');
    h.bind().act('prompt','example');
    h.bind().act('reset');
    assert.equal(h.render(),start);
  });

  test(lang + ' optional guidance and reflection without collecting responses', () => {
    const h = host(lang);
    h.bind().perform('enter');
    const before = h.session.snapshot();
    for (const key of prompts) {
      assert.ok(!h.render().includes(guidance[key][lang]));
      assert.ok(h.bind().act('prompt',key));
      const html = h.render();
      assert.ok(html.includes(guidance[key][lang]) && html.includes(labels.close[lang]));
      assert.doesNotMatch(html, /<form|<textarea|<input|<script|https?:|score|mastery|submit|<animate/i);
      assert.ok(h.bind().act('close'));
      assert.deepEqual(h.session.snapshot(),before);
    }
  });
}

test('all 28 rendered comparison pairs use actual body radii in one shared viewport', () => {
  const h = host();
  h.bind().perform('enter');
  const ratios = [.383,.95,1,.532,10.97,9.14,3.98,3.86];
  let count = 0;
  for (let i=0; i<8; i++) for (let j=i+1; j<8; j++) {
    h.bind().act('reset');
    for (const k of [i,j]) {
      h.bind().act('select',planets[k].id);
      h.bind().act('add');
    }
    const figure = comparison(h.render()).match(/<figure><svg viewBox="0 0 800 280".*?<\/svg>/s)![0];
    const disks = bodies(figure);
    assert.deepEqual(disks.map(d => d.id),[planets[i].id,planets[j].id]);
    const [a,b] = disks.map(d => d.diameter);
    assert.equal(Math.max(a,b),200);
    assert.ok(Math.abs(a * ratios[j] - b * ratios[i]) < 1e-9);
    assert.match(figure,/translate\(200 140\).*translate\(600 140\)/s);
    if (i === 5 || j === 5) {
      assert.match(figure,/data-rings="back".*<circle data-planet-body="saturn".*data-rings="front"/s);
    }
    count++;
  }
  assert.equal(count,28);
});

test('stale production removal cannot remove a substituted planet or a repopulated original', () => {
  const h = host();
  h.bind().perform('enter');
  h.bind().act('select','earth');
  h.bind().act('add');
  const old = h.bind();
  const removeEarth = removalHandler(old.act,'earth');
  h.bind().act('clearPair');
  h.bind().act('select','mars');
  h.bind().act('add');
  const replacement = h.session.snapshot();
  assert.equal(removeEarth(),false);
  assert.equal(old.act('remove','mars'),false);
  assert.equal(h.session.snapshot(),replacement);
  assert.deepEqual(replacement.comparison,['mars']);
  assert.ok(removalHandler(h.bind().act,'mars')());
  h.bind().act('select','earth');
  h.bind().act('add');
  assert.equal(removeEarth(),false);
  assert.deepEqual(h.session.snapshot().comparison,['earth']);
});

test('language switch keeps selection, comparison and guidance but revokes old binding', () => {
  const h = host();
  h.bind().perform('enter');
  for (const id of ['earth','venus'] as const) {
    h.bind().act('select',id);
    h.bind().act('add');
  }
  h.bind().act('prompt','reflect');
  const draft = h.session.snapshot();
  const old = h.bind();
  const translated = { ...h.props, lang: 'mr' as const };
  old.committed.current = planetPresentation(translated);
  const html = renderToStaticMarkup(<PlanetExploration {...translated}/>);
  assert.match(html, /lang="mr".*planet-detail.*शुक्र · खडकाळ ग्रह/s);
  assert.match(comparison(html), /पृथ्वी, शुक्र/);
  assert.ok(html.includes(guidance.reflect.mr));
  assert.equal(old.act('reset'),false);
  assert.equal(h.session.snapshot(),draft);
});

test('equivalent state, pause, simulated unmount and release reject old callbacks', () => {
  const h = host();
  h.bind().perform('enter');
  function roundTrip(change: () => void) {
    const prior = h.session.snapshot();
    const old = h.bind();
    change();
    assert.deepEqual(h.session.snapshot(),prior);
    assert.equal(old.act('select','jupiter'),false);
  }
  roundTrip(() => { h.bind().act('select','mars'); h.bind().act('reset'); });
  h.bind().act('select','earth');
  roundTrip(() => { h.bind().act('select','mars'); h.bind().act('select','earth'); });
  roundTrip(() => { h.bind().act('add'); h.bind().act('remove','earth'); });
  roundTrip(() => { h.bind().act('prompt','guide'); h.bind().act('close'); });
  roundTrip(() => { h.bind().perform('pause'); h.bind().perform('resume'); });
  const old = h.bind();
  old.committed.current = null;
  assert.equal(old.act('clear'),false);
  const latest = h.bind();
  h.session.release();
  assert.equal(latest.act('clear'),false);
});

test('simultaneous instances isolate state, gradients, clip paths and references', () => {
  const a = host(), b = host('mr');
  for (const h of [a,b]) h.bind().perform('enter');
  a.bind().act('select','uranus');
  const html = renderToStaticMarkup(<>{a.element}{b.element}</>);
  const scenes = html.match(/<svg .*?<\/svg>/gs)!;
  assert.equal(scenes.length,17);
  const ids = new Set<string>();
  for (const scene of scenes) {
    const local = Array.from(scene.matchAll(/ id="([^"]+)"/g), m => m[1]);
    assert.equal(local.length,2);
    for (const id of local) {
      assert.ok(scene.includes('url(#' + id + ')'));
      ids.add(id);
    }
  }
  assert.equal(ids.size,34);
  assert.equal(b.session.snapshot().selected,null);
  b.session.release();
  assert.ok(a.bind().act('add'));
});

test('binding replacement revokes interaction, Exit and Finish even with the same owner', () => {
  const h = host();
  h.bind().perform('enter');
  const old = h.bind();
  old.committed.current = h.bind().committed.current;
  assert.equal(old.act('select','earth'), false);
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
    assert.equal(old.act('select','earth'), false);
    h.session.release();
  });
}
