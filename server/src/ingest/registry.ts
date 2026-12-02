import type { Database } from '../db/database';
import { pick, readCsv } from './csv';
import { crossReferenceEvents } from './dedupe/crossReference';
import { resolveEvents } from './dedupe/resolve';
import { download } from './download';
import { cleanManufacturer, familyFromDesignator, identifyAircraft } from './normalize/aircraft';
import { parseDate } from './normalize/date';
import { registrationKey } from './normalize/identifiers';
import { clean } from './normalize/text';
import type { NormalizedRecord } from './types';

export const OPENSKY_AIRCRAFT_DATABASE_URL = 'https://opensky-network.org/datasets/metadata/aircraftDatabase.csv';

/** Registries describe today's fleet, so they are trusted only for records in the modern era. */
const REGISTRY_ERA_START = '2010-01-01';
const BATCH_SIZE = 2000;

export interface RegistryEntry {
  registrationKey: string;
  manufacturer: string | null;
  model: string | null;
  typecode: string | null;
  operator: string | null;
  built: string | null;
}

export interface RegistryEnrichment {
  aircraftType: string | null;
  aircraftFamily: string | null;
  operator: string | null;
}

/**
 * Decides whether a registry entry may describe the aircraft involved in an occurrence.
 * Registrations are reissued after hull losses and sales, so an entry is only used when
 * its airframe was built before the occurrence, or, without a build date, when the
 * occurrence falls in the era the registry snapshot covers.
 */
export function registryApplies(occurredOn: string, entry: Pick<RegistryEntry, 'built'>): boolean {
  if (entry.built) return occurredOn >= entry.built;
  return occurredOn >= REGISTRY_ERA_START;
}

/** Fills only the fields a record is missing; values reported by the source always win. */
export function applyRegistryEntry(
  record: Pick<NormalizedRecord, 'occurredOn' | 'aircraftType' | 'aircraftFamily' | 'operator'>,
  entry: RegistryEntry,
): RegistryEnrichment | null {
  if (!registryApplies(record.occurredOn, entry)) return null;
  const identity = identifyAircraft(cleanManufacturer(entry.manufacturer), entry.model);
  const family = familyFromDesignator(entry.typecode) ?? identity.family;
  const next: RegistryEnrichment = {
    aircraftType: record.aircraftType ?? identity.display,
    aircraftFamily: record.aircraftFamily ?? family,
    operator: record.operator ?? clean(entry.operator),
  };
  const changed =
    next.aircraftType !== record.aircraftType ||
    next.aircraftFamily !== record.aircraftFamily ||
    next.operator !== record.operator;
  return changed ? next : null;
}

/** Rewrites ICAO-style flight designators (BAW548) to the IATA form (BA548) used by most sources. */
export function canonicalFlightNumber(value: string | null, icaoToIata: ReadonlyMap<string, string>): string | null {
  if (!value) return value;
  const match = /^([A-Z]{3})(\d{1,4}[A-Z]?)$/.exec(value);
  if (!match) return value;
  const iata = icaoToIata.get(match[1]!);
  return iata ? `${iata}${match[2]!}` : value;
}

interface RegistryRow {
  registration_key: string;
  manufacturer: string | null;
  model: string | null;
  typecode: string | null;
  operator: string | null;
  built: string | null;
}

export class AircraftRegistry {
  private readonly cache = new Map<string, RegistryEntry | null>();
  private airlines: Map<string, string> | null = null;
  private hasEntries: boolean | null = null;

  constructor(private readonly db: Database) {}

  private async initialise(): Promise<void> {
    if (this.hasEntries !== null) return;
    const present = await this.db.query<{ present: boolean }>(
      'SELECT EXISTS (SELECT 1 FROM aircraft_registry) AS present',
    );
    this.hasEntries = present.rows[0]?.present ?? false;
    const airlines = await this.db.query<{ icao: string; iata: string }>(
      'SELECT icao, iata FROM airlines WHERE iata IS NOT NULL',
    );
    this.airlines = new Map(airlines.rows.map((row) => [row.icao.trim(), row.iata.trim()]));
  }

  private async prefetch(keys: string[]): Promise<void> {
    const missing = [...new Set(keys)].filter((key) => !this.cache.has(key));
    if (missing.length === 0) return;
    const result = await this.db.query<RegistryRow>(
      `SELECT DISTINCT ON (registration_key) registration_key, manufacturer, model, typecode, operator, built::text AS built
       FROM aircraft_registry WHERE registration_key = ANY($1::text[])
       ORDER BY registration_key, built DESC NULLS LAST`,
      [missing],
    );
    for (const key of missing) this.cache.set(key, null);
    for (const row of result.rows) {
      this.cache.set(row.registration_key, {
        registrationKey: row.registration_key,
        manufacturer: row.manufacturer,
        model: row.model,
        typecode: row.typecode,
        operator: row.operator,
        built: row.built,
      });
    }
  }

  async enrich(records: NormalizedRecord[]): Promise<void> {
    await this.initialise();
    const airlines = this.airlines!;
    for (const record of records) record.flightNumber = canonicalFlightNumber(record.flightNumber, airlines);
    if (!this.hasEntries) return;

    const needing = records.filter(
      (record) => record.registration && (!record.aircraftType || !record.aircraftFamily || !record.operator),
    );
    await this.prefetch(needing.map((record) => registrationKey(record.registration)!).filter(Boolean));
    for (const record of needing) {
      const entry = this.cache.get(registrationKey(record.registration)!);
      const enrichment = entry ? applyRegistryEntry(record, entry) : null;
      if (enrichment) Object.assign(record, enrichment);
    }
  }
}

interface RegistryInput {
  icao24: string;
  registration: string | null;
  manufacturer: string | null;
  model: string | null;
  typecode: string | null;
  operator: string | null;
  operator_icao: string | null;
  operator_iata: string | null;
  operator_callsign: string | null;
  built: string | null;
}

async function writeRegistryBatch(db: Database, batch: RegistryInput[]): Promise<void> {
  await db.query(
    `
    INSERT INTO aircraft_registry (icao24, registration, manufacturer, model, typecode, operator,
      operator_icao, operator_iata, operator_callsign, built)
    SELECT a.icao24, a.registration, a.manufacturer, a.model, a.typecode, a.operator,
      a.operator_icao, a.operator_iata, a.operator_callsign, a.built::date
    FROM jsonb_to_recordset($1::jsonb) AS a(
      icao24 text, registration text, manufacturer text, model text, typecode text, operator text,
      operator_icao text, operator_iata text, operator_callsign text, built text
    )
    ON CONFLICT (icao24) DO UPDATE SET
      registration = EXCLUDED.registration, manufacturer = EXCLUDED.manufacturer, model = EXCLUDED.model,
      typecode = EXCLUDED.typecode, operator = EXCLUDED.operator, operator_icao = EXCLUDED.operator_icao,
      operator_iata = EXCLUDED.operator_iata, operator_callsign = EXCLUDED.operator_callsign,
      built = EXCLUDED.built, imported_at = now()
    `,
    [JSON.stringify(batch)],
  );
}

function upper(value: string | null, pattern: RegExp): string | null {
  const text = clean(value)?.toUpperCase() ?? null;
  return text && pattern.test(text) ? text : null;
}

export interface RegistryImportOptions {
  file?: string;
  url?: string;
  cacheDir?: string;
  userAgent: string;
  signal?: AbortSignal;
  onProgress?: (count: number) => void;
}

/**
 * Imports the OpenSky Network aircraft database (registration, ICAO 24-bit address,
 * type designator and operator for every transponder-equipped aircraft it has seen),
 * derives an ICAO to IATA airline table from it, and backfills existing records.
 */
export async function importOpenSkyRegistry(
  db: Database,
  options: RegistryImportOptions,
  log: { info(message: string): void },
): Promise<{ aircraft: number; airlines: number; enriched: number }> {
  const path =
    options.file ??
    (await download(options.url ?? OPENSKY_AIRCRAFT_DATABASE_URL, {
      cacheDir: options.cacheDir,
      userAgent: options.userAgent,
      signal: options.signal,
      log,
    }));

  let batch: RegistryInput[] = [];
  let total = 0;
  for await (const row of readCsv(path)) {
    const icao24 = clean(pick(row, 'icao24'))?.toLowerCase();
    if (!icao24 || !/^[0-9a-f]{6}$/.test(icao24)) continue;
    const built = parseDate(pick(row, 'built'));
    batch.push({
      icao24,
      registration: clean(pick(row, 'registration'))?.toUpperCase() ?? null,
      manufacturer: clean(pick(row, 'manufacturername', 'manufacturer')),
      model: clean(pick(row, 'model')),
      typecode: upper(pick(row, 'typecode'), /^[A-Z0-9]{2,4}$/),
      operator: clean(pick(row, 'operator', 'owner')),
      operator_icao: upper(pick(row, 'operatoricao'), /^[A-Z]{3}$/),
      operator_iata: upper(pick(row, 'operatoriata'), /^[A-Z0-9]{2}$/),
      operator_callsign: clean(pick(row, 'operatorcallsign')),
      built: built?.date ?? null,
    });
    if (batch.length >= BATCH_SIZE) {
      if (options.signal?.aborted) throw new Error('Import cancelled');
      await writeRegistryBatch(db, batch);
      total += batch.length;
      batch = [];
      options.onProgress?.(total);
    }
  }
  if (batch.length > 0) await writeRegistryBatch(db, batch);
  total += batch.length;
  log.info(`opensky: imported ${total.toLocaleString('en-US')} aircraft`);

  const airlines = await db.query(`
    INSERT INTO airlines (icao, iata, callsign, name)
    SELECT operator_icao,
      mode() WITHIN GROUP (ORDER BY operator_iata),
      mode() WITHIN GROUP (ORDER BY operator_callsign),
      mode() WITHIN GROUP (ORDER BY operator)
    FROM aircraft_registry
    WHERE operator_icao IS NOT NULL AND operator_iata IS NOT NULL
    GROUP BY operator_icao
    HAVING count(*) >= 3
    ON CONFLICT (icao) DO UPDATE SET iata = EXCLUDED.iata, callsign = EXCLUDED.callsign, name = EXCLUDED.name
  `);
  log.info(`opensky: derived ${airlines.rowCount ?? 0} airline code mappings`);

  const enriched = await backfillFromRegistry(db, log);
  return { aircraft: total, airlines: airlines.rowCount ?? 0, enriched };
}

interface BackfillRow {
  id: number;
  event_id: number | null;
  occurred_on: string;
  aircraft_type: string | null;
  aircraft_family: string | null;
  operator: string | null;
  registration_key: string;
  manufacturer: string | null;
  model: string | null;
  typecode: string | null;
  reg_operator: string | null;
  built: string | null;
}

/** Applies the registry to records that were stored before it was imported. */
export async function backfillFromRegistry(db: Database, log: { info(message: string): void }): Promise<number> {
  const startedAt = new Date();
  const rows = (
    await db.query<BackfillRow>(`
      SELECT DISTINCT ON (r.id) r.id, r.event_id, r.occurred_on, r.aircraft_type, r.aircraft_family, r.operator,
        a.registration_key, a.manufacturer, a.model, a.typecode, a.operator AS reg_operator, a.built::text AS built
      FROM source_records r
      JOIN aircraft_registry a
        ON a.registration_key = NULLIF(regexp_replace(upper(r.registration), '[^A-Z0-9]', '', 'g'), '')
      WHERE r.registration IS NOT NULL
        AND (r.aircraft_type IS NULL OR r.aircraft_family IS NULL OR r.operator IS NULL)
      ORDER BY r.id, a.built DESC NULLS LAST
    `)
  ).rows;

  const touched = new Set<number>();
  let enriched = 0;
  for (let offset = 0; offset < rows.length; offset += 500) {
    const slice = rows.slice(offset, offset + 500);
    await db.transaction(async (tx) => {
      for (const row of slice) {
        const enrichment = applyRegistryEntry(
          {
            occurredOn: row.occurred_on,
            aircraftType: row.aircraft_type,
            aircraftFamily: row.aircraft_family,
            operator: row.operator,
          },
          {
            registrationKey: row.registration_key,
            manufacturer: row.manufacturer,
            model: row.model,
            typecode: row.typecode,
            operator: row.reg_operator,
            built: row.built,
          },
        );
        if (!enrichment) continue;
        await tx.query(
          'UPDATE source_records SET aircraft_type = $2, aircraft_family = $3, operator = $4 WHERE id = $1',
          [row.id, enrichment.aircraftType, enrichment.aircraftFamily, enrichment.operator],
        );
        if (row.event_id !== null) touched.add(row.event_id);
        enriched += 1;
      }
    });
  }

  const ids = [...touched];
  for (let offset = 0; offset < ids.length; offset += 500) {
    await db.transaction((tx) => resolveEvents(tx, ids.slice(offset, offset + 500)));
  }
  log.info(`opensky: enriched ${enriched} existing records across ${ids.length} events`);
  if (ids.length > 0) await crossReferenceEvents(db, log, { touchedSince: startedAt });
  return enriched;
}
