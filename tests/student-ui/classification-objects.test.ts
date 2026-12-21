import { test } from 'node:test';
import assert from 'node:assert/strict';
import { objects, groups, findObject } from '../../src/student/missions/classification/classificationObjects';
import { labels, prompts, guidance } from '../../src/student/missions/classification/classificationContent';

test('seven unique objects, three neutral destinations and immutable prompts', () => {
  assert.deepEqual(objects.map(item => item.id), ['sun','earth','saturn','moon','satellite','asteroid','comet']);
  assert.deepEqual(groups, ['A','B','C']);
  assert.deepEqual(groups.map(key => labels[key].en), ['Group A','Group B','Group C']);
  assert.deepEqual(groups.map(key => labels[key].mr), ['गट अ','गट ब','गट क']);
  assert.deepEqual(prompts, ['question','guide','example','another','reflect']);
  assert.ok([objects, groups, labels, prompts, guidance, ...Object.values(guidance), ...Object.values(labels)].every(Object.isFrozen));
});

test('only presentation fields, immutable nested content, exact identifier lookup', () => {
  for (const item of objects) {
    assert.equal(findObject(item.id), item);
    assert.ok(Object.isFrozen(item));
    assert.deepEqual(Object.keys(item).sort(), ['description','id','name']);
    for (const pair of [item.name, item.description]) {
      assert.ok(Object.isFrozen(pair));
      assert.deepEqual(Object.keys(pair), ['en','mr']);
      assert.match(pair.en, /[a-z]/);
      assert.match(pair.mr, /[अ-ह]/);
    }
  }
  for (const bad of ['__proto__', 'mars', 'Sun', ['sun'], null, 1, { toString: () => 'sun' }]) {
    assert.equal(findObject(bad), undefined);
  }
});

const facts = [
  ['sun', /Sun is a star.*own light.*releases energy/, /सूर्य हा तारा.*स्वतःचा प्रकाश.*ऊर्जा बाहेर सोडतो/],
  ['earth', /Earth is a planet.*travels around the Sun/, /पृथ्वी हा सूर्याभोवती फिरणारा ग्रह/],
  ['saturn', /Saturn is a planet.*around the Sun.*rings stand out.*Other planets have rings/, /शनी हा सूर्याभोवती फिरणारा ग्रह.*कडी ठळक.*इतर काही ग्रहांनाही कडी/],
  ['moon', /Earth’s natural satellite.*around Earth.*sunlight reflects off its surface.*eyes/, /पृथ्वीचा नैसर्गिक उपग्रह.*पृथ्वीभोवती फिरतो.*सूर्याचा प्रकाश चंद्राच्या पृष्ठभागावरून परावर्तित.*डोळ्यांपर्यंत.*चंद्र दिसतो/],
  ['satellite', /People make artificial satellites.*orbit around Earth or another body.*different jobs/, /माणसे कृत्रिम उपग्रह बनवून पृथ्वीभोवती किंवा दुसऱ्या खगोलीय वस्तूभोवती कक्षेत.*वेगवेगळी कामे/],
  ['asteroid', /small rocky or metallic body orbiting the Sun.*Many asteroids.*main asteroid belt between Mars and Jupiter/, /सूर्याभोवती फिरणारा खडक किंवा धातूपासून.*छोटा.*अनेक लघुग्रह मंगळ आणि गुरू.*मुख्य लघुग्रह पट्ट्यात/],
  ['comet', /ice, dust and rock.*Near the Sun.*gas and dust.*may form a glowing cloud and tails.*usually point away from the Sun/, /बर्फ, धूळ आणि खडक.*सूर्याजवळ.*वायू आणि धुळीमुळे चमकणारा ढग आणि शेपट्या तयार होऊ शकतात.*सहसा सूर्याच्या विरुद्ध दिशेला/],
] as const;
for (const [id, en, mr] of facts) test(id + ' bilingual scientific explanation', () => {
  const item = findObject(id)!;
  assert.match(item.description.en, en);
  assert.match(item.description.mr, mr);
});
