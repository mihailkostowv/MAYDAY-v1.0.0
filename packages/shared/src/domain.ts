export const ARCHIVE_START_YEAR = 1939;

export const EVENT_KINDS = ['accident', 'incident', 'hijacking', 'attack', 'combat_loss', 'other'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const EVENT_KIND_LABELS: Record<EventKind, string> = {
  accident: 'Accident',
  incident: 'Incident',
  hijacking: 'Hijacking',
  attack: 'Attack',
  combat_loss: 'Combat loss',
  other: 'Other',
};

export const OUTCOMES = ['fatal', 'non_fatal', 'unknown'] as const;
export type Outcome = (typeof OUTCOMES)[number];

export const OUTCOME_LABELS: Record<Outcome, string> = {
  fatal: 'Fatal',
  non_fatal: 'Non-fatal',
  unknown: 'Unknown',
};

export const DATE_PRECISIONS = ['day', 'month', 'year'] as const;
export type DatePrecision = (typeof DATE_PRECISIONS)[number];

export const COORDINATE_PRECISIONS = ['exact', 'approximate', 'locality', 'country'] as const;
export type CoordinatePrecision = (typeof COORDINATE_PRECISIONS)[number];

export const HEADING_BASES = ['reported', 'route'] as const;
export type HeadingBasis = (typeof HEADING_BASES)[number];

export const ROUTE_BASES = ['recorded', 'approximate'] as const;
export type RouteBasis = (typeof ROUTE_BASES)[number];

export function isEventKind(value: unknown): value is EventKind {
  return typeof value === 'string' && (EVENT_KINDS as readonly string[]).includes(value);
}

export function isOutcome(value: unknown): value is Outcome {
  return typeof value === 'string' && (OUTCOMES as readonly string[]).includes(value);
}
