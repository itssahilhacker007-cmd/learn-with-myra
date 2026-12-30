import { findPlanet, type PlanetId } from './planetInventory';

// One 800 × 280 canvas. Each 400-unit half fits even Saturn's rings
// (outer radius 1.8 times the body radius). Never clamp the smaller disk.
export const maxDiameter = 200;
export function pairDiameters(first: PlanetId, second: PlanetId) {
  const a = findPlanet(first), b = findPlanet(second);
  if (!a || !b || a === b) throw new RangeError('Choose two distinct planets');
  const largest = Math.max(a.diameter, b.diameter);
  return Object.freeze([a.diameter / largest * maxDiameter, b.diameter / largest * maxDiameter] as const);
}
