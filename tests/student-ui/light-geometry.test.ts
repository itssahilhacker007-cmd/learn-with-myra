import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bench, projection } from '../../src/student/missions/light/lightGeometry';

test('the starting projection is centered and twice the object height', () => {
  assert.equal(bench.initial, 4);
  assert.deepEqual(projection(bench.initial), {
    objectX: 192, objectTop: 95, objectBottom: 125, shadowTop: 80, shadowBottom: 140, shadowHeight: 60,
  });
});

test('all seven positions obey similar triangles, stay on screen and shrink toward the screen', () => {
  const { source, screen, screenTop, screenBottom, axis, objectHeight } = bench;
  let lastX = source as number;
  let lastHeight = screenBottom - screenTop;
  for (let step = 1; step <= 7; step++) {
    const g = projection(step);
    assert.deepEqual(g, projection(step));
    assert.ok(Object.values(g).every(n => Number.isFinite(n) && n > 0));
    assert.ok(lastX < g.objectX && g.objectX < screen);
    assert.equal(g.objectBottom - g.objectTop, objectHeight);
    assert.equal(g.shadowHeight, objectHeight * (screen - source) / (g.objectX - source));
    assert.ok(g.shadowHeight < lastHeight);
    assert.ok(g.shadowTop >= screenTop && g.shadowBottom <= screenBottom);
    assert.equal(g.shadowTop + g.shadowBottom, 2 * axis);
    assert.ok(Math.abs(g.shadowBottom - g.shadowTop - g.shadowHeight) < 1e-10);
    lastX = g.objectX;
    lastHeight = g.shadowHeight;
  }
});

test('both projected rays intersect the corresponding object edges', () => {
  for (let step = bench.first as number; step <= bench.last; step++) {
    const g = projection(step);
    for (const [edge, end] of [[g.objectTop, g.shadowTop], [g.objectBottom, g.shadowBottom]]) {
      const y = bench.axis + (end - bench.axis) * (g.objectX - bench.source) / (bench.screen - bench.source);
      assert.ok(Math.abs(y - edge) < 1e-10);
    }
  }
});

test('invalid positions cannot enter the projection calculation', () => {
  for (const value of [0, -1, 8, 1.5, NaN, Infinity, -Infinity, '4', null, {}, undefined])
    assert.throws(() => projection(value as number), RangeError);
});
