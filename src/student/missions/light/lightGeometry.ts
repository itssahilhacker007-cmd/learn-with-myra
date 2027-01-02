// Coordinates in illustrative SVG units. Steps are numbered from the light.
export const bench = Object.freeze({
  source: 42, screen: 342, axis: 110, screenTop: 20, screenBottom: 200,
  objectHeight: 30, first: 1, last: 7, initial: 4,
} as const);

export function projection(position: number) {
  const { source, screen, axis, objectHeight, first, last } = bench;
  if (!Number.isInteger(position) || position < first || position > last) {
    throw new RangeError('Invalid experiment position');
  }
  const distance = 60 + (position - first) * 30;
  const shadowHeight = objectHeight * (screen - source) / distance;
  return Object.freeze({
    objectX: source + distance, objectTop: axis - objectHeight / 2, objectBottom: axis + objectHeight / 2,
    shadowTop: axis - shadowHeight / 2, shadowBottom: axis + shadowHeight / 2, shadowHeight,
  });
}
