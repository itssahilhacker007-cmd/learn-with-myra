import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pairDiameters } from '../../src/student/missions/planets/planetGeometry';
import type { PlanetId } from '../../src/student/missions/planets/planetInventory';

const reference = [
  ['mercury',.383],['venus',.95],['earth',1],['mars',.532],
  ['jupiter',10.97],['saturn',9.14],['uranus',3.98],['neptune',3.86],
] as const;
const near = (a: number,b: number) => assert.ok(Math.abs(a-b)<1e-9, a + ' vs ' + b);

test('28 unordered pairs use a single linear scale and reverse exactly', () => {
  let pairs = 0;
  for (const [i,[a,da]] of reference.entries()) {
    for (const [b,db] of reference.slice(i+1)) {
      const [x,y] = pairDiameters(a,b);
      assert.ok([x,y].every(size => Number.isFinite(size) && size > 0 && size <= 200));
      assert.equal(Math.max(x,y),200);
      assert.equal(x < y,da < db);
      near(x * db,y * da);
      assert.deepEqual(pairDiameters(b,a),[y,x]);
      pairs++;
    }
  }
  assert.equal(pairs,28);
});

test('extremes, similar sizes, Earth reference and Saturn body only', () => {
  near(pairDiameters('mercury','jupiter')[0],76.6/10.97);
  assert.deepEqual(pairDiameters('earth','venus'),[200,190]);
  near(pairDiameters('uranus','neptune')[1],772/3.98);
  near(pairDiameters('earth','saturn')[0],200/9.14);
  near(pairDiameters('jupiter','saturn')[1],1828/10.97);
});

test('unknown, duplicate and malformed planet pairs rejected', () => {
  for (const bad of ['earth','pluto','sun','Earth',null,undefined,NaN,Infinity,{},['venus'],Symbol()]) {
    assert.throws(() => pairDiameters('earth',bad as PlanetId),RangeError);
    assert.throws(() => pairDiameters(bad as PlanetId,'earth'),RangeError);
  }
});
