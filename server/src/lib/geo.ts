export interface LonLat {
  lon: number;
  lat: number;
}

const EARTH_RADIUS_KM = 6371.0088;
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
const toDegrees = (radians: number) => (radians * 180) / Math.PI;

export function isValidCoordinate(lon: number | null | undefined, lat: number | null | undefined): boolean {
  return (
    typeof lon === 'number' &&
    typeof lat === 'number' &&
    Number.isFinite(lon) &&
    Number.isFinite(lat) &&
    lon >= -180 &&
    lon <= 180 &&
    lat >= -90 &&
    lat <= 90 &&
    !(lon === 0 && lat === 0)
  );
}

export function haversineKm(a: LonLat, b: LonLat): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLon = toRadians(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function initialBearing(from: LonLat, to: LonLat): number {
  const phi1 = toRadians(from.lat);
  const phi2 = toRadians(to.lat);
  const dLon = toRadians(to.lon - from.lon);
  const y = Math.sin(dLon) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  return (toDegrees(Math.atan2(y, x)) + 360) % 360;
}

/** Direction of travel on arrival at `to` when following the great circle from `from`. */
export function finalBearing(from: LonLat, to: LonLat): number {
  return (initialBearing(to, from) + 180) % 360;
}

/** Parses NTSB packed DMS strings such as `364040N` or `1124512W`. */
export function parsePackedDms(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = /^\s*(\d{2,3})(\d{2})(\d{2}(?:\.\d+)?)\s*([NSEW])\s*$/i.exec(value);
  if (!match) return null;
  const [, deg, min, sec, hemisphere] = match;
  const minutes = Number(min);
  const seconds = Number(sec);
  if (minutes >= 60 || seconds >= 60) return null;
  const decimal = Number(deg) + minutes / 60 + seconds / 3600;
  const sign = /[SW]/i.test(hemisphere ?? '') ? -1 : 1;
  return sign * decimal;
}

export function roundCoordinate(value: number, digits = 4): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
