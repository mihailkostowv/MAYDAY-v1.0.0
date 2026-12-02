import { COORDINATE_PRECISIONS, type CoordinatePrecision, type EventKind } from '@mayday/shared';
import { isValidCoordinate } from '../../lib/geo';
import { pick, type CsvRow } from '../csv';
import { identifyAircraft } from '../normalize/aircraft';
import { classifyKind } from '../normalize/classification';
import { normalizeCountry } from '../normalize/country';
import { parseDate } from '../normalize/date';
import { normalizeAirportCode, normalizeFlightNumber, normalizeRegistration } from '../normalize/identifiers';
import { clean, smartCase, toFloat, toInteger, truncate } from '../normalize/text';
import { accept, skip, type NormalizedPlace, type NormalizeResult } from '../types';

export interface TabularOptions {
  idColumns: string[];
  kind: (row: CsvRow) => EventKind | null;
  titleQuality: 'curated' | 'generated';
  url?: (row: CsvRow, externalId: string) => string | null;
}

function place(row: CsvRow, prefix: 'departure' | 'destination'): NormalizedPlace | null {
  const name = smartCase(clean(pick(row, prefix, `${prefix}_name`)));
  const code = normalizeAirportCode(pick(row, `${prefix}_icao`, `${prefix}_iata`, `${prefix}_code`));
  const lon = toFloat(pick(row, `${prefix}_longitude`, `${prefix}_lon`));
  const lat = toFloat(pick(row, `${prefix}_latitude`, `${prefix}_lat`));
  if (!name && !code) return null;
  const valid = isValidCoordinate(lon, lat);
  return { name: name ?? code, code, lon: valid ? lon : null, lat: valid ? lat : null };
}

/**
 * Shared normaliser for the column layout documented in docs/ingest.md, used by the
 * Aviation Safety Network export and the official investigation-agency adapters.
 */
export function normalizeTabular(row: CsvRow, options: TabularOptions): NormalizeResult {
  const externalId = clean(pick(row, ...options.idColumns));
  if (!externalId) return skip('missing identifier');
  const date = parseDate(pick(row, 'date', 'occurred_on', 'occurrence_date'));
  if (!date) return skip('unparseable date');

  const lon = toFloat(pick(row, 'longitude', 'lon'));
  const lat = toFloat(pick(row, 'latitude', 'lat'));
  const precisionText = clean(pick(row, 'coordinate_precision'))?.toLowerCase();
  const precision: CoordinatePrecision = (COORDINATE_PRECISIONS as readonly string[]).includes(precisionText ?? '')
    ? (precisionText as CoordinatePrecision)
    : 'approximate';
  const location = isValidCoordinate(lon, lat) ? { lon: lon!, lat: lat!, precision } : null;

  const identity = identifyAircraft(pick(row, 'aircraft_type', 'aircraft', 'type'), pick(row, 'aircraft_model'));
  const kind = options.kind(row) ?? classifyKind(pick(row, 'nature'), pick(row, 'occurrence_class')) ?? 'accident';
  const heading = toFloat(pick(row, 'heading', 'heading_deg'));

  return accept({
    externalId,
    title: clean(pick(row, 'title')),
    titleQuality: clean(pick(row, 'title')) ? options.titleQuality : 'generated',
    occurredOn: date.date,
    datePrecision: date.precision,
    kind,
    fatalities: toInteger(pick(row, 'fatalities', 'total_fatalities')),
    injuries: toInteger(pick(row, 'injuries', 'serious_injuries')),
    occupants: toInteger(pick(row, 'occupants', 'total_occupants')),
    registration: normalizeRegistration(pick(row, 'registration')),
    aircraftType: identity.display,
    aircraftFamily: identity.family,
    operator: smartCase(clean(pick(row, 'operator'))),
    flightNumber: normalizeFlightNumber(pick(row, 'flight_number', 'flight')),
    countryCode: normalizeCountry(pick(row, 'country_code', 'country')),
    locationName: smartCase(clean(pick(row, 'location'))),
    location,
    nearestAirportCode: normalizeAirportCode(pick(row, 'nearest_airport')),
    headingDeg: heading !== null && heading >= 0 && heading <= 360 ? heading % 360 : null,
    origin: place(row, 'departure'),
    destination: place(row, 'destination'),
    summary: truncate(clean(pick(row, 'summary', 'narrative')), 1600),
    url: clean(pick(row, 'report_url', 'url')) ?? options.url?.(row, externalId) ?? null,
    payload: row,
  });
}
