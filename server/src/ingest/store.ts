import { createHash } from 'node:crypto';
import type { Database } from '../db/database';
import type { MatchCandidate, MatchResult } from './dedupe/matcher';
import type { CanonicalEvent, ResolverRecord } from './dedupe/resolver';
import { matchWindowDays } from './normalize/date';
import type { NormalizedRecord } from './types';

export interface SourceRow {
  id: number;
  code: string;
  reliability: number;
}

export interface RunCounters {
  seen: number;
  inserted: number;
  updated: number;
  unchanged: number;
  skipped: number;
  merged: number;
  flagged: number;
}

const point = (lonParam: string, latParam: string) =>
  `CASE WHEN ${lonParam}::float8 IS NULL OR ${latParam}::float8 IS NULL THEN NULL
        ELSE ST_SetSRID(ST_MakePoint(${lonParam}::float8, ${latParam}::float8), 4326)::geography END`;

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(',')}}`;
}

export function recordChecksum(record: NormalizedRecord): string {
  return createHash('sha256').update(stableStringify(record)).digest('hex').slice(0, 32);
}

export async function getSource(db: Database, code: string): Promise<SourceRow> {
  const result = await db.query<SourceRow>('SELECT id, code, reliability FROM sources WHERE code = $1', [code]);
  const row = result.rows[0];
  if (!row) throw new Error(`Unknown source "${code}". Add it to the sources table first.`);
  return row;
}

export async function startRun(db: Database, sourceId: number, options: unknown): Promise<number> {
  const result = await db.query<{ id: number }>(
    'INSERT INTO ingest_runs (source_id, options) VALUES ($1, $2) RETURNING id',
    [sourceId, JSON.stringify(options)],
  );
  return result.rows[0]!.id;
}

export async function finishRun(
  db: Database,
  runId: number,
  counters: RunCounters,
  error: string | null,
): Promise<void> {
  await db.query(
    `UPDATE ingest_runs SET finished_at = now(), status = $2, seen = $3, inserted = $4, updated = $5,
       unchanged = $6, skipped = $7, merged = $8, flagged = $9, error = $10
     WHERE id = $1`,
    [
      runId,
      error ? 'failed' : 'succeeded',
      counters.seen,
      counters.inserted,
      counters.updated,
      counters.unchanged,
      counters.skipped,
      counters.merged,
      counters.flagged,
      error,
    ],
  );
}

export interface UpsertResult {
  recordId: number;
  eventId: number | null;
  inserted: boolean;
}

export async function upsertRecord(
  db: Database,
  sourceId: number,
  runId: number,
  record: NormalizedRecord,
): Promise<UpsertResult | null> {
  const checksum = recordChecksum(record);
  const result = await db.query<{ id: number; event_id: number | null; inserted: boolean }>(
    `
    INSERT INTO source_records (
      source_id, external_id, run_id, checksum, payload, title, title_quality, occurred_on, date_precision, kind,
      fatalities, injuries, occupants, registration, aircraft_type, aircraft_family, operator, flight_number,
      country_code, location_name, geom, coord_precision, heading_deg,
      origin_name, origin_code, origin_geom, destination_name, destination_code, destination_geom, summary, url
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20,
      ${point('$21', '$22')}, $23, $24, $25, $26, ${point('$27', '$28')}, $29, $30, ${point('$31', '$32')}, $33, $34
    )
    ON CONFLICT (source_id, external_id) DO UPDATE SET
      run_id = EXCLUDED.run_id, checksum = EXCLUDED.checksum, payload = EXCLUDED.payload, retrieved_at = now(),
      title = EXCLUDED.title, title_quality = EXCLUDED.title_quality, occurred_on = EXCLUDED.occurred_on,
      date_precision = EXCLUDED.date_precision, kind = EXCLUDED.kind, fatalities = EXCLUDED.fatalities,
      injuries = EXCLUDED.injuries, occupants = EXCLUDED.occupants, registration = EXCLUDED.registration,
      aircraft_type = EXCLUDED.aircraft_type, aircraft_family = EXCLUDED.aircraft_family,
      operator = EXCLUDED.operator, flight_number = EXCLUDED.flight_number, country_code = EXCLUDED.country_code,
      location_name = EXCLUDED.location_name, geom = EXCLUDED.geom, coord_precision = EXCLUDED.coord_precision,
      heading_deg = EXCLUDED.heading_deg, origin_name = EXCLUDED.origin_name, origin_code = EXCLUDED.origin_code,
      origin_geom = EXCLUDED.origin_geom, destination_name = EXCLUDED.destination_name,
      destination_code = EXCLUDED.destination_code, destination_geom = EXCLUDED.destination_geom,
      summary = EXCLUDED.summary, url = EXCLUDED.url
    WHERE source_records.checksum IS DISTINCT FROM EXCLUDED.checksum
    RETURNING id, event_id, (xmax = 0) AS inserted
    `,
    [
      sourceId,
      record.externalId,
      runId,
      checksum,
      JSON.stringify(record.payload ?? {}),
      record.title,
      record.titleQuality,
      record.occurredOn,
      record.datePrecision,
      record.kind,
      record.fatalities,
      record.injuries,
      record.occupants,
      record.registration,
      record.aircraftType,
      record.aircraftFamily,
      record.operator,
      record.flightNumber,
      record.countryCode,
      record.locationName,
      record.location?.lon ?? null,
      record.location?.lat ?? null,
      record.location?.precision ?? null,
      record.headingDeg,
      record.origin?.name ?? null,
      record.origin?.code ?? null,
      record.origin?.lon ?? null,
      record.origin?.lat ?? null,
      record.destination?.name ?? null,
      record.destination?.code ?? null,
      record.destination?.lon ?? null,
      record.destination?.lat ?? null,
      record.summary,
      record.url,
    ],
  );
  const row = result.rows[0];
  return row ? { recordId: row.id, eventId: row.event_id, inserted: row.inserted } : null;
}

interface CandidateRow {
  id: number;
  occurred_on: string;
  date_precision: MatchCandidate['datePrecision'];
  kind: MatchCandidate['kind'];
  lon: number | null;
  lat: number | null;
  country_code: string | null;
  registration: string | null;
  aircraft_family: string | null;
  operator: string | null;
  flight_number: string | null;
  fatalities: number | null;
}

/**
 * Retrieves plausible matches for a record: events inside the date window that are
 * either nearby, share the registration, or lack coordinates. Events that already hold
 * a record from the same source are excluded because each source is internally unique.
 *
 * The nearby events are materialised first and the same-source check runs per event
 * through the (event_id, source_id) index, so the cost stays constant as a source grows
 * instead of scanning every record the source already holds.
 */
export async function findCandidates(
  db: Database,
  sourceId: number,
  record: NormalizedRecord,
): Promise<MatchCandidate[]> {
  const window = matchWindowDays(record.datePrecision);
  const result = await db.query<CandidateRow>(
    `
    WITH nearby AS MATERIALIZED (
      SELECT e.id, e.occurred_on, e.date_precision, e.kind,
        ST_X(e.geom::geometry) AS lon, ST_Y(e.geom::geometry) AS lat,
        e.country_code, e.registration, e.aircraft_family, e.operator, e.flight_number, e.fatalities,
        abs(e.occurred_on - $2::date) AS gap
      FROM events e
      WHERE e.occurred_on BETWEEN $2::date - $3::int AND $2::date + $3::int
        AND (
          $4::float8 IS NULL OR e.geom IS NULL
          OR ST_DWithin(e.geom, ST_SetSRID(ST_MakePoint($4::float8, $5::float8), 4326)::geography, 400000)
          OR ($6::text IS NOT NULL AND e.registration_key = $6::text)
          OR ($7::text IS NOT NULL AND e.flight_number = $7::text)
        )
      ORDER BY gap, e.id
      LIMIT 160
    )
    SELECT n.*
    FROM nearby n
    LEFT JOIN LATERAL (
      SELECT 1 AS hit FROM source_records r WHERE r.event_id = n.id AND r.source_id = $1 LIMIT 1
    ) same ON true
    WHERE same.hit IS NULL
    ORDER BY n.gap, n.id
    LIMIT 40
    `,
    [
      sourceId,
      record.occurredOn,
      window,
      record.location?.lon ?? null,
      record.location?.lat ?? null,
      record.registration ? record.registration.toUpperCase().replace(/[^A-Z0-9]/g, '') : null,
      record.flightNumber,
    ],
  );
  return result.rows.map((row) => ({
    eventId: row.id,
    occurredOn: row.occurred_on,
    datePrecision: row.date_precision,
    kind: row.kind,
    lon: row.lon,
    lat: row.lat,
    countryCode: row.country_code?.trim() ?? null,
    registration: row.registration,
    aircraftFamily: row.aircraft_family,
    operator: row.operator,
    flightNumber: row.flight_number,
    fatalities: row.fatalities,
  }));
}

export async function createEventShell(db: Database, record: NormalizedRecord): Promise<number> {
  const result = await db.query<{ id: number }>(
    `INSERT INTO events (title, occurred_on, date_precision, kind, outcome)
     VALUES ($1, $2, $3, $4, 'unknown') RETURNING id`,
    [record.title ?? 'Untitled event', record.occurredOn, record.datePrecision, record.kind],
  );
  return result.rows[0]!.id;
}

export async function linkRecord(
  db: Database,
  recordId: number,
  eventId: number,
  action: 'created' | 'merged',
  match: MatchResult | null,
): Promise<void> {
  await db.query('UPDATE source_records SET event_id = $2, match_score = $3 WHERE id = $1', [
    recordId,
    eventId,
    match?.score ?? null,
  ]);
  await db.query('INSERT INTO merge_log (record_id, event_id, action, score, reasons) VALUES ($1, $2, $3, $4, $5)', [
    recordId,
    eventId,
    action,
    match?.score ?? null,
    JSON.stringify(match?.reasons ?? []),
  ]);
}

export async function flagForReview(
  db: Database,
  recordId: number,
  eventId: number,
  match: MatchResult,
): Promise<void> {
  await db.query(
    `INSERT INTO dedupe_reviews (record_id, event_id, score, reasons) VALUES ($1, $2, $3, $4)
     ON CONFLICT (record_id, event_id) DO UPDATE SET score = EXCLUDED.score, reasons = EXCLUDED.reasons`,
    [recordId, eventId, match.score, JSON.stringify(match.reasons)],
  );
}

interface ResolverRow {
  reliability: number;
  retrieved_at: Date;
  title: string | null;
  title_quality: 'curated' | 'generated';
  occurred_on: string;
  date_precision: ResolverRecord['datePrecision'];
  kind: ResolverRecord['kind'];
  fatalities: number | null;
  injuries: number | null;
  occupants: number | null;
  registration: string | null;
  aircraft_type: string | null;
  aircraft_family: string | null;
  operator: string | null;
  flight_number: string | null;
  country_code: string | null;
  location_name: string | null;
  lon: number | null;
  lat: number | null;
  coord_precision: ResolverRecord['coordPrecision'];
  heading_deg: number | null;
  origin_name: string | null;
  origin_code: string | null;
  origin_lon: number | null;
  origin_lat: number | null;
  destination_name: string | null;
  destination_code: string | null;
  destination_lon: number | null;
  destination_lat: number | null;
  summary: string | null;
  url: string | null;
}

export async function loadEventRecords(db: Database, eventId: number): Promise<ResolverRecord[]> {
  const result = await db.query<ResolverRow>(
    `
    SELECT s.reliability, r.retrieved_at, r.title, r.title_quality, r.occurred_on, r.date_precision, r.kind,
      r.fatalities, r.injuries, r.occupants, r.registration, r.aircraft_type, r.aircraft_family, r.operator,
      r.flight_number, r.country_code, r.location_name,
      ST_X(r.geom::geometry) AS lon, ST_Y(r.geom::geometry) AS lat, r.coord_precision, r.heading_deg,
      r.origin_name, r.origin_code, ST_X(r.origin_geom::geometry) AS origin_lon, ST_Y(r.origin_geom::geometry) AS origin_lat,
      r.destination_name, r.destination_code,
      ST_X(r.destination_geom::geometry) AS destination_lon, ST_Y(r.destination_geom::geometry) AS destination_lat,
      r.summary, r.url
    FROM source_records r
    JOIN sources s ON s.id = r.source_id
    WHERE r.event_id = $1
    `,
    [eventId],
  );
  return result.rows.map((row) => ({
    reliability: row.reliability,
    retrievedAt: row.retrieved_at,
    title: row.title,
    titleQuality: row.title_quality,
    occurredOn: row.occurred_on,
    datePrecision: row.date_precision,
    kind: row.kind,
    fatalities: row.fatalities,
    injuries: row.injuries,
    occupants: row.occupants,
    registration: row.registration,
    aircraftType: row.aircraft_type,
    aircraftFamily: row.aircraft_family,
    operator: row.operator,
    flightNumber: row.flight_number,
    countryCode: row.country_code?.trim() ?? null,
    locationName: row.location_name,
    lon: row.lon,
    lat: row.lat,
    coordPrecision: row.coord_precision,
    headingDeg: row.heading_deg,
    originName: row.origin_name,
    originCode: row.origin_code,
    originLon: row.origin_lon,
    originLat: row.origin_lat,
    destinationName: row.destination_name,
    destinationCode: row.destination_code,
    destinationLon: row.destination_lon,
    destinationLat: row.destination_lat,
    summary: row.summary,
    url: row.url,
  }));
}

export async function writeCanonical(db: Database, eventId: number, event: CanonicalEvent): Promise<void> {
  await db.query(
    `
    UPDATE events SET
      title = $2, occurred_on = $3, date_precision = $4, kind = $5, outcome = $6, fatalities = $7, injuries = $8,
      occupants = $9, registration = $10, aircraft_type = $11, aircraft_family = $12, operator = $13,
      flight_number = $14, country_code = $15, country_name = $16, location_name = $17,
      geom = ${point('$18', '$19')}, coord_precision = $20, heading_deg = $21, heading_basis = $22,
      origin_name = $23, origin_code = $24, origin_geom = ${point('$25', '$26')},
      destination_name = $27, destination_code = $28, destination_geom = ${point('$29', '$30')},
      route_basis = $31, route_source_url = $32, summary = $33, source_count = $34, confidence = $35,
      search_document = to_tsvector('simple', $36), updated_at = now()
    WHERE id = $1
    `,
    [
      eventId,
      event.title,
      event.occurredOn,
      event.datePrecision,
      event.kind,
      event.outcome,
      event.fatalities,
      event.injuries,
      event.occupants,
      event.registration,
      event.aircraftType,
      event.aircraftFamily,
      event.operator,
      event.flightNumber,
      event.countryCode,
      event.countryName,
      event.locationName,
      event.lon,
      event.lat,
      event.coordPrecision,
      event.headingDeg,
      event.headingBasis,
      event.originName,
      event.originCode,
      event.originLon,
      event.originLat,
      event.destinationName,
      event.destinationCode,
      event.destinationLon,
      event.destinationLat,
      event.routeBasis,
      event.routeSourceUrl,
      event.summary,
      event.sourceCount,
      event.confidence,
      event.searchText,
    ],
  );
}

export async function deleteOrphanEvents(db: Database): Promise<number> {
  const result = await db.query(
    'DELETE FROM events e WHERE NOT EXISTS (SELECT 1 FROM source_records r WHERE r.event_id = e.id)',
  );
  return result.rowCount ?? 0;
}
