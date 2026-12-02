import type { DatePrecision } from '@mayday/shared';

export interface NormalizedDate {
  date: string;
  precision: DatePrecision;
}

const pad = (value: number) => String(value).padStart(2, '0');

function build(year: number, month: number, day: number, precision: DatePrecision): NormalizedDate | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const candidate = new Date(Date.UTC(year, month - 1, day));
  if (candidate.getUTCFullYear() !== year || candidate.getUTCMonth() !== month - 1 || candidate.getUTCDate() !== day) {
    return null;
  }
  return { date: `${year}-${pad(month)}-${pad(day)}`, precision };
}

function expandTwoDigitYear(value: number, now: Date): number {
  const currentYear = now.getUTCFullYear();
  const candidate = 2000 + value;
  return candidate > currentYear ? 1900 + value : candidate;
}

/**
 * Accepts ISO dates and timestamps, `MM/DD/YYYY`, `MM/DD/YY` (mdb-export default),
 * `YYYY-MM` and bare years. Two-digit years resolve to the most recent past century.
 */
export function parseDate(input: unknown, now: Date = new Date()): NormalizedDate | null {
  if (input === null || input === undefined) return null;
  const value = String(input).trim();
  if (!value) return null;

  let match = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(value);
  if (match) return build(Number(match[1]), Number(match[2]), Number(match[3]), 'day');

  match = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})(?:\s.*)?$/.exec(value);
  if (match) {
    const rawYear = Number(match[3]);
    const year = match[3]!.length === 2 ? expandTwoDigitYear(rawYear, now) : rawYear;
    return build(year, Number(match[1]), Number(match[2]), 'day');
  }

  match = /^(\d{4})-(\d{2})$/.exec(value);
  if (match) return build(Number(match[1]), Number(match[2]), 1, 'month');

  match = /^(\d{4})$/.exec(value);
  if (match) return build(Number(match[1]), 1, 1, 'year');

  return null;
}

export function withPrecision(date: NormalizedDate, precision: DatePrecision): NormalizedDate {
  const [year, month] = date.date.split('-');
  if (precision === 'year') return { date: `${year}-01-01`, precision };
  if (precision === 'month') return { date: `${year}-${month}-01`, precision };
  return { date: date.date, precision };
}

export function dayDifference(a: string, b: string): number {
  return Math.round(Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
}

export function matchWindowDays(precision: DatePrecision): number {
  if (precision === 'year') return 366;
  if (precision === 'month') return 31;
  return 2;
}
