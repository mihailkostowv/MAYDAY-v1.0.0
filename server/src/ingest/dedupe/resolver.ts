import type { CoordinatePrecision, DatePrecision, EventKind, HeadingBasis, Outcome } from '@mayday/shared';
import { finalBearing, haversineKm } from '../../lib/geo';
import { buildSearchText } from '../../lib/search';
import { GENERIC_KINDS, outcomeFromFatalities } from '../normalize/classification';
import { countryName } from '../normalize/country';

export interface ResolverRecord {
  reliability: number;
  retrievedAt: Date;
  title: string | null;
  titleQuality: 'curated' | 'generated';
  occurredOn: string;
  datePrecision: DatePrecision;
  kind: EventKind;
  fatalities: number | null;
  injuries: number | null;
  occupants: number | null;
  registration: string | null;
  aircraftType: string | null;
  aircraftFamily: string | null;
  operator: string | null;
  flightNumber: string | null;
  countryCode: string | null;
  locationName: string | null;
  lon: number | null;
  lat: number | null;
  coordPrecision: CoordinatePrecision | null;
  headingDeg: number | null;
  originName: string | null;
  originCode: string | null;
  originLon: number | null;
  originLat: number | null;
  destinationName: string | null;
  destinationCode: string | null;
  destinationLon: number | null;
  destinationLat: number | null;
  summary: string | null;
  url: string | null;
}

export interface CanonicalEvent {
  title: string;
  occurredOn: string;
  datePrecision: DatePrecision;
  kind: EventKind;
  outcome: Outcome;
  fatalities: number | null;
  injuries: number | null;
  occupants: number | null;
  registration: string | null;
  aircraftType: string | null;
  aircraftFamily: string | null;
  operator: string | null;
  flightNumber: string | null;
  countryCode: string | null;
  countryName: string | null;
  locationName: string | null;
  lon: number | null;
  lat: number | null;
  coordPrecision: CoordinatePrecision | null;
  headingDeg: number | null;
  headingBasis: HeadingBasis | null;
  originName: string | null;
  originCode: string | null;
  originLon: number | null;
  originLat: number | null;
  destinationName: string | null;
  destinationCode: string | null;
  destinationLon: number | null;
  destinationLat: number | null;
  routeBasis: 'approximate' | null;
  routeSourceUrl: string | null;
  summary: string | null;
  sourceCount: number;
  confidence: number;
  searchText: string;
}

const PRECISION_RANK: Record<CoordinatePrecision, number> = { exact: 4, approximate: 3, locality: 2, country: 1 };
const DATE_RANK: Record<DatePrecision, number> = { day: 3, month: 2, year: 1 };
const MIN_ROUTE_KM = 5;

function byReliability(a: ResolverRecord, b: ResolverRecord): number {
  return b.reliability - a.reliability || a.retrievedAt.getTime() - b.retrievedAt.getTime();
}

function first<T>(records: ResolverRecord[], pick: (record: ResolverRecord) => T | null): T | null {
  for (const record of records) {
    const value = pick(record);
    if (value !== null && value !== undefined) return value;
  }
  return null;
}

function generatedTitle(record: ResolverRecord): string {
  const subject = record.registration ?? record.aircraftType ?? 'Aircraft';
  const noun = record.kind === 'incident' ? 'incident' : record.kind === 'hijacking' ? 'hijacking' : 'accident';
  const place = record.locationName?.split(',')[0]?.trim();
  return place ? `${subject} ${noun} near ${place}` : `${subject} ${noun}`;
}

/**
 * Builds the canonical view of an event from every source record linked to it.
 * Fields come from the most reliable source that supplies them, with precision
 * taking priority for coordinates and dates.
 */
export function resolveCanonical(input: ResolverRecord[]): CanonicalEvent {
  if (input.length === 0) throw new Error('Cannot resolve an event without source records');
  const records = [...input].sort(byReliability);
  const best = records[0]!;

  const curated = records.find((record) => record.titleQuality === 'curated' && record.title);
  const title = curated?.title ?? first(records, (record) => record.title) ?? generatedTitle(best);

  const dated = [...records].sort(
    (a, b) => DATE_RANK[b.datePrecision] - DATE_RANK[a.datePrecision] || byReliability(a, b),
  )[0]!;

  const located = records
    .filter((record) => record.lon !== null && record.lat !== null)
    .sort(
      (a, b) =>
        PRECISION_RANK[b.coordPrecision ?? 'approximate'] - PRECISION_RANK[a.coordPrecision ?? 'approximate'] ||
        byReliability(a, b),
    )[0];

  const specific = records.find((record) => !GENERIC_KINDS.has(record.kind) && record.reliability >= 3);
  const kind = specific?.kind ?? best.kind;

  const fatalities = first(records, (record) => record.fatalities);

  const routed = records.find((record) => record.originLon !== null && record.originLat !== null && record.originName);
  const lon = located?.lon ?? null;
  const lat = located?.lat ?? null;

  let routeUsable = false;
  if (routed && lon !== null && lat !== null) {
    routeUsable = haversineKm({ lon: routed.originLon!, lat: routed.originLat! }, { lon, lat }) >= MIN_ROUTE_KM;
  }

  const reported = first(records, (record) => record.headingDeg);
  let headingDeg: number | null = null;
  let headingBasis: HeadingBasis | null = null;
  if (reported !== null) {
    headingDeg = ((reported % 360) + 360) % 360;
    headingBasis = 'reported';
  } else if (routeUsable && routed && lon !== null && lat !== null) {
    const bearing = finalBearing({ lon: routed.originLon!, lat: routed.originLat! }, { lon, lat });
    headingDeg = (Math.round(bearing * 10) / 10) % 360;
    headingBasis = 'route';
  }

  const countryCode = first(records, (record) => record.countryCode);
  const registration = first(records, (record) => record.registration);
  const aircraftType = first(records, (record) => record.aircraftType);
  const operator = first(records, (record) => record.operator);
  const flightNumber = first(records, (record) => record.flightNumber);
  const locationName = located?.locationName ?? first(records, (record) => record.locationName);
  const resolvedCountryName = countryName(countryCode);

  const reliabilityScore = best.reliability / 5;
  const corroboration = Math.min(records.length - 1, 3) / 3;
  const locationScore = located ? PRECISION_RANK[located.coordPrecision ?? 'approximate'] / 4 : 0;
  const confidence = Math.round((0.55 * reliabilityScore + 0.25 * corroboration + 0.2 * locationScore) * 100) / 100;

  return {
    title,
    occurredOn: dated.occurredOn,
    datePrecision: dated.datePrecision,
    kind,
    outcome: outcomeFromFatalities(fatalities),
    fatalities,
    injuries: first(records, (record) => record.injuries),
    occupants: first(records, (record) => record.occupants),
    registration,
    aircraftType,
    aircraftFamily: first(records, (record) => record.aircraftFamily),
    operator,
    flightNumber,
    countryCode,
    countryName: resolvedCountryName,
    locationName,
    lon,
    lat,
    coordPrecision: located?.coordPrecision ?? null,
    headingDeg,
    headingBasis,
    originName: routeUsable ? routed!.originName : null,
    originCode: routeUsable ? routed!.originCode : null,
    originLon: routeUsable ? routed!.originLon : null,
    originLat: routeUsable ? routed!.originLat : null,
    destinationName: routeUsable ? routed!.destinationName : null,
    destinationCode: routeUsable ? routed!.destinationCode : null,
    destinationLon: routeUsable ? routed!.destinationLon : null,
    destinationLat: routeUsable ? routed!.destinationLat : null,
    routeBasis: routeUsable ? 'approximate' : null,
    routeSourceUrl: routeUsable ? routed!.url : null,
    summary: first(records, (record) => record.summary),
    sourceCount: records.length,
    confidence,
    searchText: buildSearchText(
      [title, aircraftType, operator, locationName, resolvedCountryName, registration, flightNumber],
      [registration, flightNumber],
    ),
  };
}
