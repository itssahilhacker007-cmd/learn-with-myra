export const positions = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8]);
export const orbitRadius = 100;
export const diskRadius = 64;

// Earth at the origin, Sun to the right. Counterclockwise from +x,
// negating y for SVG. Angular steps say nothing about elapsed time.
export function moonGeometry(position: number) {
  if (!positions.includes(position)) throw new RangeError('Expected an orbital position from 1 to 8');
  const degrees = (position - 1) * 45;
  const angle = degrees * Math.PI / 180;
  const cosine = position === 3 || position === 7 ? 0 : Math.cos(angle);
  const x = orbitRadius * cosine;
  const y = position === 5 ? 0 : -orbitRadius * Math.sin(angle);
  const fraction = (1 - cosine) / 2;
  const side = position <= 5 ? 1 : 0;
  const r = diskRadius;
  // Top to bottom along the bright limb, back along the projected
  // half-ellipse. Its sweep reverses when the terminator crosses center.
  const width = Math.abs(cosine) * r;
  const edge = width === 0 ? 'L 0 -' + r
    : ['A', width, r, 0, 0, cosine > 0 ? 1 - side : side, 0, -r].join(' ');
  const path = position === 1 ? '' : ['M', 0, -r, 'A', r, r, 0, 0, side, 0, r, edge, 'Z'].join(' ');
  return Object.freeze({ degrees, x, y, fraction, path });
}
