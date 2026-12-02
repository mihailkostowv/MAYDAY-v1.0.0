import { readFile } from 'node:fs/promises';
import { isEventKind } from '@mayday/shared';
import { pick, readCsv, requireFile, type CsvRow } from '../csv';
import type { SourceAdapter } from '../types';
import { normalizeTabular } from './tabular';

type JsonValue = string | number | boolean | null | undefined;

function toRow(record: Record<string, unknown>): CsvRow {
  const row: CsvRow = {};
  for (const [key, value] of Object.entries(record)) {
    if (value === null || value === undefined || typeof value === 'object') continue;
    row[key.toLowerCase()] = String(value as JsonValue);
  }
  return row;
}

/**
 * Accepts a JSON array of records in the shared column layout, or a GeoJSON
 * FeatureCollection of points whose properties use that layout.
 */
export function rowsFromJson(document: unknown): CsvRow[] {
  if (Array.isArray(document)) return document.filter((item) => item && typeof item === 'object').map(toRow);
  const collection = document as { type?: string; features?: unknown[] };
  if (collection?.type === 'FeatureCollection' && Array.isArray(collection.features)) {
    return collection.features.flatMap((feature) => {
      const { geometry, properties } = (feature ?? {}) as {
        geometry?: { type?: string; coordinates?: unknown };
        properties?: Record<string, unknown>;
      };
      const row = toRow(properties ?? {});
      if (geometry?.type === 'Point' && Array.isArray(geometry.coordinates)) {
        const [lon, lat] = geometry.coordinates as number[];
        if (row.longitude === undefined && typeof lon === 'number') row.longitude = String(lon);
        if (row.latitude === undefined && typeof lat === 'number') row.latitude = String(lat);
      }
      return [row];
    });
  }
  throw new Error('JSON datasets must be an array of records or a GeoJSON FeatureCollection');
}

/** Imports user-supplied datasets in the shared layout from CSV, JSON or GeoJSON files. */
export const customAdapter: SourceAdapter<CsvRow> = {
  source: 'custom',
  description: 'Custom dataset in the shared layout as CSV, JSON or GeoJSON (--file)',

  async *read({ files }) {
    const path = requireFile(files, 'file', 'custom');
    if (/\.(geo)?json$/i.test(path)) {
      yield* rowsFromJson(JSON.parse(await readFile(path, 'utf8')));
      return;
    }
    yield* readCsv(path);
  },

  normalize(row) {
    return normalizeTabular(row, {
      idColumns: ['id', 'record_id', 'report_id', 'occurrence_id'],
      kind: (input) => {
        const kind = pick(input, 'kind', 'event_kind')?.toLowerCase();
        return isEventKind(kind) ? kind : null;
      },
      titleQuality: 'curated',
    });
  },
};
