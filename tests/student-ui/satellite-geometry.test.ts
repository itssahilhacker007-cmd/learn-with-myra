import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aboveHorizon, earthRadius, satelliteGeometry, station } from '../../src/student/missions/satellite/satelliteGeometry';

const d = 84.8528137424;
const reference = [
  [120, 0, 3600, true], [d, d, 1491.16882454, true],
  [0, 120, -3600, false], [-d, d, -8691.16882454, false],
  [-120, 0, -10800, false], [-d, -d, -8691.16882454, false],
  [0, -120, -3600, false], [d, -d, 1491.16882454, true],
] as const;
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-7, a + ' vs ' + b);

reference.forEach(([x, y, dot, clear], i) => test('orbital reference ' + (i + 1), () => {
  const point = satelliteGeometry(i + 1);
  assert.deepEqual(point, satelliteGeometry(i + 1));
  assert.equal(point.degrees, i * 45);
  near(point.x, x);
  near(point.y, y);
  near(point.svgY, -y);
  near(point.dot, dot);
  near(Math.hypot(point.x, point.y), 120);
  assert.ok(Math.hypot(point.x, point.y) > earthRadius);
  assert.equal(point.clear, clear);
  // Independently sample the station-to-satellite segment for Earth penetration.
  const distances = Array.from({ length: 101 }, (_, n) =>
    Math.hypot(60 + (point.x - 60) * n / 100, point.svgY * n / 100));
  assert.equal(Math.min(...distances) >= 60, clear);
}));

test('surface station and tangent tolerance', () => {
  assert.deepEqual(station, { x: 60, y: 0 });
  assert.equal(Math.hypot(station.x, station.y), earthRadius);
  for (const dot of [0, -1e-10, 1e-10]) assert.ok(aboveHorizon(dot));
  for (const dot of [-1e-8, NaN, Infinity, -Infinity]) assert.equal(aboveHorizon(dot), false);
});

test('invalid positions cannot create geometry', () => {
  for (const bad of [0, 9, -1, 1.5, NaN, Infinity, -Infinity, null, undefined, '1', true, Symbol(), [1], {}]) {
    assert.throws(() => satelliteGeometry(bad as number), RangeError);
  }
});
