import { ARCHIVE_START_YEAR, type EventKind } from '@mayday/shared';
import { roundCoordinate } from '../../lib/geo';
import { accept, type SourceAdapter } from '../types';

interface SyntheticSeed {
  index: number;
  random: () => number;
}

/** Regions weighted roughly by air-traffic density, used only to make load tests realistic. */
const REGIONS: Array<{ lon: number; lat: number; spread: number; weight: number }> = [
  { lon: -95, lat: 38, spread: 11, weight: 46 },
  { lon: -80, lat: 34, spread: 5, weight: 8 },
  { lon: -120, lat: 40, spread: 6, weight: 8 },
  { lon: 8, lat: 49, spread: 7, weight: 12 },
  { lon: -2, lat: 53, spread: 2.5, weight: 4 },
  { lon: 37, lat: 55, spread: 8, weight: 4 },
  { lon: 78, lat: 22, spread: 7, weight: 3 },
  { lon: 115, lat: 32, spread: 9, weight: 4 },
  { lon: 138, lat: 36, spread: 3, weight: 2 },
  { lon: 145, lat: -30, spread: 9, weight: 3 },
  { lon: -50, lat: -15, spread: 10, weight: 3 },
  { lon: -70, lat: 0, spread: 12, weight: 2 },
  { lon: 20, lat: 2, spread: 14, weight: 3 },
  { lon: 45, lat: 28, spread: 8, weight: 2 },
  { lon: 110, lat: 0, spread: 9, weight: 2 },
];

const KINDS: Array<[EventKind, number]> = [
  ['accident', 82],
  ['incident', 10],
  ['combat_loss', 4],
  ['hijacking', 2],
  ['attack', 2],
];

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function weighted<T>(random: () => number, entries: Array<[T, number]>): T {
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = random() * total;
  for (const [value, weight] of entries) {
    roll -= weight;
    if (roll <= 0) return value;
  }
  return entries[entries.length - 1]![0];
}

function gaussian(random: () => number): number {
  const u = Math.max(random(), Number.EPSILON);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
}

/**
 * Deterministic synthetic records for exercising rendering, clustering and search at
 * archive scale without licensed data. Every record is stored under the `synthetic`
 * source, titled as synthetic, and can be removed with `ingest purge synthetic`.
 */
export const syntheticAdapter: SourceAdapter<SyntheticSeed> = {
  source: 'synthetic',
  description: 'Deterministic synthetic load-test records (--count, --seed)',

  async *read({ flags }) {
    const count = Number(flags.count ?? 30_000);
    const random = mulberry32(Number(flags.seed ?? 1939));
    for (let index = 1; index <= count; index += 1) yield { index, random };
  },

  normalize({ index, random }) {
    const region = weighted(
      random,
      REGIONS.map((item) => [item, item.weight] as [typeof item, number]),
    );
    const lon = Math.max(-179.9, Math.min(179.9, region.lon + gaussian(random) * region.spread));
    const lat = Math.max(-75, Math.min(78, region.lat + gaussian(random) * region.spread * 0.6));
    const currentYear = new Date().getUTCFullYear();
    const year = ARCHIVE_START_YEAR + Math.floor(Math.pow(random(), 0.8) * (currentYear - ARCHIVE_START_YEAR));
    const day = 1 + Math.floor(random() * 365);
    const date = new Date(Date.UTC(year, 0, day)).toISOString().slice(0, 10);
    const kind = weighted(random, KINDS);
    const fatalRoll = random();
    const fatalities =
      fatalRoll < 0.08 ? null : fatalRoll < 0.6 ? 0 : Math.max(1, Math.round(Math.exp(random() * 4.5)));

    const hasRoute = random() < 0.35;
    const routeBearing = random() * 2 * Math.PI;
    const routeDistance = 0.5 + random() * 6;
    const origin = hasRoute
      ? {
          name: `Synthetic origin ${index}`,
          code: null,
          lon: roundCoordinate(Math.max(-179.9, Math.min(179.9, lon - Math.sin(routeBearing) * routeDistance))),
          lat: roundCoordinate(Math.max(-80, Math.min(80, lat - Math.cos(routeBearing) * routeDistance))),
        }
      : null;

    const label = String(index).padStart(5, '0');
    return accept({
      externalId: `synthetic-${label}`,
      title: `Synthetic record ${label}`,
      titleQuality: 'curated',
      occurredOn: date,
      datePrecision: 'day',
      kind,
      fatalities,
      injuries: null,
      occupants: null,
      registration: `SY-${label}`,
      aircraftType: 'Synthetic airframe',
      aircraftFamily: null,
      operator: null,
      flightNumber: null,
      countryCode: null,
      locationName: `Synthetic location ${label}`,
      location: { lon: roundCoordinate(lon), lat: roundCoordinate(lat), precision: 'exact' },
      nearestAirportCode: null,
      headingDeg: null,
      origin,
      destination: null,
      summary: 'Synthetic load-test record. It does not describe a real occurrence.',
      url: null,
      payload: { index },
    });
  },
};
