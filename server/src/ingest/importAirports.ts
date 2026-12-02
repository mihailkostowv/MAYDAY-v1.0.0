import type { Database } from '../db/database';
import { isValidCoordinate } from '../lib/geo';
import { pick, readCsv } from './csv';
import { clean, toFloat } from './normalize/text';

const INCLUDED_KINDS = new Set(['large_airport', 'medium_airport', 'small_airport', 'heliport', 'seaplane_base']);
const BATCH_SIZE = 2000;

interface AirportInput {
  ident: string;
  icao: string | null;
  iata: string | null;
  name: string;
  municipality: string | null;
  country: string | null;
  kind: string;
  lon: number;
  lat: number;
}

async function writeBatch(db: Database, batch: AirportInput[]): Promise<void> {
  await db.transaction(async (client) => {
    await client.query(
      `
      INSERT INTO airports (ident, icao, iata, name, municipality, country_code, kind, geom)
      SELECT a.ident, a.icao, a.iata, a.name, a.municipality, a.country, a.kind,
        ST_SetSRID(ST_MakePoint(a.lon, a.lat), 4326)::geography
      FROM jsonb_to_recordset($1::jsonb) AS a(
        ident text, icao text, iata text, name text, municipality text, country text, kind text, lon float8, lat float8
      )
      ON CONFLICT (ident) DO UPDATE SET
        icao = EXCLUDED.icao, iata = EXCLUDED.iata, name = EXCLUDED.name, municipality = EXCLUDED.municipality,
        country_code = EXCLUDED.country_code, kind = EXCLUDED.kind, geom = EXCLUDED.geom
      `,
      [JSON.stringify(batch)],
    );
  });
}

/** Loads the OurAirports `airports.csv` dataset (public domain) used to geocode route endpoints. */
export async function importAirports(db: Database, path: string, log: (message: string) => void): Promise<number> {
  let batch: AirportInput[] = [];
  let total = 0;
  for await (const row of readCsv(path)) {
    const kind = clean(pick(row, 'type')) ?? '';
    const ident = clean(pick(row, 'ident'))?.toUpperCase();
    const name = clean(pick(row, 'name'));
    const lon = toFloat(pick(row, 'longitude_deg'));
    const lat = toFloat(pick(row, 'latitude_deg'));
    if (!INCLUDED_KINDS.has(kind) || !ident || !name || !isValidCoordinate(lon, lat)) continue;

    const gps = clean(pick(row, 'icao_code', 'gps_code'))?.toUpperCase() ?? null;
    batch.push({
      ident,
      icao: gps && /^[A-Z]{4}$/.test(gps) ? gps : /^[A-Z]{4}$/.test(ident) ? ident : null,
      iata: clean(pick(row, 'iata_code'))?.toUpperCase() ?? null,
      name,
      municipality: clean(pick(row, 'municipality')),
      country: clean(pick(row, 'iso_country'))?.toUpperCase().slice(0, 2) ?? null,
      kind,
      lon: lon!,
      lat: lat!,
    });
    if (batch.length >= BATCH_SIZE) {
      await writeBatch(db, batch);
      total += batch.length;
      batch = [];
    }
  }
  if (batch.length > 0) {
    await writeBatch(db, batch);
    total += batch.length;
  }
  log(`airports: imported ${total.toLocaleString('en-US')} airports`);
  return total;
}

/** Removes every record of a source and returns the ids of events that still have other sources. */
export async function purgeSource(db: Database, code: string, log: (message: string) => void): Promise<number[]> {
  const result = await db.transaction(async (client) => {
    const source = await client.query<{ id: number }>('SELECT id FROM sources WHERE code = $1', [code]);
    const sourceId = source.rows[0]?.id;
    if (!sourceId) throw new Error(`Unknown source "${code}"`);
    const affected = await client.query<{ event_id: number }>(
      'DELETE FROM source_records WHERE source_id = $1 RETURNING event_id',
      [sourceId],
    );
    const events = await client.query(
      `DELETE FROM events e WHERE NOT EXISTS (SELECT 1 FROM source_records r WHERE r.event_id = e.id)`,
    );
    const touched = [...new Set(affected.rows.map((row) => row.event_id).filter((id) => id !== null))];
    const remaining = await client.query<{ id: number }>('SELECT id FROM events WHERE id = ANY($1::bigint[])', [
      touched,
    ]);
    return {
      records: affected.rowCount ?? 0,
      events: events.rowCount ?? 0,
      remaining: remaining.rows.map((row) => row.id),
    };
  });
  log(`purge: removed ${result.records} ${code} records and ${result.events} events left without sources`);
  return result.remaining;
}
