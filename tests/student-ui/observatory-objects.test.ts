import { test } from 'node:test';
import assert from 'node:assert/strict';
import { targets, pattern, connections, findTarget } from '../../src/student/missions/observatory/observatoryObjects';
import { prompts, guidance, labels } from '../../src/student/missions/observatory/observatoryContent';

test('five exact identifiers and frozen bilingual presentation inventory', () => {
  assert.deepEqual(targets.map(item => item.id), ['star','moon','venus','dipper','meteor']);
  assert.ok([targets, prompts, guidance, labels, ...Object.values(labels), ...Object.values(guidance)].every(Object.isFrozen));
  for (const target of targets) {
    assert.equal(findTarget(target.id), target);
    assert.ok(Object.isFrozen(target));
    assert.deepEqual(Object.keys(target), ['id','name','appearance','explanation']);
    for (const content of [target.name,target.appearance,target.explanation]) {
      assert.ok(Object.isFrozen(content));
      assert.match(content.en, /[a-z]/);
      assert.match(content.mr, /[अ-ह]/);
    }
  }
  for (const bad of ['__proto__','sun',null,1,['star'],{ toString: () => 'moon' }]) assert.equal(findTarget(bad),undefined);
});

const facts = [
  ['star', /twinkle.*changing atmosphere.*own light.*Sun is the nearest star to Earth.*tiny because they are very far away/,
    /बदलत्या वातावरणातून.*लुकलुकताना.*स्वतःचा प्रकाश.*सूर्य हा पृथ्वीच्या सर्वात जवळचा तारा.*खूप दूर असल्यामुळे लहान/],
  ['moon', /lit up changes.*travels around Earth.*natural satellite.*sunlight reflects off its surface.*eyes/,
    /पृथ्वीभोवती फिरताना.*उजळ भाग बदलतो.*नैसर्गिक उपग्रह.*सूर्याचा प्रकाश चंद्राच्या पृष्ठभागावरून परावर्तित.*डोळ्यांपर्यंत/],
  ['venus', /Depending on its position.*after sunset or before sunrise.*planet that travels around the Sun.*reflects sunlight/,
    /स्थानानुसार.*सूर्यास्तानंतर किंवा सूर्योदयापूर्वी.*सूर्याभोवती फिरणारा ग्रह.*सूर्यप्रकाश परावर्तित/],
  ['dipper', /guide lines.*do not physically join.*Big Dipper.*Saptarshi.*seven prominent stars.*larger Ursa Major constellation.*far apart in space/,
    /आकार ओळखण्यासाठी रेषा.*प्रत्यक्षात ताऱ्यांना जोडत नाहीत.*सप्तर्षी.*बिग डिपर.*अर्सा मेजर.*सात ठळक ताऱ्यांचा.*अंतराळात खूप दूर/],
  ['meteor', /brief flash.*does not stay.*brief streak of light.*space enters Earth’s atmosphere.*surrounding gas and the material glow.*No star is falling/,
    /क्षणभर.*कायम राहत नाही.*प्रकाशरेषा.*अंतराळातील पदार्थ पृथ्वीच्या वातावरणात.*पदार्थ आणि भोवतालचा वायू चमकतात.*तारा पडत नाही/],
] as const;
for (const [id,en,mr] of facts) test(id + ' science in both languages', () => {
  const target = findTarget(id)!;
  assert.match(target.appearance.en + ' ' + target.explanation.en,en);
  assert.match(target.appearance.mr + ' ' + target.explanation.mr,mr);
});

test('seven distinct schematic stars and three handle plus four bowl connections', () => {
  assert.deepEqual(pattern.map(({x,y}) => [x,y]), [[201,103],[251,88],[298,102],[342,132],[449,112],[429,181],[359,190]]);
  assert.deepEqual(connections, [[0,1],[1,2],[2,3],[3,4],[4,5],[5,6],[6,3]]);
  assert.ok([pattern, connections, ...pattern, ...connections].every(Object.isFrozen));
  assert.ok(pattern.every(({x,y}) => x > 0 && x < 680 && y > 0 && y < 390));
});
