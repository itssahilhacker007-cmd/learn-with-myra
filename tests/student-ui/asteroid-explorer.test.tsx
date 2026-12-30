import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missionHandlers } from '../../src/student/missions/MissionShell';
import { AsteroidExplorer, asteroidControls, asteroidPresentation } from '../../src/student/missions/asteroids/AsteroidExplorer';
import { createAsteroidExplorer } from '../../src/student/missions/asteroids/asteroidState';
import { guidance, labels, prompts } from '../../src/student/missions/asteroids/asteroidContent';

import { asteroids, type Language } from '../../src/student/missions/asteroids/asteroidInventory';

import { debris, orbitPoint } from '../../src/student/missions/asteroids/asteroidGeometry';

// Exercise production callbacks with a simulated commit boundary, without mounting.
function host(lang: Language = 'en') {
  const session = createAsteroidExplorer(true);
  let exits = 0;
  const props = { session, lang, onExit: () => { exits++; } };
  const element = <AsteroidExplorer {...props}/>;
  function bind() {
    const shell = asteroidPresentation(props);
    const committed: { current: typeof shell | null } = { current: shell };
    const handlers = missionHandlers(shell, session.owner.snapshot(), committed);
    return { ...handlers, committed, act: asteroidControls(session, handlers.isCurrent, session.snapshot()) };
  }
  return { props, session, element, bind, render: () => renderToStaticMarkup(element), exits: () => exits };
}

test('named SVG targets, actual transforms and enlarged inspection agree at every step', () => {
  const h = host();
  h.bind().perform('enter');
  for (const a of asteroids) {
    assert.ok(h.bind().act('select',a.id));
    for (let step=1;step<=8;step++) {
      const html = h.render();
      const map = html.match(/<svg viewBox="-250 -250 500 500".*?<\/svg>/s)![0];
      assert.equal(map.match(/transform=/g)?.length,4);
      assert.ok(map.includes('<circle data-reference="sun" cx="0" cy="0"'));
      assert.ok(map.includes('<circle data-reference="mars" cx="-85" cy="0"'));
      assert.ok(map.includes('<circle data-reference="jupiter" cx="0" cy="-210"'));
      const dots = map.match(/<g fill="#acb5c9">(.*?)<\/g>/s)![1];
      assert.equal(dots.match(/<circle/g)?.length,20);
      for (const {x,y} of debris) assert.ok(dots.includes('<circle cx="'+x+'" cy="'+y+'"'));
      assert.equal(map.match(/data-orbit=/g)?.length,1);
      assert.ok(map.includes('<circle data-orbit="'+a.id+'" r="'+a.radius+'"'));
      const groups = [...map.matchAll(/<g data-asteroid="([^"]+)" transform="translate\(([^ ]+) ([^)]+)\)">(.*?)<\/g>/gs)];
      assert.equal(groups.length,4);
      asteroids.forEach((item,i) => {
        const [,id,x,y,body] = groups[i];
        const p = orbitPoint(item.id,item === a ? step : 1);
        assert.deepEqual([id,+x,+y],[item.id,p.x,p.svgY]);
        assert.ok(body.includes('<path') && body.includes('>'+item.name.en.slice(-1)+'</text>'));
        assert.equal(body.includes('<circle r="17"'),item === a);
        assert.ok(html.includes('aria-pressed="'+(item === a)+'">'+item.name.en+'</button>'));
      });
      assert.ok(html.includes('<path data-surface="'+a.id+'" d="'+a.outline+'"'));
      assert.ok(html.includes(a.name.en+' · Step '+step+' / 8'));
      assert.ok(h.bind().act('next'));
    }
  }
});

test('both languages explain the scene, offer optional prompts and permit immediate Finish', () => {
  for (const lang of ['en','mr'] as const) {
    const h = host(lang);
    assert.ok(h.render().includes('lang="'+lang+'"'));
    h.bind().perform('enter');
    const initial = h.render();
    for (const field of [labels.intro,labels.goal,labels.model,labels.location,labels.reference,labels.facts,
      labels.motion,labels.meteor,labels.appearance,labels.previous,labels.next,labels.back]) {
      assert.ok(initial.includes(field[lang]),field[lang]);
    }
    assert.ok(initial.includes('aria-expanded="false"'));
    assert.ok(!initial.includes(labels.activity[lang]));
    for (const item of asteroids) {
      assert.ok(h.bind().act('select',item.id));
      const html = h.render();
      for (const text of [item.name,item.description,item.surface,item.material,labels.lane]) assert.ok(html.includes(text[lang]));
    }
    h.bind().act('next');
    for (const key of prompts) {
      assert.ok(h.bind().act('prompt',key));
      assert.ok(h.render().includes(guidance[key][lang]));
    }
    const before = h.session.snapshot();
    h.bind().act('compare');
    const open = h.render();
    assert.ok(open.includes('aria-expanded="true"') && open.includes(labels.both[lang]) && open.includes(labels.activity[lang]));
    h.bind().act('compare');
    assert.deepEqual(h.session.snapshot(),before);
    h.bind().act('reset');
    assert.equal(h.render(),initial);
    const fresh = host(lang);
    fresh.bind().perform('enter');
    fresh.bind().perform('complete');
    assert.equal(fresh.session.owner.snapshot().phase,'completed');
  }
});

test('obsolete A movement cannot move B or regain authority on returning to A', () => {
  const h = host();
  h.bind().perform('enter');
  h.bind().act('select','asteroid-a');
  const old = h.bind();
  for (const id of ['asteroid-b','asteroid-a'] as const) {
    h.bind().act('select',id);
    const before = h.session.snapshot();
    assert.equal(old.act('next'),false);
    assert.equal(old.act('previous'),false);
    assert.equal(h.session.snapshot(),before);
    assert.deepEqual(Object.values(before.positions),[1,1,1,1]);
  }
});

test('equivalent values never revive movement authority', () => {
  const h = host();
  h.bind().perform('enter');
  h.bind().act('select','asteroid-a');
  for (const change of [
    () => { for (let i=0;i<8;i++) h.bind().act('next'); },
    () => { h.bind().act('next'); h.bind().act('previous'); },
    () => { h.bind().act('compare'); h.bind().act('compare'); },
    () => { h.bind().act('prompt','question'); h.bind().act('close'); },
    () => { h.bind().perform('pause'); h.bind().perform('resume'); },
    () => { h.bind().act('reset'); h.bind().act('select','asteroid-a'); },
    () => { h.bind().act('select','asteroid-b'); h.bind().act('next'); h.bind().act('select','asteroid-a'); },
  ]) {
    const old = h.bind();
    change();
    const draft = h.session.snapshot();
    assert.equal(old.act('next'),false);
    assert.equal(h.session.snapshot(),draft);
    assert.equal(draft.positions['asteroid-a'],1);
  }
});

test('populated instances isolate SVG ids and references, language rebinding preserves state', () => {
  const h = host(), other = host();
  for (const instance of [h,other]) {
    instance.bind().perform('enter');
    instance.bind().act('select','asteroid-c');
  }
  h.bind().act('previous');
  h.bind().act('compare');
  h.bind().act('prompt','reflect');
  const snapshot = h.session.snapshot(), old = h.bind();
  const props = { ...h.props, lang:'mr' as const };
  old.committed.current = asteroidPresentation(props);
  const html = renderToStaticMarkup(<><AsteroidExplorer {...props}/>{other.element}</>);
  assert.ok(html.includes('लघुग्रह क · टप्पा 8 / 8') && html.includes('Asteroid C · Step 1 / 8'));
  assert.ok(html.includes(labels.activity.mr) && html.includes(guidance.reflect.mr));
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
  assert.equal(ids.length,new Set(ids).size);
  const refs = [...html.matchAll(/url\(#([^)]+)\)/g)].map(m => m[1]);
  assert.equal(new Set(refs).size,6);
  for (const ref of refs) assert.ok(ids.includes(ref));
  assert.equal(old.act('next'),false);
  assert.equal(h.session.snapshot(),snapshot);
  for (const binding of [null,other.bind().committed.current]) {
    const previous = h.bind();
    previous.committed.current = binding;
    assert.equal(previous.act('next'),false);
  }
  const last = h.bind();
  h.session.release();
  assert.equal(last.act('next'),false);
  assert.equal(other.session.snapshot().selected,'asteroid-c');
});

test('binding replacement revokes interaction, Exit and Finish even with the same owner', () => {
  const h = host();
  h.bind().perform('enter');
  const old = h.bind();
  old.committed.current = h.bind().committed.current;
  assert.equal(old.act('select','asteroid-a'), false);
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
    assert.equal(old.act('select','asteroid-a'), false);
    h.session.release();
  });
}
