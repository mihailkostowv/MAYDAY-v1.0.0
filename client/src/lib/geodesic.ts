export type Position = [number, number];

const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
const toDegrees = (radians: number) => (radians * 180) / Math.PI;

/**
 * Interpolates the great circle between two points. Longitudes are unwrapped so the
 * line stays continuous across the antimeridian.
 */
export function greatCircle(from: Position, to: Position, segments = 64): Position[] {
  const [lon1, lat1] = [toRadians(from[0]), toRadians(from[1])];
  const [lon2, lat2] = [toRadians(to[0]), toRadians(to[1])];
  const distance =
    2 *
    Math.asin(
      Math.sqrt(Math.sin((lat2 - lat1) / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin((lon2 - lon1) / 2) ** 2),
    );
  if (distance < 1e-9) return [from, to];

  const points: Position[] = [];
  let previousLon: number | null = null;
  for (let step = 0; step <= segments; step += 1) {
    const fraction = step / segments;
    const a = Math.sin((1 - fraction) * distance) / Math.sin(distance);
    const b = Math.sin(fraction * distance) / Math.sin(distance);
    const x = a * Math.cos(lat1) * Math.cos(lon1) + b * Math.cos(lat2) * Math.cos(lon2);
    const y = a * Math.cos(lat1) * Math.sin(lon1) + b * Math.cos(lat2) * Math.sin(lon2);
    const z = a * Math.sin(lat1) + b * Math.sin(lat2);
    let lon = toDegrees(Math.atan2(y, x));
    const lat = toDegrees(Math.atan2(z, Math.sqrt(x * x + y * y)));
    if (previousLon !== null) {
      while (lon - previousLon > 180) lon -= 360;
      while (lon - previousLon < -180) lon += 360;
    }
    previousLon = lon;
    points.push([lon, lat]);
  }
  return points;
}

export function boundsOf(points: Position[]): [Position, Position] {
  let west = Number.POSITIVE_INFINITY;
  let south = Number.POSITIVE_INFINITY;
  let east = Number.NEGATIVE_INFINITY;
  let north = Number.NEGATIVE_INFINITY;
  for (const [lon, lat] of points) {
    if (lon < west) west = lon;
    if (lon > east) east = lon;
    if (lat < south) south = lat;
    if (lat > north) north = lat;
  }
  return [
    [west, south],
    [east, north],
  ];
}
