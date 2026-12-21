export const positions = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8]);
export const earthRadius = 60;
export const orbitRadius = 120;
export const station = Object.freeze({ x: earthRadius, y: 0 });

// Dot product in squared SVG units. Treat roundoff at a tangent as clear.
// None of the eight sampled points is within 1,000 units of this boundary.
export function aboveHorizon(dot: number) {
  return Number.isFinite(dot) && dot >= -1e-9;
}

// Earth at (0,0), +x toward the station. Measure counterclockwise from +x.
// The only axis conversion is the final y inversion for SVG.
export function satelliteGeometry(position: number) {
  if (!positions.includes(position)) throw new RangeError('Expected an orbital position from 1 to 8');
  const degrees = (position - 1) * 45;
  const angle = degrees * Math.PI / 180;
  const x = position === 3 || position === 7 ? 0 : orbitRadius * Math.cos(angle);
  const y = position === 1 || position === 5 ? 0 : orbitRadius * Math.sin(angle);
  const dot = (x - station.x) * station.x + (y - station.y) * station.y;
  return Object.freeze({ degrees, x, y, svgY: y === 0 ? 0 : -y, dot, clear: aboveHorizon(dot) });
}
