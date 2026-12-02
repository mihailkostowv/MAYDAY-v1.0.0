import type { CoordinatePrecision, DatePrecision, EventKind } from '@mayday/shared';

export interface NormalizedPlace {
  name: string | null;
  code: string | null;
  lon: number | null;
  lat: number | null;
}

export interface NormalizedRecord {
  externalId: string;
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
  location: { lon: number; lat: number; precision: CoordinatePrecision } | null;
  nearestAirportCode: string | null;
  headingDeg: number | null;
  origin: NormalizedPlace | null;
  destination: NormalizedPlace | null;
  summary: string | null;
  url: string | null;
  payload: unknown;
}

export type NormalizeResult = { ok: true; record: NormalizedRecord } | { ok: false; reason: string };

export interface AdapterOptions {
  files: Record<string, string>;
  flags: Record<string, string>;
  userAgent: string;
  signal?: AbortSignal;
  log?: { info(message: string): void };
}

export interface SourceAdapter<Raw = unknown> {
  /** Code of the row in `sources` this adapter writes to. */
  readonly source: string;
  readonly description: string;
  read(options: AdapterOptions): AsyncIterable<Raw>;
  normalize(raw: Raw): NormalizeResult;
}

export const skip = (reason: string): NormalizeResult => ({ ok: false, reason });
export const accept = (record: NormalizedRecord): NormalizeResult => ({ ok: true, record });
