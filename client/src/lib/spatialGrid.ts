/**
 * Uniform bucket grid over the Web Mercator square. Built once per dataset, it answers
 * "which events are near this point" in microseconds, so hover and click picking never
 * read pixels back from the GPU.
 */
export interface SpatialGrid {
  size: number;
  x: Float64Array;
  y: Float64Array;
  cellStart: Uint32Array;
  items: Uint32Array;
}

export function lonToMercatorX(lon: number): number {
  return (lon + 180) / 360;
}

export function latToMercatorY(lat: number): number {
  const clamped = Math.max(-85.051129, Math.min(85.051129, lat));
  const sin = Math.sin((clamped * Math.PI) / 180);
  return 0.5 - (0.25 * Math.log((1 + sin) / (1 - sin))) / Math.PI;
}

function cellOf(value: number, size: number): number {
  return Math.max(0, Math.min(size - 1, Math.floor(value * size)));
}

export function buildSpatialGrid(lon: ArrayLike<number>, lat: ArrayLike<number>, size = 512): SpatialGrid {
  const count = lon.length;
  const x = new Float64Array(count);
  const y = new Float64Array(count);
  const cellOfItem = new Uint32Array(count);
  const counts = new Uint32Array(size * size + 1);

  for (let i = 0; i < count; i += 1) {
    x[i] = lonToMercatorX(lon[i]!);
    y[i] = latToMercatorY(lat[i]!);
    const cell = cellOf(y[i]!, size) * size + cellOf(x[i]!, size);
    cellOfItem[i] = cell;
    counts[cell + 1]! += 1;
  }

  const cellStart = new Uint32Array(size * size + 1);
  for (let cell = 0; cell < size * size; cell += 1) cellStart[cell + 1] = cellStart[cell]! + counts[cell + 1]!;
  const cursor = cellStart.slice(0, size * size);
  const items = new Uint32Array(count);
  for (let i = 0; i < count; i += 1) items[cursor[cellOfItem[i]!]!++] = i;

  return { size, x, y, cellStart, items };
}

/**
 * Visits every item whose mercator position lies within `radius` of (cx, cy), wrapping
 * across the antimeridian. The visitor receives the item and its squared distance.
 */
export function queryRadius(
  grid: SpatialGrid,
  cx: number,
  cy: number,
  radius: number,
  visit: (item: number, distanceSquared: number) => void,
): void {
  const { size, x, y, cellStart, items } = grid;
  const span = Math.min(size, Math.ceil(radius * size) + 1);
  const columnCenter = Math.floor(cx * size);
  const rowMin = cellOf(cy - radius, size);
  const rowMax = cellOf(cy + radius, size);
  const radiusSquared = radius * radius;
  const columns = new Set<number>();
  for (let offset = -span; offset <= span; offset += 1) columns.add((((columnCenter + offset) % size) + size) % size);

  for (let row = rowMin; row <= rowMax; row += 1) {
    for (const column of columns) {
      const cell = row * size + column;
      for (let k = cellStart[cell]!; k < cellStart[cell + 1]!; k += 1) {
        const item = items[k]!;
        let dx = Math.abs(x[item]! - cx);
        if (dx > 0.5) dx = 1 - dx;
        const dy = y[item]! - cy;
        const distanceSquared = dx * dx + dy * dy;
        if (distanceSquared <= radiusSquared) visit(item, distanceSquared);
      }
    }
  }
}
