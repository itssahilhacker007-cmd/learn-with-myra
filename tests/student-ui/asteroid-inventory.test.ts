import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asteroids, findAsteroid } from '../../src/student/missions/asteroids/asteroidInventory';
import { guidance, labels } from '../../src/student/missions/asteroids/asteroidContent';

test('exact immutable fictional inventory and strict identifier lookup', () => {
  assert.deepEqual(asteroids.map(a => a.id), ['asteroid-a','asteroid-b','asteroid-c','asteroid-d']);
  assert.ok(Object.isFrozen(asteroids));
  assert.equal(new Set(asteroids.map(a => a.outline)).size, 4);
  for (const a of asteroids) {
    assert.equal(findAsteroid(a.id), a);
    assert.ok(Object.isFrozen(a));
    for (const text of [a.name,a.surface,a.description,a.material,...Object.values(labels),...Object.values(guidance)]) {
      assert.ok(Object.isFrozen(text));
      assert.match(text.en, /[a-z]/);
      assert.match(text.mr, /[अ-ह]/);
    }
  }
  for (const id of [null, {}, ['asteroid-a'], 'asteroid-e', 'asteroid-A', 'constructor', 1]) {
    assert.equal(findAsteroid(id), undefined);
  }
});

test('both languages qualify the model and explain the science', () => {
  const cases: [keyof typeof labels, RegExp, RegExp][] = [
    ['goal', /fictional/, /काल्पनिक/],
    ['model', /not a live.*enlarged.*Distances.*counts.*farther apart.*elapsed time/, /थेट.*मोठ्या.*अंतरे.*संख्या.*दूरदूर.*वेळ/],
    ['location', /Mars and Jupiter.*empty space.*outside/, /मंगळ आणि गुरू.*मोकळी जागा.*बाहेर/],
    ['facts', /small bodies.*Sun.*rock.*metal.*irregular.*reflect sunlight/, /सूर्याभोवती.*छोटे.*खडक.*धातू.*अनियमित.*परावर्तित/],
    ['motion', /forward.*gravity.*inward.*oval.*tilted.*different times/, /पुढे.*गुरुत्वाकर्षण.*आत.*लंबवर्तुळाकार.*कललेल्या.*वेळ/],
    ['appearance', /craters.*Looks alone cannot/, /विवरे.*दिसण्यावरून.*नाही/],
    ['both', /orbit.*rock.*metal.*ice.*dust/, /सूर्याभोवती.*खडक.*धातू.*बर्फ.*धूळ/],
    ['activity', /gas.*dust.*cloud.*away from the Sun.*not always visible/, /वायू.*धूळ.*ढग.*सूर्याच्या विरुद्ध.*नेहमी दिसत नाहीत/],
    ['meteor', /streak of light.*atmosphere.*No star/, /वातावरणात.*प्रकाशरेषा.*तारा पडत नाही/],
  ];
  for (const [key,en,mr] of cases) {
    assert.match(labels[key].en,en);
    assert.match(labels[key].mr,mr);
  }
});
