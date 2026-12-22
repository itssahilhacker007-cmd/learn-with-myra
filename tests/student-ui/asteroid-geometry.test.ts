import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asteroids } from '../../src/student/missions/asteroids/asteroidInventory';
import { adjacentStep, debris, orbitPoint, radii, steps } from '../../src/student/missions/asteroids/asteroidGeometry';

// Fixed Sun-relative SVG centres, rounded to six decimals.
const centres = [
  [[120,0],[84.852814,-84.852814],[0,-120],[-84.852814,-84.852814],[-120,0],[-84.852814,84.852814],[0,120],[84.852814,84.852814]],
  [[-41.717294,-128.39263],[-120.285881,-61.288717],[-128.39263,41.717294],[-61.288717,120.285881],[41.717294,128.39263],[120.285881,61.288717],[128.39263,-41.717294],[61.288717,-120.285881]],
  [[-121.352549,88.167788],[-23.46517,148.153251],[88.167788,121.352549],[148.153251,23.46517],[121.352549,-88.167788],[23.46517,-148.153251],[-88.167788,-121.352549],[-148.153251,-23.46517]],
  [[133.487804,96.984567],[162.968576,-25.811687],[96.984567,-133.487804],[-25.811687,-162.968576],[-133.487804,-96.984567],[-162.968576,25.811687],[-96.984567,133.487804],[25.811687,162.968576]],
];
const near = (a: number,b: number) => assert.ok(Math.abs(a-b) < 1e-6, a + ' versus ' + b);

test('four offsets and eight independently tabulated positions each', () => {
  assert.deepEqual(radii,{mars:85,inner:115,outer:170,jupiter:210});
  assert.equal(steps,8);
  asteroids.forEach(({id,radius,offset}, i) => {
    assert.equal(offset,[0,108,216,324][i]);
    assert.equal(radius,[120,135,150,165][i]);
    assert.ok(radius > radii.inner && radius < radii.outer);
    let step = 1;
    for (const [x,y] of centres[i]) {
      const p = orbitPoint(id,step);
      assert.deepEqual(p,orbitPoint(id,step));
      assert.ok(Object.values(p).every(Number.isFinite));
      near(p.x,x); near(p.svgY,y); near(p.y,-y);
      near(Math.hypot(p.x,p.y),radius);
      assert.equal(p.degrees,(offset+45*(step-1))%360);
      const next = adjacentStep(step,'next');
      assert.equal(adjacentStep(next,'previous'),step);
      step = next;
    }
    assert.equal(step,1);
    assert.deepEqual(orbitPoint(id,step),orbitPoint(id,1));
  });
});

test('sparse fixed points and independent targets clear both planet markers', () => {
  assert.equal(debris.length,20);
  assert.equal(new Set(debris.map(p => p.x + ',' + p.y)).size,20);
  const points = centres.flat();
  for (const {x,y} of debris) {
    assert.ok(Math.hypot(x,y) >= 115 && Math.hypot(x,y) <= 170);
    for (const [u,v] of points) assert.ok(Math.hypot(x-u,y-v) > 18);
  }
  for (const [x,y] of [...points,...debris.map(p => [p.x,p.y])]) {
    assert.ok(Math.hypot(x+85,y)>29 && Math.hypot(x,y+210)>36);
  }
  for (const [x,y] of points) for (const [u,v] of points) {
    if (x !== u || y !== v) assert.ok(Math.hypot(x-u,y-v)>33);
  }
});

test('malformed steps, ids and directions are rejected', () => {
  for (const value of [0,9,-1,1.5,Infinity,NaN,'1',null,{}]) {
    assert.throws(() => orbitPoint('asteroid-a',value as number),RangeError);
    assert.throws(() => adjacentStep(value as number,'next'),RangeError);
  }
  assert.throws(() => orbitPoint('missing' as never,1),RangeError);
  assert.throws(() => adjacentStep(1,'other' as never),RangeError);
});
