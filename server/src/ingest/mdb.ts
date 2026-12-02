import { readFile } from 'node:fs/promises';
import { unzip } from 'fflate';
import MDBReader from 'mdb-reader';
import type { CsvRow } from './csv';

const CHUNK_ROWS = 5000;

function unzipEntry(archive: Uint8Array, pattern: RegExp): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    unzip(archive, { filter: (file) => pattern.test(file.name) }, (error, files) => {
      if (error) return reject(error);
      const entry = Object.values(files)[0];
      if (!entry) return reject(new Error('Archive does not contain an Access database'));
      resolve(Buffer.from(entry.buffer, entry.byteOffset, entry.byteLength));
    });
  });
}

/** Opens an Access database from an `.mdb` file or from a `.zip` archive that contains one. */
export async function openAccessDatabase(path: string): Promise<MDBReader> {
  const bytes = await readFile(path);
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const buffer = isZip ? await unzipEntry(bytes, /\.(mdb|accdb)$/i) : bytes;
  return new MDBReader(buffer);
}

/** Converts typed Access values to the string cells produced by the CSV reader. */
export function toCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10);
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (Buffer.isBuffer(value)) return '';
  return String(value).trim();
}

export function toCsvRow(row: Record<string, unknown>): CsvRow {
  const out: CsvRow = {};
  for (const [key, value] of Object.entries(row)) out[key.toLowerCase()] = toCell(value);
  return out;
}

/** Streams rows of a table in chunks, limited to the requested columns where present. */
export function* readAccessTable(reader: MDBReader, table: string, columns?: readonly string[]): Generator<CsvRow> {
  const name = reader.getTableNames().find((candidate) => candidate.toLowerCase() === table.toLowerCase());
  if (!name) return;
  const handle = reader.getTable(name);
  const wanted = columns ? new Set(columns.map((column) => column.toLowerCase())) : null;
  const selected = wanted ? handle.getColumnNames().filter((column) => wanted.has(column.toLowerCase())) : undefined;
  for (let offset = 0; offset < handle.rowCount; offset += CHUNK_ROWS) {
    for (const row of handle.getData({ columns: selected, rowOffset: offset, rowLimit: CHUNK_ROWS })) {
      yield toCsvRow(row as Record<string, unknown>);
    }
  }
}
