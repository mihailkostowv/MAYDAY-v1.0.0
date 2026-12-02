import type { Database } from '../../db/database';
import { MERGE_THRESHOLD, REVIEW_THRESHOLD, scoreMatch, type MatchCandidate } from './matcher';
import { resolveEvents } from './resolve';

export interface CrossReferenceOptions {
  /** Only consider pairs where at least one event changed after this instant. */
  touchedSince?: Date;
  radiusKm?: number;
  signal?: AbortSignal;
}

export interface CrossReferenceResult {
  pairs: number;
  merged: number;
  flagged: number;
}

interface PairRow {
  a: number;
  b: number;
}

interface EventMatchRow {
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
  reliability: number;
}

const TOUCHED_SQL = `
  SELECT id FROM events
  WHERE $1::timestamptz IS NULL OR updated_at >= $1::timestamptz
  ORDER BY id
`;

const PAIR_SQL = `
  SELECT DISTINCT LEAST(t.id, e.id) AS a, GREATEST(t.id, e.id) AS b
  FROM events t
  JOIN events e
    ON e.id <> t.id
   AND e.occurred_on BETWEEN t.occurred_on - 2 AND t.occurred_on + 2
   AND (
        (t.registration_key IS NOT NULL AND t.registration_key = e.registration_key)
     OR (t.flight_number IS NOT NULL AND t.flight_number = e.flight_number)
     OR (t.geom IS NOT NULL AND e.geom IS NOT NULL AND ST_DWithin(t.geom, e.geom, $1::float8))
   )
  WHERE t.id = ANY($2::bigint[])
    AND NOT EXISTS (
      SELECT 1
      FROM source_records ra
      JOIN source_records rb ON rb.source_id = ra.source_id
      WHERE ra.event_id = t.id AND rb.event_id = e.id
    )
`;

const PAIR_BATCH = 2000;

/** Finds candidate pairs in batches of touched events so no single query needs a large sort. */
async function findPairs(db: Database, radiusMeters: number, touchedSince: Date | null): Promise<PairRow[]> {
  const touched = (await db.query<{ id: number }>(TOUCHED_SQL, [touchedSince])).rows.map((row) => row.id);
  const seen = new Set<string>();
  const pairs: PairRow[] = [];
  for (let offset = 0; offset < touched.length; offset += PAIR_BATCH) {
    const batch = touched.slice(offset, offset + PAIR_BATCH);
    for (const pair of (await db.query<PairRow>(PAIR_SQL, [radiusMeters, batch])).rows) {
      const key = `${pair.a}:${pair.b}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push(pair);
    }
  }
  return pairs.sort((x, y) => x.a - y.a || x.b - y.b);
}

async function loadMatchRows(db: Database, ids: number[]): Promise<Map<number, EventMatchRow>> {
  const result = await db.query<EventMatchRow>(
    `
    SELECT e.id, e.occurred_on, e.date_precision, e.kind,
      ST_X(e.geom::geometry) AS lon, ST_Y(e.geom::geometry) AS lat,
      e.country_code, e.registration, e.aircraft_family, e.operator, e.flight_number, e.fatalities,
      COALESCE((SELECT max(s.reliability) FROM source_records r JOIN sources s ON s.id = r.source_id WHERE r.event_id = e.id), 0) AS reliability
    FROM events e
    WHERE e.id = ANY($1::bigint[])
    `,
    [ids],
  );
  return new Map(result.rows.map((row) => [row.id, row]));
}

function toCandidate(row: EventMatchRow): MatchCandidate {
  return {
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
  };
}

/**
 * Finds pairs of canonical events from disjoint sources that describe the same
 * occurrence, using a set-based spatial and temporal self-join in PostGIS, then scores
 * each pair with the same model used at ingest. Confident pairs are merged into the
 * event backed by the more reliable source; borderline pairs are queued for review.
 *
 * Ingest-time matching depends on arrival order and on the fields known at that moment.
 * This sweep catches what it missed, for example after registry enrichment adds a
 * registration or aircraft family to records that were already stored.
 */
export async function crossReferenceEvents(
  db: Database,
  log: { info(message: string): void },
  options: CrossReferenceOptions = {},
): Promise<CrossReferenceResult> {
  const radiusMeters = (options.radiusKm ?? 75) * 1000;
  const pairs = await findPairs(db, radiusMeters, options.touchedSince ?? null);
  if (pairs.length === 0) return { pairs: 0, merged: 0, flagged: 0 };

  const redirect = new Map<number, number>();
  const find = (id: number): number => {
    let current = id;
    while (redirect.has(current)) current = redirect.get(current)!;
    return current;
  };

  let merged = 0;
  let flagged = 0;

  for (const pair of pairs) {
    if (options.signal?.aborted) throw new Error('Import cancelled');
    const a = find(pair.a);
    const b = find(pair.b);
    if (a === b) continue;

    await db.transaction(async (tx) => {
      const rows = await loadMatchRows(tx, [a, b]);
      const left = rows.get(a);
      const right = rows.get(b);
      if (!left || !right) return;

      const shared = await tx.query(
        `SELECT 1 FROM source_records ra JOIN source_records rb ON rb.source_id = ra.source_id
         WHERE ra.event_id = $1 AND rb.event_id = $2 LIMIT 1`,
        [a, b],
      );
      if (shared.rows.length > 0) return;

      const result = scoreMatch(toCandidate(left), toCandidate(right));
      if (result.score >= MERGE_THRESHOLD) {
        const [survivor, loser] =
          right.reliability > left.reliability || (right.reliability === left.reliability && right.id < left.id)
            ? [right, left]
            : [left, right];
        const moved = await tx.query<{ id: number }>(
          'UPDATE source_records SET event_id = $1, match_score = $3 WHERE event_id = $2 RETURNING id',
          [survivor.id, loser.id, result.score],
        );
        for (const record of moved.rows) {
          await tx.query(
            `INSERT INTO merge_log (record_id, event_id, action, score, reasons, merged_into)
             VALUES ($1, $2, 'relinked', $3, $4, $5)`,
            [record.id, loser.id, result.score, JSON.stringify(result.reasons), survivor.id],
          );
        }
        await tx.query('DELETE FROM events WHERE id = $1', [loser.id]);
        await resolveEvents(tx, [survivor.id]);
        redirect.set(loser.id, survivor.id);
        merged += 1;
      } else if (result.score >= REVIEW_THRESHOLD) {
        const record = await tx.query<{ id: number }>(
          'SELECT id FROM source_records WHERE event_id = $1 ORDER BY id LIMIT 1',
          [Math.max(a, b)],
        );
        const recordId = record.rows[0]?.id;
        if (recordId === undefined) return;
        const inserted = await tx.query(
          `INSERT INTO dedupe_reviews (record_id, event_id, score, reasons) VALUES ($1, $2, $3, $4)
           ON CONFLICT (record_id, event_id) DO NOTHING RETURNING id`,
          [recordId, Math.min(a, b), result.score, JSON.stringify(result.reasons)],
        );
        if (inserted.rows.length > 0) flagged += 1;
      }
    });
  }

  if (merged > 0 || flagged > 0) {
    log.info(`cross-reference: ${pairs.length} candidate pairs, ${merged} merged, ${flagged} queued for review`);
  }
  return { pairs: pairs.length, merged, flagged };
}
