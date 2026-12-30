import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moonGeometry } from '../../src/student/missions/moon/moonGeometry';
import { reading } from '../../src/student/missions/moon/moonContent';

const names = ['New Moon', 'Waxing Crescent', 'First Quarter', 'Waxing Gibbous',
  'Full Moon', 'Waning Gibbous', 'Last Quarter', 'Waning Crescent'];
const fractions = [0, .14644661, .5, .85355339, 1, .85355339, .5, .14644661];
const d = 70.71067812;
const coordinates = [[100, 0], [d, -d], [0, -100], [-d, -d], [-100, 0], [-d, d], [0, 100], [d, d]];
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-7, a + ' vs ' + b);

names.forEach((name, i) => test(name + ' — orbit, illumination and projected limb', () => {
  const point = moonGeometry(i + 1);
  assert.deepEqual(point, moonGeometry(i + 1));
  assert.equal(point.degrees, i * 45);
  assert.equal(reading(i + 1, 'en').phase, name);
  near(point.x, coordinates[i][0]);
  near(point.y, coordinates[i][1]);
  near(Math.hypot(point.x, point.y), 100);
  near(point.fraction, fractions[i]);
  const opposite = moonGeometry((i + 4) % 8 + 1);
  near(opposite.x + point.x, 0);
  near(opposite.y + point.y, 0);
  near(opposite.fraction + point.fraction, 1);
  if (!i) return assert.equal(point.path, '');
  const parts = point.path.split(' ');
  assert.deepEqual(parts.slice(0, 11), ['M','0','-64','A','64','64','0','0', i <= 4 ? '1' : '0','0','64']);
  if (i === 2 || i === 6) return assert.deepEqual(parts.slice(11), ['L','0','-64','Z']);
  const width = Number(parts[12]);
  near(width, i === 4 ? 64 : 45.254833996);
  assert.equal(parts[11], 'A');
  const sweep = [0, 0, 0, 1, 1, 0, 0, 1][i];
  assert.deepEqual(parts.slice(13), ['64','0','0',String(sweep),'0','-64','Z']);
  // Half disk plus or minus half an ellipse, using the actual arc flags.
  near(.5 + (parts[8] === parts[16] ? 1 : -1) * width / 128, fractions[i]);
}));

test('rejects unsupported positions without coercion', () => {
  for (const bad of [0, -1, 9, 2.1, Infinity, -Infinity, NaN, '2', true, {}, [1], null, undefined, Symbol()]) {
    assert.throws(() => moonGeometry(bad as number), RangeError);
    assert.throws(() => reading(bad as number, 'mr'), RangeError);
  }
});
