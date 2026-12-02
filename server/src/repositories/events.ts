import type {
  CoordinatePrecision,
  DatePrecision,
  EventDetail,
  EventFilters,
  EventKind,
  EventListResponse,
  EventMatchResponse,
  EventSummary,
  HeadingBasis,
  Outcome,
  RouteBasis,
  SourceReference,
} from '@mayday/shared';
import type { Database } from '../db/database';
import { decodeCursor, encodeCursor } from '../lib/cursor';
import { buildFilterSql, whereClause } from '../lib/filters';

interface SummaryRow {
  id: number;
  title: string;
  occurred_on: string;
  date_precision: DatePrecision;
  kind: EventKind;
  outcome: Outcome;
  fatalities: number | null;
  country_name: string | null;
  aircraft_type: string | null;
  operator: string | null;
  mapped: boolean;
}

interface DetailRow extends SummaryRow {
  country_code: string | null;
  registration: string | null;
  flight_number: string | null;
  occupants: number | null;
  injuries: number | null;
  location_name: string | null;
  lon: number | null;
  lat: number | null;
  coord_precision: CoordinatePrecision | null;
  heading_deg: number | null;
  heading_basis: HeadingBasis | null;
  summary: string | null;
  origin_name: string | null;
  origin_code: string | null;
  origin_lon: number | null;
  origin_lat: number | null;
  destination_name: string | null;
  destination_code: string | null;
  destination_lon: number | null;
  destination_lat: number | null;
  route_basis: RouteBasis | null;
  route_source_url: string | null;
  confidence: number;
  updated_at: Date;
}

interface SourceRow {
  code: string;
  name: string;
  reliability: number;
  external_id: string;
  url: string | null;
  match_score: number | null;
  retrieved_at: Date;
}

const SUMMARY_COLUMNS = `
  e.id, e.title, e.occurred_on, e.date_precision, e.kind, e.outcome, e.fatalities,
  e.country_name, e.aircraft_type, e.operator, (e.geom IS NOT NULL) AS mapped
`;

function toSummary(row: SummaryRow): EventSummary {
  return {
    id: row.id,
    title: row.title,
    occurredOn: row.occurred_on,
    datePrecision: row.date_precision,
    kind: row.kind,
    outcome: row.outcome,
    fatalities: row.fatalities,
    countryName: row.country_name,
    aircraftType: row.aircraft_type,
    operator: row.operator,
    mapped: row.mapped,
  };
}

export async function listEvents(
  db: Database,
  filters: EventFilters,
  options: { cursor?: string; limit: number },
): Promise<EventListResponse> {
  const { clauses, params } = buildFilterSql(filters);
  const countSql = `SELECT count(*)::int AS total FROM events e ${whereClause(clauses)}`;
  const countParams = [...params];

  const cursor = decodeCursor(options.cursor);
  const pageClauses = [...clauses];
  if (cursor) {
    params.push(cursor.occurredOn, cursor.id);
    pageClauses.push(`(e.occurred_on, e.id) < ($${params.length - 1}::date, $${params.length}::bigint)`);
  }
  params.push(options.limit + 1);
  const pageSql = `
    SELECT ${SUMMARY_COLUMNS}
    FROM events e
    ${whereClause(pageClauses)}
    ORDER BY e.occurred_on DESC, e.id DESC
    LIMIT $${params.length}
  `;

  const [countResult, pageResult] = await Promise.all([
    db.query<{ total: number }>(countSql, countParams),
    db.query<SummaryRow>(pageSql, params),
  ]);

  const rows = pageResult.rows;
  const hasMore = rows.length > options.limit;
  const items = rows.slice(0, options.limit).map(toSummary);
  const last = items.at(-1);

  return {
    items,
    total: countResult.rows[0]?.total ?? 0,
    nextCursor: hasMore && last ? encodeCursor({ occurredOn: last.occurredOn, id: last.id }) : null,
  };
}

export async function matchMappedEventIds(db: Database, filters: EventFilters): Promise<EventMatchResponse> {
  const { clauses, params } = buildFilterSql(filters);
  clauses.push('e.geom IS NOT NULL');
  const result = await db.query<{ id: number }>(
    `SELECT e.id FROM events e ${whereClause(clauses)} ORDER BY e.id`,
    params,
  );
  const ids = result.rows.map((row) => row.id);
  return { total: ids.length, ids };
}

export async function getEventDetail(db: Database, id: number): Promise<EventDetail | null> {
  const eventResult = await db.query<DetailRow>(
    `
    SELECT ${SUMMARY_COLUMNS},
      e.country_code, e.registration, e.flight_number, e.occupants, e.injuries, e.location_name,
      ST_X(e.geom::geometry) AS lon, ST_Y(e.geom::geometry) AS lat, e.coord_precision,
      e.heading_deg, e.heading_basis, e.summary,
      e.origin_name, e.origin_code, ST_X(e.origin_geom::geometry) AS origin_lon, ST_Y(e.origin_geom::geometry) AS origin_lat,
      e.destination_name, e.destination_code,
      ST_X(e.destination_geom::geometry) AS destination_lon, ST_Y(e.destination_geom::geometry) AS destination_lat,
      e.route_basis, e.route_source_url, e.confidence, e.updated_at
    FROM events e
    WHERE e.id = $1
    `,
    [id],
  );
  const row = eventResult.rows[0];
  if (!row) return null;

  const sourceResult = await db.query<SourceRow>(
    `
    SELECT s.code, s.name, s.reliability, r.external_id, r.url, r.match_score, r.retrieved_at
    FROM source_records r
    JOIN sources s ON s.id = r.source_id
    WHERE r.event_id = $1
    ORDER BY s.reliability DESC, r.retrieved_at ASC
    `,
    [id],
  );

  const sources: SourceReference[] = sourceResult.rows.map((source) => ({
    code: source.code,
    name: source.name,
    reliability: source.reliability,
    externalId: source.external_id,
    url: source.url,
    matchScore: source.match_score,
    retrievedAt: source.retrieved_at.toISOString(),
  }));

  const hasLocation = row.lon !== null && row.lat !== null;
  const hasOrigin = row.origin_lon !== null && row.origin_lat !== null && row.origin_name !== null;
  const hasDestination = row.destination_lon !== null && row.destination_lat !== null && row.destination_name !== null;

  return {
    ...toSummary(row),
    countryCode: row.country_code?.trim() ?? null,
    registration: row.registration,
    flightNumber: row.flight_number,
    occupants: row.occupants,
    injuries: row.injuries,
    locationName: row.location_name,
    location: hasLocation
      ? { name: row.location_name, lon: row.lon!, lat: row.lat!, precision: row.coord_precision ?? 'approximate' }
      : null,
    heading:
      row.heading_deg !== null && row.heading_basis !== null
        ? { degrees: row.heading_deg, basis: row.heading_basis }
        : null,
    summary: row.summary,
    route:
      hasOrigin && hasLocation
        ? {
            origin: { name: row.origin_name!, code: row.origin_code, lon: row.origin_lon!, lat: row.origin_lat! },
            destination: hasDestination
              ? {
                  name: row.destination_name!,
                  code: row.destination_code,
                  lon: row.destination_lon!,
                  lat: row.destination_lat!,
                }
              : null,
            basis: row.route_basis ?? 'approximate',
            sourceUrl: row.route_source_url,
          }
        : null,
    sources,
    confidence: row.confidence,
    updatedAt: row.updated_at.toISOString(),
  };
}
