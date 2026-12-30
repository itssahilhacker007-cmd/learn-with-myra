import { findAsteroid, type AsteroidId } from './asteroidInventory';

export const radii = Object.freeze({ mars: 85, inner: 115, outer: 170, jupiter: 210 });
export const steps = 8;
// Fixed SVG points chosen between possible target positions.
export const debris = Object.freeze([
  [142,-12], [154,-65], [126,-110], [78,-130], [28,-120], [-12,-142], [-65,-154], [-110,-126], [-130,-78], [-120,-28],
  [-142,12], [-154,65], [-126,110], [-78,130], [-28,120], [12,142], [65,154], [110,126], [130,78], [120,28],
].map(([x,y]) => Object.freeze({ x, y })));

function checkStep(step: number) {
  if (!Number.isInteger(step) || step < 1 || step > steps) throw new RangeError('Expected step 1 to 8');
}

export function adjacentStep(step: number, direction: 'next' | 'previous') {
  checkStep(step);
  if (direction === 'next') return step % steps + 1;
  if (direction === 'previous') return step === 1 ? steps : step - 1;
  throw new RangeError('Unknown direction');
}

// Sun at the origin. Step 1 uses the example offset. Advance counterclockwise
// from +x in mathematical coordinates, inverting y once for the SVG.
export function orbitPoint(id: AsteroidId, step: number) {
  const item = findAsteroid(id);
  if (!item) throw new RangeError('Unknown asteroid');
  checkStep(step);
  const degrees = (item.offset + (step - 1) * 45) % 360;
  const angle = degrees * Math.PI / 180;
  const x = degrees === 90 || degrees === 270 ? 0 : item.radius * Math.cos(angle);
  const y = degrees === 0 || degrees === 180 ? 0 : item.radius * Math.sin(angle);
  return Object.freeze({ degrees, x, y, svgY: y === 0 ? 0 : -y });
}
