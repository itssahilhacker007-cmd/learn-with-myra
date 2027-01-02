import { test } from 'node:test';
import assert from 'node:assert/strict';
import { destinations, destination, copy } from '../../src/student/missions/world/cosmicWorldContent';
import { openDemo } from '../../src/student/missions/world/cosmicWorldSession';

test('exact immutable bilingual catalogue with descriptive local metadata only', () => {
  assert.ok(Object.isFrozen(destinations));
  assert.deepEqual(destinations.map(d => d.id),['sky','light','solar','planets','moon','asteroids','satellite','classification','preview']);
  assert.deepEqual(destinations.map(d => d.title.en),['Night Sky Observatory','Light Laboratory','Solar System Builder',
    'Planet Exploration','Moon Mission','Asteroid Explorer','Satellite Station','Cosmic Classification','Final Challenge']);
  assert.deepEqual(destinations.map(d => d.title.mr),['रात्रीच्या आकाशाची वेधशाळा','प्रकाश प्रयोगशाळा','सूर्यमाला तयार करा',
    'ग्रहांचा शोध','चंद्र मोहीम','लघुग्रहांचा शोध','उपग्रह केंद्र','अंतराळातील वस्तूंचे वर्गीकरण','अंतिम आव्हान']);
  for (const item of destinations) {
    assert.equal(destination(item.id),item);
    assert.ok(Object.isFrozen(item));
    assert.deepEqual(Object.keys(item),['id','title','description']);
    for (const text of [item.title,item.description,...Object.values(copy)]) {
      assert.ok(Object.isFrozen(text));
      assert.match(text.en,/[A-Za-z]/);
      assert.match(text.mr,/[अ-ह]/);
    }
  }
  assert.match(destinations[8].description.en,/Ungraded preview/);
  assert.match(destinations[8].description.mr,/गुण न देणारे प्रात्यक्षिक/);
});

test('unsupported values never resolve a component', () => {
  for (const id of [0,undefined,null,'Sky','__proto__','constructor','../solar',['sky'],{toString(){throw Error();}}]) {
    assert.equal(destination(id),undefined);
    assert.throws(() => openDemo(id as never),RangeError);
  }
});
