import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missionHandlers } from '../../src/student/missions/MissionShell';
import { FinalChallenge, challengeControls, challengePresentation } from '../../src/student/missions/challenge/FinalChallenge';
import { createChallenge } from '../../src/student/missions/challenge/challengeState';
import { cards, type Language } from '../../src/student/missions/challenge/challengeExamples';
import { copy } from '../../src/student/missions/challenge/challengeContent';

// Exercise production callbacks with a simulated commit boundary, without mounting.
function host(lang: Language = 'en') {
  const session = createChallenge(true);
  let exits = 0;
  const props = { session, lang, onExit: () => { exits++; } };
  const element = <FinalChallenge {...props}/>;
  function bind() {
    const shell = challengePresentation(props);
    const committed: { current: typeof shell | null } = { current: shell };
    const handlers = missionHandlers(shell, session.owner.snapshot(), committed);
    return { ...handlers, committed, act: challengeControls(session, handlers.isCurrent, session.snapshot()) };
  }
  return { props, session, element, bind, render: () => renderToStaticMarkup(element), exits: () => exits };
}

test('bilingual overview, eight editable cards and neutral review keep the preview notice', () => {
  for (const lang of ['en','mr'] as const) {
    const h = host(lang);
    function render() {
      const html = h.render();
      assert.ok(html.includes('lang="'+lang+'"') && html.includes(copy.notice[lang]));
      assert.doesNotMatch(html,/<form|type="submit"|correct answer|score|mastery|उत्तीर्ण|अनुत्तीर्ण/i);
      if (lang === 'mr') assert.doesNotMatch(html.replace(/<[^>]*>/g,''),/[a-z]/i);
      return html;
    }
    const ready = render();
    assert.ok(ready.includes(lang === 'en' ? 'Final Challenge' : 'अंतिम आव्हान'));
    assert.equal(ready.match(/<svg /g)?.length,8);
    for (const card of cards) assert.ok(ready.includes(card.title[lang]));
    h.bind().perform('enter');
    h.bind().act('review');
    assert.equal(render().split(copy.empty[lang]).length-1,8);
    h.bind().act('edit');
    for (const [i,card] of cards.entries()) {
      const html = render();
      assert.ok(html.includes((i+1)+' / 8 · '+card.title[lang]));
      assert.ok(html.includes('<fieldset><legend>'+card.prompt[lang]+'</legend>'));
      assert.equal(html.match(/type="radio"/g)?.length,3);
      for (const option of card.options) assert.ok(html.includes(option.label[lang]+'</label>'));
      assert.equal(html.includes('disabled="">'+copy.previous[lang]+'</button>'),i===0);
      assert.equal(html.includes('disabled="">'+copy.next[lang]+'</button>'),i===7);
      assert.ok(html.includes('disabled="">'+copy.clear[lang]+'</button>'));
      assert.ok(html.includes('aria-current="step"'));
      assert.ok(h.bind().act('choose',card.options[1].id));
      const selected = render();
      assert.equal(selected.match(/checked=""/g)?.length,1);
      assert.ok(selected.split('<label>')[2].split('</label>')[0].includes('checked=""'));
      assert.ok(h.bind().act('clear'));
      assert.ok(!render().includes('checked=""'));
      if (i===0) {
        h.bind().act('choose','preview-sky-0');
        h.bind().act('mark');
        assert.ok(render().includes('aria-pressed="true"'));
      }
      if (i<7) h.bind().act('next');
    }
    h.bind().act('review');
    const review = render();
    assert.match(review,/<ol class="challenge-review">/);
    assert.doesNotMatch(review,/type="radio"/);
    assert.equal(review.split(copy.empty[lang]).length-1,7);
    assert.ok(review.includes(lang === 'en' ? 'The Moon' : 'चंद्र'));
    assert.ok(review.includes(copy.marked[lang]));
    for (const card of cards) assert.ok(review.includes('aria-label="'+copy.revisit[lang]+' '+card.title[lang]+'"'));
    h.bind().act('revisit','preview-sky');
    assert.ok(render().includes('checked=""'));
  }
});

test('Card A callback cannot choose on B or after returning to A', () => {
  const h = host();
  h.bind().perform('enter');
  const old = h.bind();
  const choose = () => old.act('choose','preview-sky-0');
  for (const id of ['preview-light','preview-sky'] as const) {
    assert.ok(h.bind().act('go',id));
    const before = h.session.snapshot();
    assert.equal(choose(),false);
    assert.equal(h.session.snapshot(),before);
    assert.deepEqual(before.choices,{});
  }
});

test('equivalent values cannot revive option or revisit callbacks', () => {
  const h = host();
  h.bind().perform('enter');
  for (const cycle of [
    () => { h.bind().act('next'); h.bind().act('previous'); },
    () => { h.bind().act('review'); h.bind().act('edit'); },
    () => { h.bind().act('mark'); h.bind().act('mark'); },
    () => { h.bind().act('choose','preview-sky-1'); h.bind().act('clear'); },
    () => { h.bind().act('next'); h.bind().act('reset'); },
    () => { h.bind().perform('pause'); h.bind().perform('resume'); },
  ]) {
    const old = h.bind();
    cycle();
    assert.equal(old.act('choose','preview-sky-0'),false);
  }
  h.bind().act('choose','preview-sky-0');
  const selected = h.bind();
  h.bind().act('choose','preview-sky-1');
  h.bind().act('choose','preview-sky-0');
  assert.equal(selected.act('clear'),false);
  h.bind().act('review');
  const review = h.bind();
  h.bind().act('revisit','preview-sky');
  h.bind().act('review');
  assert.equal(review.act('revisit','preview-light'),false);
});

test('language, unmount and replacement revoke old edit and review callbacks', () => {
  const h = host(), other = host();
  h.bind().perform('enter');
  other.bind().perform('enter');
  h.bind().act('next');
  h.bind().act('choose','preview-light-0');
  h.bind().act('mark');
  for (const review of [false,true]) {
    if (review) h.bind().act('review');
    const draft = h.session.snapshot(), second = other.session.snapshot();
    const props = { ...h.props, lang:'mr' as const };
    const translated = renderToStaticMarkup(<FinalChallenge {...props}/>);
    assert.ok(translated.includes('सावल्या तयार करणे') && translated.includes('नंतर पाहण्यासाठी खूण केली आहे'));
    assert.ok(translated.includes(review ? 'माझ्या तात्पुरत्या निवडी' : 'कार्ड 2 / 8'));
    assert.doesNotMatch(translated,/Light Laboratory|Making shadows|Review later/);
    for (const binding of [challengePresentation(props),null,other.bind().committed.current]) {
      const old = h.bind();
      old.committed.current = binding;
      assert.equal(review ? old.act('revisit','preview-sky') : old.act('choose','preview-light-2'),false);
      assert.equal(h.session.snapshot(),draft);
      assert.equal(other.session.snapshot(),second);
    }
  }
  const last = h.bind();
  h.session.release();
  assert.equal(last.act('revisit','preview-sky'),false);
});

test('two populated instances have separate radio groups and independent choices', () => {
  const a = host(), b = host();
  a.bind().perform('enter');
  b.bind().perform('enter');
  a.bind().act('choose','preview-sky-0');
  b.bind().act('choose','preview-sky-1');
  const html = renderToStaticMarkup(<>{a.element}{b.element}</>);
  const names = [...html.matchAll(/type="radio" name="([^"]+)"/g)].map(m => m[1]);
  assert.equal(names.length,6);
  assert.equal(new Set(names).size,2);
  assert.equal(new Set(names.slice(0,3)).size,1);
  assert.equal(new Set(names.slice(3)).size,1);
  assert.equal(html.match(/checked=""/g)?.length,2);
  a.session.release();
  assert.equal(b.session.snapshot().choices['preview-sky'],'preview-sky-1');
});

test('Finish without choices and populated review Finish or Exit release the draft', () => {
  for (const end of ['empty','finish','exit']) {
    const h = host(), initial = h.session.snapshot();
    h.bind().perform('enter');
    if (end !== 'empty') {
      h.bind().act('choose','preview-sky-0');
      h.bind().act('mark');
      h.bind().act('review');
    }
    const old = h.bind();
    if (end === 'exit') old.exit();
    else old.perform('complete');
    assert.equal(h.session.owner.snapshot().phase,end === 'exit' ? 'disposed' : 'completed');
    assert.equal(h.exits(),end === 'exit' ? 1 : 0);
    assert.deepEqual(h.session.snapshot(),initial);
    assert.equal(old.act('mark'),false);
  }
});

test('binding replacement revokes interaction, Exit and Finish even with the same owner', () => {
  const h = host();
  h.bind().perform('enter');
  const old = h.bind();
  old.committed.current = h.bind().committed.current;
  assert.equal(old.act('choose','preview-sky-0'), false);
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
    assert.equal(old.act('choose','preview-sky-0'), false);
    h.session.release();
  });
}
