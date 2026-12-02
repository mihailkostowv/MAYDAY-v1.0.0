import { EVENT_KINDS, OUTCOMES, type EventKind, type Outcome, type PointsPayload } from '@mayday/shared';

/** Typed-array view of every mapped event, built once and shared by the map and the filters. */
export interface PointsIndex {
  version: string;
  count: number;
  ids: Int32Array;
  lon: Float32Array;
  lat: Float32Array;
  year: Uint16Array;
  kind: Uint8Array;
  outcome: Uint8Array;
  heading: Int16Array;
  titles: string[];
  positionById: Map<number, number>;
  minYear: number;
  maxYear: number;
}

export function buildPointsIndex(payload: PointsPayload): PointsIndex {
  const count = payload.count;
  const positionById = new Map<number, number>();
  let minYear = Number.POSITIVE_INFINITY;
  let maxYear = Number.NEGATIVE_INFINITY;
  const year = Uint16Array.from(payload.year);
  for (let index = 0; index < count; index += 1) {
    positionById.set(payload.ids[index]!, index);
    const value = year[index]!;
    if (value < minYear) minYear = value;
    if (value > maxYear) maxYear = value;
  }
  return {
    version: payload.version,
    count,
    ids: Int32Array.from(payload.ids),
    lon: Float32Array.from(payload.lon),
    lat: Float32Array.from(payload.lat),
    year,
    kind: Uint8Array.from(payload.kind),
    outcome: Uint8Array.from(payload.outcome),
    heading: Int16Array.from(payload.heading),
    titles: payload.title,
    positionById,
    minYear: count > 0 ? minYear : 0,
    maxYear: count > 0 ? maxYear : 0,
  };
}

export interface PointFilter {
  kinds: readonly EventKind[];
  outcome: Outcome | null;
  yearFrom: number;
  yearTo: number;
  allowedIds: ReadonlySet<number> | null;
}

export interface FilteredPoints {
  positions: Uint32Array;
  /** Per-year counts that honour every filter except the year range, for the timeline histogram. */
  histogram: Map<number, number>;
}

export function filterPoints(index: PointsIndex, filter: PointFilter): FilteredPoints {
  const kindMask = new Uint8Array(EVENT_KINDS.length);
  const allKinds = filter.kinds.length === 0;
  for (const kind of filter.kinds) kindMask[EVENT_KINDS.indexOf(kind)] = 1;
  const outcomeCode = filter.outcome === null ? -1 : OUTCOMES.indexOf(filter.outcome);

  const positions = new Uint32Array(index.count);
  const histogram = new Map<number, number>();
  let length = 0;

  for (let position = 0; position < index.count; position += 1) {
    if (!allKinds && kindMask[index.kind[position]!] === 0) continue;
    if (outcomeCode !== -1 && index.outcome[position] !== outcomeCode) continue;
    if (filter.allowedIds && !filter.allowedIds.has(index.ids[position]!)) continue;
    const year = index.year[position]!;
    histogram.set(year, (histogram.get(year) ?? 0) + 1);
    if (year < filter.yearFrom || year > filter.yearTo) continue;
    positions[length] = position;
    length += 1;
  }

  return { positions: positions.slice(0, length), histogram };
}

export function pointById(index: PointsIndex, id: number) {
  const position = index.positionById.get(id);
  if (position === undefined) return null;
  const heading = index.heading[position]!;
  return {
    id,
    lon: index.lon[position]!,
    lat: index.lat[position]!,
    heading: heading < 0 ? null : heading,
    title: index.titles[position]!,
    year: index.year[position]!,
    kind: EVENT_KINDS[index.kind[position]!] ?? 'other',
    outcome: OUTCOMES[index.outcome[position]!] ?? 'unknown',
  };
}

export type IndexedPoint = NonNullable<ReturnType<typeof pointById>>;
