import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missionHandlers } from '../../src/student/missions/MissionShell';
import { NightSkyObservatory, observatoryControls, observatoryPresentation } from '../../src/student/missions/observatory/NightSkyObservatory';
import { createNightSkyObservatory } from '../../src/student/missions/observatory/observatoryState';
import { guidance, labels, prompts } from '../../src/student/missions/observatory/observatoryContent';

import { targets, type Language } from '../../src/student/missions/observatory/observatoryObjects';

// Exercise production callbacks with a simulated commit boundary, without mounting.
function host(lang: Language = 'en') {
  const session = createNightSkyObservatory(true);
  let exits = 0;
  const props = { session, lang, onExit: () => { exits++; } };
  const element = <NightSkyObservatory {...props}/>;
  function bind() {
    const shell = observatoryPresentation(props);
    const committed: { current: typeof shell | null } = { current: shell };
    const handlers = missionHandlers(shell, session.owner.snapshot(), committed);
    return { ...handlers, committed, act: observatoryControls(session, handlers.isCurrent, session.snapshot()) };
  }
  return { props, session, element, bind, render: () => renderToStaticMarkup(element), exits: () => exits };
}

const patternGroup = (html: string) => html.match(/<g class="observatory-pattern">([\s\S]*?)<\/g>/)![1];
const comparison = (html: string) => html.match(/<section class="observatory-comparison">([\s\S]*?)<\/section>/)![1];

for (const lang of ['en','mr'] as const) {
  const english = lang === 'en';
  test(lang + ' deliberate entry, accessible choices and matching target highlights', () => {
    const h = host(lang);
    const ready = h.render();
    assert.ok(ready.includes('lang="' + lang + '"'));
    assert.match(ready, english ? />Start</ : />सुरू करा</);
    assert.match(ready, english ? /not a live sky map.*Positions, brightness and relative sizes.*may not see all five together.*time and place/
      : /काल्पनिक चित्र.*थेट दृश्य नाही.*स्थाने, तेज आणि आकारांचे प्रमाण अचूक नाही.*एकाच वेळी.*दिसतीलच असे नाही/);
    assert.doesNotMatch(ready, /<svg/);
    h.bind().perform('enter');
    const start = h.render();
    assert.match(start, /<h2 .*<figure>.*<svg .*aria-hidden="true".*<figcaption>/s);
    assert.match(start, english ? /brief meteor streak.*seven stars.*crescent Moon.*Venus/
      : /क्षणिक उल्कारेषा.*सात तारे.*चंद्रकोर.*शुक्र/);
    const names = english ? ['Star','Moon','Venus','Big Dipper · Saptarshi','Meteor']
      : ['तारा','चंद्र','शुक्र','सप्तर्षी · बिग डिपर','उल्का'];
    const detail = (html: string) => html.match(/<section class="observatory-detail">([\s\S]*?)<\/section>/)![1];
    assert.equal(detail(start).match(/aria-pressed="false"/g)?.length, 5);
    const frames = [[82,168],[532,40],[526,197],[178,66],[42,35]];
    for (const [index,item] of targets.entries()) {
      assert.ok(h.bind().act('select',item.id));
      const html = h.render();
      const panel = detail(html);
      assert.ok(panel.includes('aria-pressed="true">' + names[index] + '</button>'));
      assert.equal(panel.match(/aria-pressed="true"/g)?.length,1);
      assert.ok(panel.includes('<p>' + item.appearance[lang] + '</p>'));
      assert.ok(panel.includes('<p>' + item.explanation[lang] + '</p>'));
      assert.ok(!panel.includes(item.explanation[english ? 'mr' : 'en']));
      const [x,y] = frames[index];
      assert.ok(html.includes('<rect x="' + x + '" y="' + y + '"'));
      assert.match(html, /stroke-dasharray="9 5"/);
    }
    assert.ok(h.bind().act('clear'));
    assert.equal(h.render(),start);
  });

  test(lang + ' seven stationary stars and only the intended handle and bowl edges', () => {
    const h = host(lang);
    h.bind().perform('enter');
    const start = h.render();
    const stars = (html: string) => Array.from(patternGroup(html).matchAll(/<circle cx="(\d+)" cy="(\d+)"/g),
      m => [Number(m[1]),Number(m[2])]);
    const points = [[201,103],[251,88],[298,102],[342,132],[449,112],[429,181],[359,190]];
    assert.deepEqual(stars(start),points);
    assert.doesNotMatch(start, /<line\s/);
    assert.ok(h.bind().act('toggle'));
    const shown = h.render();
    assert.ok(shown.includes('aria-pressed="true">' + labels.overlay[lang]));
    assert.deepEqual(stars(shown),points);
    const edges = Array.from(patternGroup(shown).matchAll(/<line x1="(\d+)" y1="(\d+)" x2="(\d+)" y2="(\d+)"/g),
      m => m.slice(1).map(Number));
    assert.deepEqual(edges, [[201,103,251,88],[251,88,298,102],[298,102,342,132],
      [342,132,449,112],[449,112,429,181],[429,181,359,190],[359,190,342,132]]);
    assert.equal(shown.match(/<line\s/g)?.length,7);
    assert.match(shown, english ? /guide lines.*do not physically join/ : /रेषा काढल्या.*प्रत्यक्षात ताऱ्यांना जोडत नाहीत/);
    h.bind().act('toggle');
    assert.equal(h.render(),start);
  });

  test(lang + ' comparison slots, capacity, removal, clearing and full reset', () => {
    const h = host(lang);
    h.bind().perform('enter');
    const start = h.render();
    assert.ok(comparison(start).includes('aria-disabled="true">' + labels.add[lang]));
    for (const id of ['star','venus'] as const) {
      h.bind().act('select',id);
      assert.ok(comparison(h.render()).includes('aria-disabled="false">' + labels.add[lang]));
      h.bind().act('add');
      assert.ok(comparison(h.render()).includes('aria-disabled="true">' + labels.add[lang]));
    }
    h.bind().act('select','moon');
    const pair = comparison(h.render());
    assert.match(pair, english ? /2 \/ 2.*Remove one before adding another/ : /2 \/ 2.*जोडण्यापूर्वी एक काढा/);
    for (const item of [targets[0],targets[2]]) {
      assert.ok(pair.includes(labels.remove[lang] + ' · ' + item.name[lang]));
      assert.ok(pair.includes(item.explanation[lang]));
      assert.ok(pair.includes(item.appearance[lang]));
    }
    assert.equal(h.bind().act('add'),false);
    assert.equal(comparison(h.render()),pair);
    h.bind().act('remove','star');
    assert.ok(!comparison(h.render()).includes(targets[0].explanation[lang]));
    h.bind().act('clearPair');
    assert.match(comparison(h.render()), /0 \/ 2/);
    assert.equal(comparison(h.render()).match(/<article>/g)?.length,2);
    h.bind().act('add');
    h.bind().act('toggle');
    h.bind().act('prompt','example');
    h.bind().act('reset');
    assert.equal(h.render(),start);
  });

  test(lang + ' optional prompts and reflection; Finish without observing', () => {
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
    h.bind().perform('complete');
    assert.equal(h.session.owner.snapshot().phase,'completed');
  });
}

test('language switching preserves state while invalidating prior presentation bindings', () => {
  const h = host();
  h.bind().perform('enter');
  for (const id of ['star','venus'] as const) {
    h.bind().act('select',id);
    h.bind().act('add');
  }
  h.bind().act('toggle');
  h.bind().act('prompt','reflect');
  const draft = h.session.snapshot();
  const old = h.bind();
  const translated = { ...h.props, lang: 'mr' as const };
  old.committed.current = observatoryPresentation(translated);
  const html = renderToStaticMarkup(<NightSkyObservatory {...translated}/>);
  assert.match(html, /lang="mr".*aria-pressed="true">ताऱ्यांचा आकार दाखवा.*aria-pressed="true">शुक्र/s);
  assert.match(comparison(html), /तारा, शुक्र/);
  assert.ok(html.includes(guidance.reflect.mr));
  assert.equal(old.act('reset'),false);
  assert.equal(h.session.snapshot(),draft);
});

test('equivalent values never revive stale handlers, including pause, unmount and release', () => {
  const h = host();
  h.bind().perform('enter');
  function roundTrip(change: () => void) {
    const prior = h.session.snapshot();
    const old = h.bind();
    change();
    assert.deepEqual(h.session.snapshot(),prior);
    assert.equal(old.act('toggle'),false);
  }
  roundTrip(() => { h.bind().act('select','moon'); h.bind().act('reset'); });
  h.bind().act('select','star');
  roundTrip(() => { h.bind().act('select','moon'); h.bind().act('select','star'); });
  roundTrip(() => { h.bind().act('add'); h.bind().act('remove','star'); });
  roundTrip(() => { h.bind().act('add'); h.bind().act('clearPair'); });
  roundTrip(() => { h.bind().act('toggle'); h.bind().act('toggle'); });
  roundTrip(() => { h.bind().act('prompt','guide'); h.bind().act('close'); });
  roundTrip(() => { h.bind().perform('pause'); h.bind().perform('resume'); });
  const old = h.bind();
  old.committed.current = null;
  assert.equal(old.act('toggle'),false);
  const latest = h.bind();
  h.session.release();
  assert.equal(latest.act('toggle'),false);
});

test('two instances have isolated state, unique SVG definitions and local references', () => {
  const a = host(), b = host('mr');
  for (const h of [a,b]) h.bind().perform('enter');
  a.bind().act('toggle');
  const html = renderToStaticMarkup(<>{a.element}{b.element}</>);
  const scenes = html.match(/<svg .*?<\/svg>/gs)!;
  assert.equal(scenes.length,2);
  const ids = new Set<string>();
  for (const scene of scenes) {
    const local = Array.from(scene.matchAll(/ id="([^"]+)"/g), m => m[1]);
    assert.equal(local.length,3);
    for (const id of local) {
      assert.ok(scene.includes('#' + id));
      ids.add(id);
    }
  }
  assert.equal(ids.size,6);
  assert.match(patternGroup(scenes[0]),/<line /);
  assert.doesNotMatch(patternGroup(scenes[1]),/<line /);
  b.bind().perform('complete');
  assert.equal(b.session.owner.snapshot().phase,'completed');
  assert.ok(a.bind().act('toggle'));
});

test('binding replacement revokes interaction, Exit and Finish even with the same owner', () => {
  const h = host();
  h.bind().perform('enter');
  const old = h.bind();
  old.committed.current = h.bind().committed.current;
  assert.equal(old.act('toggle'), false);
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
    assert.equal(old.act('toggle'), false);
    h.session.release();
  });
}
