import type { EventKind } from '@mayday/shared';
import { isValidCoordinate, parsePackedDms } from '../../lib/geo';
import { pick, readCsv, type CsvRow } from '../csv';
import { download } from '../download';
import { openAccessDatabase, readAccessTable } from '../mdb';
import { identifyAircraft } from '../normalize/aircraft';
import { normalizeCountry } from '../normalize/country';
import { parseDate } from '../normalize/date';
import { normalizeAirportCode, normalizeFlightNumber, normalizeRegistration } from '../normalize/identifiers';
import { clean, titleCase, toFloat, toInteger, truncate } from '../normalize/text';
import { accept, skip, type NormalizeResult, type SourceAdapter } from '../types';

interface NtsbEvent {
  event: CsvRow;
  aircraft: CsvRow[];
  narrative: CsvRow | null;
}

const KIND_BY_TYPE: Record<string, EventKind> = { ACC: 'accident', INC: 'incident' };
const MAX_NEAREST_AIRPORT_MILES = 3;

const EVENT_COLUMNS = [
  'ev_id',
  'ntsb_no',
  'ev_type',
  'ev_date',
  'ev_city',
  'ev_state',
  'ev_country',
  'dec_latitude',
  'dec_longitude',
  'latitude',
  'longitude',
  'inj_tot_f',
  'inj_tot_s',
  'inj_tot_m',
  'inj_tot_n',
  'ev_highest_injury',
  'ev_nr_apt_id',
  'ev_nr_apt_dist',
  'apt_name',
];
const AIRCRAFT_COLUMNS = [
  'ev_id',
  'aircraft_key',
  'regis_no',
  'acft_make',
  'acft_model',
  'acft_category',
  'damage',
  'oper_name',
  'oper_dba',
  'dprt_apt_id',
  'dprt_city',
  'dest_apt_id',
  'dest_city',
  'flt_no',
  'flight_no',
];
const NARRATIVE_COLUMNS = ['ev_id', 'aircraft_key', 'narr_cause', 'narr_accp'];

export const NTSB_DATASETS = {
  avall: 'https://data.ntsb.gov/avdata/FileDirectory/DownloadFile?fileID=C%3A%5Cavdata%5Cavall.zip',
  pre2008: 'https://data.ntsb.gov/avdata/FileDirectory/DownloadFile?fileID=C%3A%5Cavdata%5CPre2008.zip',
} as const;

function indexRows(rows: Iterable<CsvRow>): Map<string, CsvRow[]> {
  const index = new Map<string, CsvRow[]>();
  for (const row of rows) {
    const id = pick(row, 'ev_id');
    if (!id) continue;
    const list = index.get(id);
    if (list) list.push(row);
    else index.set(id, [row]);
  }
  return index;
}

async function indexCsv(path: string | undefined): Promise<Map<string, CsvRow[]>> {
  if (!path) return new Map();
  const rows: CsvRow[] = [];
  for await (const row of readCsv(path)) rows.push(row);
  return indexRows(rows);
}

async function* readAccess(path: string): AsyncGenerator<NtsbEvent> {
  const reader = await openAccessDatabase(path);
  const aircraft = indexRows(readAccessTable(reader, 'aircraft', AIRCRAFT_COLUMNS));
  const narratives = indexRows(readAccessTable(reader, 'narratives', NARRATIVE_COLUMNS));
  for (const event of readAccessTable(reader, 'events', EVENT_COLUMNS)) {
    const id = pick(event, 'ev_id') ?? '';
    yield { event, aircraft: aircraft.get(id) ?? [], narrative: narratives.get(id)?.[0] ?? null };
  }
}

function coordinate(decimal: string | null, packed: string | null): number | null {
  const fromDecimal = toFloat(decimal);
  if (fromDecimal !== null && fromDecimal !== 0) return fromDecimal;
  return parsePackedDms(packed);
}

function locationName(event: CsvRow): string | null {
  const city = titleCase(clean(pick(event, 'ev_city')));
  const state = clean(pick(event, 'ev_state'));
  if (city && state) return `${city}, ${state.toUpperCase()}`;
  return city;
}

/**
 * Reads the NTSB aviation accident database. By default it downloads the official
 * `avall.zip` (2008 to present) and reads the Access tables directly; `--dataset
 * pre2008` adds earlier years. Local `.mdb`/`.zip` files and CSV table exports made with
 * mdb-tools are accepted as well.
 */
export const ntsbAdapter: SourceAdapter<NtsbEvent> = {
  source: 'ntsb',
  description: 'NTSB aviation database: downloads avall.zip, or reads --mdb, --zip or CSV table exports',

  async *read({ files, flags, userAgent, signal, log }) {
    if (files.events) {
      const [aircraft, narratives] = await Promise.all([indexCsv(files.aircraft), indexCsv(files.narratives)]);
      for await (const event of readCsv(files.events)) {
        const id = pick(event, 'ev_id') ?? '';
        yield { event, aircraft: aircraft.get(id) ?? [], narrative: narratives.get(id)?.[0] ?? null };
      }
      return;
    }

    const local = files.mdb ?? files.zip;
    if (local) {
      yield* readAccess(local);
      return;
    }

    const datasets = (flags.dataset ?? 'avall').split(',').map((name) => name.trim());
    for (const dataset of datasets) {
      const url = flags.url ?? NTSB_DATASETS[dataset as keyof typeof NTSB_DATASETS];
      if (!url) throw new Error(`Unknown NTSB dataset "${dataset}". Use ${Object.keys(NTSB_DATASETS).join(' or ')}.`);
      const path = await download(url, { userAgent, signal, cacheDir: flags.cacheDir, log });
      yield* readAccess(path);
    }
  },

  normalize({ event, aircraft, narrative }): NormalizeResult {
    const externalId = clean(pick(event, 'ntsb_no', 'ev_id'));
    if (!externalId) return skip('missing ev_id');
    const date = parseDate(pick(event, 'ev_date'));
    if (!date) return skip('unparseable ev_date');

    const lon = coordinate(pick(event, 'dec_longitude'), pick(event, 'longitude'));
    const lat = coordinate(pick(event, 'dec_latitude'), pick(event, 'latitude'));
    const location = isValidCoordinate(lon, lat) ? { lon: lon!, lat: lat!, precision: 'exact' as const } : null;

    const primary = aircraft[0] ?? {};
    const identity = identifyAircraft(pick(primary, 'acft_make'), pick(primary, 'acft_model'));
    const fatalities = toInteger(pick(event, 'inj_tot_f'));
    const highest = clean(pick(event, 'ev_highest_injury'))?.toUpperCase();
    const resolvedFatalities =
      fatalities ?? (highest === 'NONE' || highest === 'MINR' || highest === 'SERS' ? 0 : null);
    const injuries = [pick(event, 'inj_tot_s'), pick(event, 'inj_tot_m')]
      .map(toInteger)
      .reduce<number | null>((sum, value) => (value === null ? sum : (sum ?? 0) + value), null);
    const uninjured = toInteger(pick(event, 'inj_tot_n'));
    const occupants =
      resolvedFatalities !== null && injuries !== null && uninjured !== null
        ? resolvedFatalities + injuries + uninjured
        : null;

    const nearestDistance = toFloat(pick(event, 'ev_nr_apt_dist'));
    const nearestAirportCode =
      nearestDistance !== null && nearestDistance <= MAX_NEAREST_AIRPORT_MILES
        ? normalizeAirportCode(pick(event, 'ev_nr_apt_id', 'apt_name'))
        : null;

    const originCode = normalizeAirportCode(pick(primary, 'dprt_apt_id'));
    const destinationCode = normalizeAirportCode(pick(primary, 'dest_apt_id'));
    const originCity = titleCase(clean(pick(primary, 'dprt_city')));
    const destinationCity = titleCase(clean(pick(primary, 'dest_city')));

    const summary = truncate(
      clean(pick(narrative ?? {}, 'narr_cause')) ?? clean(pick(narrative ?? {}, 'narr_accp')),
      1600,
    );

    return accept({
      externalId,
      title: null,
      titleQuality: 'generated',
      occurredOn: date.date,
      datePrecision: date.precision,
      kind: KIND_BY_TYPE[clean(pick(event, 'ev_type'))?.toUpperCase() ?? ''] ?? 'accident',
      fatalities: resolvedFatalities,
      injuries,
      occupants,
      registration: normalizeRegistration(pick(primary, 'regis_no')),
      aircraftType: identity.display,
      aircraftFamily: identity.family,
      operator: titleCase(clean(pick(primary, 'oper_name', 'oper_dba'))),
      flightNumber: normalizeFlightNumber(pick(primary, 'flt_no', 'flight_no')),
      countryCode: normalizeCountry(pick(event, 'ev_country')),
      locationName: locationName(event),
      location,
      nearestAirportCode,
      headingDeg: null,
      origin:
        originCode || originCity ? { name: originCity ?? originCode, code: originCode, lon: null, lat: null } : null,
      destination:
        destinationCode || destinationCity
          ? { name: destinationCity ?? destinationCode, code: destinationCode, lon: null, lat: null }
          : null,
      summary,
      url: null,
      payload: { event, aircraft: aircraft.length },
    });
  },
};
