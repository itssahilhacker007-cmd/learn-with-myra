import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missionHandlers } from '../../src/student/missions/MissionShell';
import { CosmicClassification, classificationControls, classificationPresentation } from '../../src/student/missions/classification/CosmicClassification';
import { createCosmicClassification } from '../../src/student/missions/classification/classificationState';
import { guidance, labels, prompts } from '../../src/student/missions/classification/classificationContent';

import { objects, type Language } from '../../src/student/missions/classification/classificationObjects';

// Exercise production callbacks with a simulated commit boundary, without mounting.
function host(lang: Language = 'en') {
  const session = createCosmicClassification(true);
  let exits = 0;
  const props = { session, lang, onExit: () => { exits++; } };
  const element = <CosmicClassification {...props}/>;
  function bind() {
    const shell = classificationPresentation(props);
    const committed: { current: typeof shell | null } = { current: shell };
    const handlers = missionHandlers(shell, session.owner.snapshot(), committed);
    return { ...handlers, committed, act: classificationControls(session, handlers.isCurrent, session.snapshot()) };
  }
  return { props, session, element, bind, render: () => renderToStaticMarkup(element), exits: () => exits };
}

for (const lang of ['en','mr'] as const) {
  const english = lang === 'en';
  test(lang + ' deliberate entry, model disclaimer and accessible cards', () => {
    const h = host(lang);
    const ready = h.render();
    assert.ok(ready.includes('lang="' + lang + '"'));
    assert.match(ready, english ? />Start</ : />सुरू करा</);
    assert.match(ready, english ? /made-up examples.*do not show real relative sizes or distances/
      : /सरावासाठी तयार केलेली उदाहरणे.*आकार आणि अंतरे खऱ्या प्रमाणात नाहीत/);
    assert.doesNotMatch(ready, /<svg/);
    h.bind().perform('enter');
    const html = h.render();
    assert.match(html, /<h2 .*<h3>/s);
    const cards = html.match(/<button [^>]*><svg .*?<\/button>/gs)!;
    assert.equal(cards.length, 7);
    assert.equal(new Set(cards.map(card => card.match(/<svg.*?<\/svg>/s)![0])).size, 7);
    const names = english ? ['Sun','Earth','Saturn','Moon','Artificial satellite','Asteroid','Comet']
      : ['सूर्य','पृथ्वी','शनी','चंद्र','कृत्रिम उपग्रह','लघुग्रह','धूमकेतू'];
    for (const [i, item] of objects.entries()) {
      assert.ok(cards[i].includes('<span>' + names[i] + '</span>'));
      assert.match(cards[i], /aria-pressed="false".*aria-hidden="true"/);
      assert.ok(h.bind().act('select',item.id));
      const shown = h.render();
      assert.ok(shown.includes('<p>' + item.description[lang] + '</p>'));
      assert.ok(!shown.includes(item.description[english ? 'mr' : 'en']));
      assert.equal(shown.match(/aria-pressed="true"/g)?.length, 1);
      assert.ok(shown.includes(labels.clear[lang]));
    }
    assert.ok(h.bind().act('clear'));
    assert.ok(!h.render().includes(labels.clear[lang]));
  });

  test(lang + ' place, move, remove, Undo, review all groups and reset', () => {
    const h = host(lang);
    h.bind().perform('enter');
    const start = h.render();
    assert.ok(start.includes('disabled="">' + labels.undo[lang]));
    assert.ok(start.includes(labels.unplaced[lang] + ' · 7'));
    h.bind().act('select','sun');
    for (const group of ['A','B','C'] as const) {
      assert.ok(h.render().includes(labels.place[lang] + ' · ' + labels[group][lang]));
    }
    h.bind().act('place','A');
    assert.ok(h.render().includes(labels.move[lang] + ' · ' + labels.C[lang]));
    h.bind().act('place','C');
    assert.ok(h.render().includes(labels.remove[lang]));
    h.bind().act('remove');
    assert.ok(h.render().includes(labels.unplaced[lang] + ' · 7'));
    h.bind().act('undo');
    h.bind().act('review');
    const review = h.render();
    assert.ok(review.includes(labels.reviewing[lang]));
    assert.ok(review.includes(labels.edit[lang]));
    assert.match(review, english ? /Group C · 1<\/h4><ul><li>Sun<\/li>/ : /गट क · 1<\/h4><ul><li>सूर्य<\/li>/);
    for (const group of [labels.A, labels.B]) assert.ok(review.includes(group[lang] + ' · 0'));
    assert.ok(review.includes(labels.unplaced[lang] + ' · 6'));
    assert.equal(review.match(/<li>/g)?.length, 7);
    for (const item of objects) assert.ok(review.includes('<li>' + item.name[lang] + '</li>'));
    for (const label of [labels.undo, labels.reset, labels.remove]) assert.ok(!review.includes(label[lang]));
    assert.doesNotMatch(review, /<svg|<form|<input|<textarea|score|correct|grade|mastery|submit/i);
    h.bind().act('edit');
    assert.ok(h.render().includes(labels.editing[lang]));
    h.bind().act('reset');
    assert.equal(h.render(), start);
  });

  test(lang + ' optional guidance and reflection keep review neutral', () => {
    const h = host(lang);
    h.bind().perform('enter');
    h.bind().act('review');
    const before = h.session.snapshot();
    for (const key of prompts) {
      assert.ok(!h.render().includes(guidance[key][lang]));
      assert.ok(h.bind().act('prompt',key));
      const html = h.render();
      assert.ok(html.includes(guidance[key][lang]) && html.includes(labels.close[lang]));
      assert.doesNotMatch(html, /<form|<textarea|<input|<script|https?:/);
      assert.ok(h.bind().act('close'));
      assert.deepEqual(h.session.snapshot(), before);
    }
    h.bind().perform('complete');
    assert.equal(h.session.owner.snapshot().phase, 'completed');
  });
}

test('language change preserves selected card, group and prompt and revokes prior binding', () => {
  const h = host();
  h.bind().perform('enter');
  h.bind().act('select','earth');
  h.bind().act('place','B');
  h.bind().act('prompt','guide');
  const draft = h.session.snapshot();
  const old = h.bind();
  const translated = { ...h.props, lang: 'mr' as const };
  old.committed.current = classificationPresentation(translated);
  const html = renderToStaticMarkup(<CosmicClassification {...translated}/>);
  assert.match(html, /lang="mr".*निवडलेली वस्तू · पृथ्वी · गट ब.*गट ब · 1/s);
  assert.ok(html.includes(guidance.guide.mr));
  assert.equal(old.act('remove'), false);
  assert.equal(h.session.snapshot(), draft);
});

test('equivalent arrangements never restore callback authority', () => {
  const h = host();
  h.bind().perform('enter');
  h.bind().act('select','sun');
  h.bind().act('place','A');
  const old = h.bind();
  old.act('place','B');
  h.bind().act('place','A');
  assert.equal(old.act('remove'), false);
  const same = h.bind();
  same.act('place','C');
  h.bind().act('undo');
  assert.equal(same.act('remove'), false);
  const editing = h.bind();
  editing.act('review');
  h.bind().act('edit');
  assert.equal(editing.act('remove'), false);
  const quiet = h.bind();
  quiet.act('prompt','guide');
  h.bind().act('close');
  assert.equal(quiet.act('remove'), false);
  const active = h.bind();
  active.perform('pause');
  h.bind().perform('resume');
  assert.equal(active.act('remove'), false);
  h.bind().act('reset');
  const initial = h.bind();
  initial.act('select','sun');
  h.bind().act('reset');
  assert.equal(initial.act('review'), false);
  const detached = h.bind();
  detached.committed.current = null;
  assert.equal(detached.act('review'), false);
});

test('independent simultaneous sessions and neutral Finish without any grouping', () => {
  const a = host(), b = host('mr');
  for (const h of [a,b]) h.bind().perform('enter');
  a.bind().act('select','asteroid');
  a.bind().act('place','C');
  const html = renderToStaticMarkup(<>{a.element}{b.element}</>);
  assert.equal(new Set(Array.from(html.matchAll(/ id="([^"]+)"/g), match => match[1])).size, 2);
  assert.match(html, /Group C · 1.*गट क · 0/s);
  b.bind().perform('complete');
  assert.equal(b.session.owner.snapshot().phase, 'completed');
  assert.ok(a.bind().act('undo'));
});

test('binding replacement revokes interaction, Exit and Finish even with the same owner', () => {
  const h = host();
  h.bind().perform('enter');
  const old = h.bind();
  old.committed.current = h.bind().committed.current;
  assert.equal(old.act('review'), false);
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
    assert.equal(old.act('review'), false);
    h.session.release();
  });
}
