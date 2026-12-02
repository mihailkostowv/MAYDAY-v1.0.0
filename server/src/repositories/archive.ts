import { ARCHIVE_START_YEAR, EVENT_KINDS, OUTCOMES, type ArchiveStats, type PointsPayload } from '@mayday/shared';
import type { Database } from '../db/database';
import { roundCoordinate } from '../lib/geo';

interface PointRow {
  id: number;
  lon: number;
  lat: number;
  year: number;
  kind: string;
  outcome: string;
  heading: number | null;
  title: string;
}

const kindIndex = new Map<string, number>(EVENT_KINDS.map((kind, index) => [kind, index]));
const outcomeIndex = new Map<string, number>(OUTCOMES.map((outcome, index) => [outcome, index]));

export async function getArchiveVersion(db: Database): Promise<string> {
  const result = await db.query<{ count: number; updated: Date | null }>(
    'SELECT count(*)::int AS count, max(updated_at) AS updated FROM events',
  );
  const row = result.rows[0];
  const updated = row?.updated ? row.updated.getTime().toString(36) : '0';
  return `${(row?.count ?? 0).toString(36)}-${updated}`;
}

export async function loadPoints(db: Database, version: string): Promise<PointsPayload> {
  const result = await db.query<PointRow>(`
    SELECT e.id,
      ST_X(e.geom::geometry) AS lon,
      ST_Y(e.geom::geometry) AS lat,
      extract(year FROM e.occurred_on)::int AS year,
      e.kind, e.outcome,
      e.heading_deg AS heading,
      e.title
    FROM events e
    WHERE e.geom IS NOT NULL
    ORDER BY e.id
  `);

  const count = result.rows.length;
  const payload: PointsPayload = {
    version,
    count,
    ids: new Array<number>(count),
    lon: new Array<number>(count),
    lat: new Array<number>(count),
    year: new Array<number>(count),
    kind: new Array<number>(count),
    outcome: new Array<number>(count),
    heading: new Array<number>(count),
    title: new Array<string>(count),
  };

  result.rows.forEach((row, index) => {
    payload.ids[index] = row.id;
    payload.lon[index] = roundCoordinate(row.lon);
    payload.lat[index] = roundCoordinate(row.lat);
    payload.year[index] = row.year;
    payload.kind[index] = kindIndex.get(row.kind) ?? EVENT_KINDS.length - 1;
    payload.outcome[index] = outcomeIndex.get(row.outcome) ?? OUTCOMES.length - 1;
    payload.heading[index] = row.heading === null ? -1 : Math.round(row.heading);
    payload.title[index] = row.title;
  });

  return payload;
}

export async function loadStats(db: Database, version: string): Promise<ArchiveStats> {
  const [totals, sources] = await Promise.all([
    db.query<{ total: number; mapped: number; year_min: number | null; year_max: number | null }>(`
      SELECT count(*)::int AS total,
        count(*) FILTER (WHERE geom IS NOT NULL)::int AS mapped,
        min(extract(year FROM occurred_on))::int AS year_min,
        max(extract(year FROM occurred_on))::int AS year_max
      FROM events
    `),
    db.query<{ code: string; name: string; count: number }>(`
      SELECT s.code, s.name, count(DISTINCT r.event_id)::int AS count
      FROM sources s
      JOIN source_records r ON r.source_id = s.id AND r.event_id IS NOT NULL
      GROUP BY s.id
      ORDER BY count DESC
    `),
  ]);

  const row = totals.rows[0];
  const total = row?.total ?? 0;
  const mapped = row?.mapped ?? 0;
  return {
    total,
    mapped,
    unmapped: total - mapped,
    yearMin: row?.year_min ?? ARCHIVE_START_YEAR,
    yearMax: row?.year_max ?? new Date().getUTCFullYear(),
    sources: sources.rows,
    version,
  };
}
