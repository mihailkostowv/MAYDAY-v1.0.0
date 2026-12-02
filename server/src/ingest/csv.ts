import { createReadStream } from 'node:fs';
import { open } from 'node:fs/promises';
import { parse } from 'csv-parse';

export type CsvRow = Record<string, string>;

/** Detects the quote character from the header line; OpenSky exports quote with `'`. */
async function sniffQuote(path: string): Promise<string> {
  const handle = await open(path, 'r');
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(256), 0, 256, 0);
    const head = buffer
      .subarray(0, bytesRead)
      .toString('utf8')
      .replace(/^\uFEFF/, '');
    return head.startsWith("'") ? "'" : '"';
  } finally {
    await handle.close();
  }
}

export async function* readCsv(path: string, delimiter = ','): AsyncGenerator<CsvRow> {
  const quote = await sniffQuote(path);
  const parser = createReadStream(path).pipe(
    parse({
      columns: (header: string[]) => header.map((column) => column.trim().toLowerCase()),
      delimiter,
      quote,
      bom: true,
      relax_column_count: true,
      relax_quotes: true,
      skip_empty_lines: true,
      trim: true,
    }),
  );
  for await (const row of parser) yield row as CsvRow;
}

/** Returns the first non-empty value among several possible column names. */
export function pick(row: CsvRow, ...columns: string[]): string | null {
  for (const column of columns) {
    const value = row[column.toLowerCase()];
    if (value !== undefined && value !== '') return value;
  }
  return null;
}

export function requireFile(files: Record<string, string>, key: string, adapter: string): string {
  const path = files[key];
  if (!path) throw new Error(`The ${adapter} adapter requires --${key} <path>`);
  return path;
}
