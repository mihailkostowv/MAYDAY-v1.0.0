import type { CoordinatePrecision, DatePrecision, EventKind, HeadingBasis, Outcome, RouteBasis } from './domain';

export interface EventFilters {
  q?: string;
  kinds?: EventKind[];
  outcome?: Outcome;
  yearFrom?: number;
  yearTo?: number;
}

export interface EventSummary {
  id: number;
  title: string;
  occurredOn: string;
  datePrecision: DatePrecision;
  kind: EventKind;
  outcome: Outcome;
  fatalities: number | null;
  countryName: string | null;
  aircraftType: string | null;
  operator: string | null;
  mapped: boolean;
}

export interface EventListResponse {
  items: EventSummary[];
  total: number;
  nextCursor: string | null;
}

export interface EventMatchResponse {
  total: number;
  ids: number[];
}

/**
 * Columnar encoding of every mapped event. Parallel arrays keep the payload
 * compact and let the client build typed-array indexes without per-row objects.
 */
export interface PointsPayload {
  version: string;
  count: number;
  ids: number[];
  lon: number[];
  lat: number[];
  year: number[];
  kind: number[];
  outcome: number[];
  heading: number[];
  title: string[];
}

export interface RoutePoint {
  name: string;
  code: string | null;
  lon: number;
  lat: number;
}

export interface EventRoute {
  origin: RoutePoint;
  destination: RoutePoint | null;
  basis: RouteBasis;
  sourceUrl: string | null;
}

export interface SourceReference {
  code: string;
  name: string;
  reliability: number;
  externalId: string;
  url: string | null;
  matchScore: number | null;
  retrievedAt: string;
}

export interface EventLocation {
  name: string | null;
  lon: number;
  lat: number;
  precision: CoordinatePrecision;
}

export interface EventDetail extends EventSummary {
  countryCode: string | null;
  registration: string | null;
  flightNumber: string | null;
  occupants: number | null;
  injuries: number | null;
  locationName: string | null;
  location: EventLocation | null;
  heading: { degrees: number; basis: HeadingBasis } | null;
  summary: string | null;
  route: EventRoute | null;
  sources: SourceReference[];
  confidence: number;
  updatedAt: string;
}

export interface SourceCount {
  code: string;
  name: string;
  count: number;
}

export interface ArchiveStats {
  total: number;
  mapped: number;
  unmapped: number;
  yearMin: number;
  yearMax: number;
  sources: SourceCount[];
  version: string;
}

export interface ApiError {
  error: string;
  message: string;
}
