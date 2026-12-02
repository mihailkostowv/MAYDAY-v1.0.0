import { clean } from './text';

/** Display form of an aircraft registration: uppercase, single hyphen separators, no spaces. */
export function normalizeRegistration(value: unknown): string | null {
  const text = clean(value);
  if (!text) return null;
  const compact = text.toUpperCase().replace(/\s+/g, '').replace(/[–—_]/g, '-');
  if (!/^[A-Z0-9-]{2,12}$/.test(compact) || !/[0-9A-Z]{2}/.test(compact)) return null;
  return compact;
}

/** Comparison key that treats `G-ARPI`, `GARPI` and `g arpi` as the same registration. */
export function registrationKey(value: string | null | undefined): string | null {
  if (!value) return null;
  const key = value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return key.length >= 2 ? key : null;
}

export function normalizeFlightNumber(value: unknown): string | null {
  const text = clean(value);
  if (!text) return null;
  const match = /^([A-Z0-9]{2,3})\s*-?\s*(\d{1,4}[A-Z]?)$/i.exec(text);
  return match ? `${match[1]!.toUpperCase()}${match[2]!.toUpperCase()}` : null;
}

export function normalizeAirportCode(value: unknown): string | null {
  const text = clean(value);
  if (!text) return null;
  const code = text.toUpperCase();
  return /^[A-Z0-9]{3,4}$/.test(code) ? code : null;
}
