import type { Database } from '../db/database';
import type { NormalizedPlace, NormalizedRecord } from './types';

interface AirportRow {
  code: string;
  name: string;
  municipality: string | null;
  lon: number;
  lat: number;
}

export interface AirportInfo {
  name: string;
  municipality: string | null;
  lon: number;
  lat: number;
}

/** Resolves ICAO, IATA and local airport identifiers to coordinates, caching every lookup. */
export class AirportResolver {
  private readonly cache = new Map<string, AirportInfo | null>();

  constructor(private readonly db: Database) {}

  async prefetch(codes: Iterable<string>): Promise<void> {
    const missing = [...new Set(codes)].filter((code) => !this.cache.has(code));
    if (missing.length === 0) return;
    const result = await this.db.query<AirportRow>(
      `
      SELECT DISTINCT ON (c.code) c.code, a.name, a.municipality,
        ST_X(a.geom::geometry) AS lon, ST_Y(a.geom::geometry) AS lat
      FROM unnest($1::text[]) AS c(code)
      JOIN airports a ON a.icao = c.code OR a.iata = c.code OR a.ident = c.code
      ORDER BY c.code, (a.icao = c.code) DESC, (a.kind = 'large_airport') DESC, (a.kind = 'medium_airport') DESC
      `,
      [missing],
    );
    for (const code of missing) this.cache.set(code, null);
    for (const row of result.rows) {
      this.cache.set(row.code, { name: row.name, municipality: row.municipality, lon: row.lon, lat: row.lat });
    }
  }

  get(code: string | null): AirportInfo | null {
    return code ? (this.cache.get(code) ?? null) : null;
  }

  private completePlace(place: NormalizedPlace | null): NormalizedPlace | null {
    if (!place) return null;
    if (place.lon !== null && place.lat !== null) return place;
    const airport = this.get(place.code);
    if (!airport) return place.name ? { ...place, lon: null, lat: null } : null;
    const name = place.name && place.name !== place.code ? place.name : airport.name;
    return { name, code: place.code, lon: airport.lon, lat: airport.lat };
  }

  /** Fills route endpoints from airport codes and, when a record has no position, uses its nearest airport. */
  async enrich(records: NormalizedRecord[]): Promise<void> {
    const codes: string[] = [];
    for (const record of records) {
      if (record.origin?.code) codes.push(record.origin.code);
      if (record.destination?.code) codes.push(record.destination.code);
      if (!record.location && record.nearestAirportCode) codes.push(record.nearestAirportCode);
    }
    await this.prefetch(codes);

    for (const record of records) {
      record.origin = this.completePlace(record.origin);
      record.destination = this.completePlace(record.destination);
      if (!record.location && record.nearestAirportCode) {
        const airport = this.get(record.nearestAirportCode);
        if (airport) record.location = { lon: airport.lon, lat: airport.lat, precision: 'approximate' };
      }
    }
  }
}
