import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cards } from '../../src/student/missions/challenge/challengeExamples';
import { copy } from '../../src/student/missions/challenge/challengeContent';

test('eight descriptive topics in order, with distinct local choices and no assessment metadata', () => {
  assert.deepEqual(cards.map(c => c.title.en), ['Night Sky Observatory','Light Laboratory','Solar System Builder',
    'Planet Exploration','Moon Mission','Asteroid Explorer','Satellite Station','Cosmic Classification']);
  assert.deepEqual(cards.map(c => c.title.mr), ['रात्रीच्या आकाशाची वेधशाळा','प्रकाश प्रयोगशाळा','सूर्यमाला तयार करा',
    'ग्रहांचा शोध','चंद्र मोहीम','लघुग्रहांचा शोध','उपग्रह केंद्र','अंतराळातील वस्तूंचे वर्गीकरण']);
  assert.ok(Object.isFrozen(cards));
  assert.equal(new Set(cards.map(c => c.id)).size,8);
  assert.equal(new Set(cards.flatMap(c => c.options.map(o => o.id))).size,24);
  for (const card of cards) {
    assert.ok(Object.isFrozen(card) && Object.isFrozen(card.options));
    assert.deepEqual(Object.keys(card).sort(),['id','options','prompt','title']);
    assert.match(card.id,/^preview-[a-z]+$/);
    assert.equal(card.options.length,3);
    for (const [i,option] of card.options.entries()) {
      assert.deepEqual(Object.keys(option).sort(),['id','label']);
      assert.equal(option.id,card.id+'-'+i);
      assert.ok(Object.isFrozen(option));
    }
    for (const text of [card.title, card.prompt, ...card.options.map(o => o.label)]) {
      assert.ok(Object.isFrozen(text));
      assert.deepEqual(Object.keys(text),['en','mr']);
      assert.match(text.en,/[a-z]/);
      assert.match(text.mr,/[अ-ह]/);
      assert.doesNotMatch(text.mr,/[a-z]/i);
    }
  }
});

test('independent bilingual examples and explicit temporary preview wording', () => {
  assert.equal(copy.notice.en,'This is a practice preview. Your choices are not graded or saved.');
  assert.match(copy.notice.mr,/सरावाचे प्रात्यक्षिक.*गुण दिले जाणार नाहीत.*जतन केल्या जाणार नाहीत/);
  assert.deepEqual(cards.map(c => c.options[0].label.en),['The Moon','Making shadows','The Sun','Mars',
    'A thin crescent','Its shape','Watching weather','Stars and planets']);
  assert.deepEqual(cards.map(c => c.options[0].label.mr),['चंद्र','सावल्या तयार करणे','सूर्य','मंगळ',
    'कोर','त्याचा आकार','हवामानाचे निरीक्षण','तारे आणि ग्रह']);
  for (const c of cards) {
    assert.match(c.prompt.en,/would you like|interests you/);
    assert.match(c.prompt.mr,/आवडेल|आवडते/);
  }
});
