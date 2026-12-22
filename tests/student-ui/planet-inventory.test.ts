import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planets, types, findPlanet } from '../../src/student/missions/planets/planetInventory';
import { prompts, guidance, labels } from '../../src/student/missions/planets/planetContent';

test('exact eight planets in increasing order, type and approximate diameter', () => {
  assert.deepEqual(planets.map(p => [p.id,p.order,p.type,p.diameter,p.name.en,p.name.mr]), [
    ['mercury',1,'rocky',.383,'Mercury','बुध'], ['venus',2,'rocky',.950,'Venus','शुक्र'],
    ['earth',3,'rocky',1,'Earth','पृथ्वी'], ['mars',4,'rocky',.532,'Mars','मंगळ'],
    ['jupiter',5,'gas',10.97,'Jupiter','गुरू'], ['saturn',6,'gas',9.14,'Saturn','शनी'],
    ['uranus',7,'ice',3.98,'Uranus','युरेनस'], ['neptune',8,'ice',3.86,'Neptune','नेपच्यून'],
  ]);
});

test('immutable local records, guidance and exact identifier lookup', () => {
  assert.ok([planets,types,prompts,guidance,labels,...Object.values(types),...Object.values(guidance),
    ...Object.values(labels)].every(Object.isFrozen));
  for (const p of planets) {
    assert.equal(findPlanet(p.id),p);
    assert.deepEqual(Object.keys(p),['id','order','type','diameter','name','description','feature']);
    assert.ok([p,p.name,p.description,p.feature].every(Object.isFrozen));
  }
  for (const id of ['sun','pluto','Earth','__proto__',1,null,['earth'],{ toString: () => 'earth' }]) {
    assert.equal(findPlanet(id),undefined);
  }
});

const facts = [
  ['mercury', /closest planet.*Sun.*smallest of the eight.*rocky surface/, /सर्वात जवळचा.*आठ ग्रहांपैकी सर्वात लहान.*खडकाळ पृष्ठभाग/],
  ['venus', /second.*thick atmosphere traps heat.*surface.*hottest.*reflects sunlight/, /दुसरा.*दाट वातावरण उष्णता अडवते.*पृष्ठभागाचे तापमान सर्वात जास्त.*सूर्यप्रकाश परावर्तित/],
  ['earth', /third.*plenty of liquid water on its surface.*only planet currently known to support life/, /तिसरा.*पृष्ठभागावर भरपूर पाणी द्रवरूपात.*आजवर केवळ पृथ्वीवरच जीवसृष्टी/],
  ['mars', /rocky planet.*fourth.*Iron oxides.*surface.*reddish/, /चौथा.*खडकाळ.*पृष्ठभागावरील लोहाच्या ऑक्साइडांमुळे.*लालसर/],
  ['jupiter', /fifth.*gas giant.*largest planet in the Solar System.*cloud bands.*large storms/, /पाचवा.*वायुरूप महाग्रह.*सूर्यमालेतील सर्वात मोठा.*ढगांचे रुंद पट्टे.*मोठी वादळे/],
  ['saturn', /sixth.*gas giant.*prominent rings.*particles of ice and other materials.*Other planets have rings/, /सहावा.*वायुरूप महाग्रह.*ठळक कडी.*बर्फाच्या आणि इतर पदार्थांच्या कणांनी.*इतर काही ग्रहांनाही कडी/],
  ['uranus', /seventh.*ice giant.*axis is tilted.*spin on its side/, /सातवा.*हिम महाग्रह.*अक्ष इतका कललेला.*कुशीवर.*स्वतःभोवती/],
  ['neptune', /eighth and farthest.*ice giant.*Powerful winds.*atmosphere/, /आठवा.*सर्वात दूरचा.*हिम महाग्रह.*वातावरणात जोरदार वारे/],
] as const;
for (const [id,en,mr] of facts) test(id + ' bilingual science', () => {
  const p = findPlanet(id)!;
  assert.match(p.description.en + ' ' + p.feature.en,en);
  assert.match(p.description.mr + ' ' + p.feature.mr,mr);
});
