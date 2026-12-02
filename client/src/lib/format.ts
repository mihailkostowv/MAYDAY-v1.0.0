import { EVENT_KIND_LABELS, type CoordinatePrecision, type DatePrecision, type EventKind } from '@mayday/shared';

const integer = new Intl.NumberFormat('en-US');
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const dayFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const monthFormat = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const relativeFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export const formatInteger = (value: number) => integer.format(value);
export const formatCompact = (value: number) => compact.format(value);

export function formatEventDate(isoDate: string, precision: DatePrecision): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  if (precision === 'year') return String(date.getUTCFullYear());
  if (precision === 'month') return monthFormat.format(date);
  return dayFormat.format(date);
}

export function formatRetrieved(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : relativeFormat.format(date);
}

export function formatFatalities(value: number | null): string {
  if (value === null) return 'Not reported';
  if (value === 0) return 'No fatalities';
  return `${formatInteger(value)} ${value === 1 ? 'fatality' : 'fatalities'}`;
}

export const kindLabel = (kind: EventKind) => EVENT_KIND_LABELS[kind];

export function formatCoordinates(lon: number, lat: number): string {
  const latLabel = `${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? 'N' : 'S'}`;
  const lonLabel = `${Math.abs(lon).toFixed(4)}° ${lon >= 0 ? 'E' : 'W'}`;
  return `${latLabel}, ${lonLabel}`;
}

export const COORDINATE_PRECISION_LABELS: Record<CoordinatePrecision, string> = {
  exact: 'Reported position',
  approximate: 'Approximate position',
  locality: 'Nearest locality',
  country: 'Country centroid',
};

export function compassPoint(degrees: number): string {
  const points = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return points[Math.round((((degrees % 360) + 360) % 360) / 22.5) % 16]!;
}
