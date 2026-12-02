import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { PGlite, types } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { postgis } from '@electric-sql/pglite-postgis';
import { migrate, type Database } from '@mayday/server/embedded';
import { createPgliteDatabase } from './pgliteDatabase';

export interface OpenDatabaseOptions {
  dataDir?: string;
  migrationsDir: string;
  snapshot?: string;
  log?: (message: string) => void;
}

export interface OpenedDatabase {
  db: Database;
  pg: PGlite;
  restoredFromSnapshot: boolean;
}

/**
 * Opens the embedded archive. On first launch, when the data directory does not exist yet
 * and a bundled snapshot is available, the database is restored from that snapshot so the
 * globe is populated immediately. Pending migrations are applied either way.
 */
export async function openDatabase(options: OpenDatabaseOptions): Promise<OpenedDatabase> {
  const fresh = !options.dataDir || !existsSync(path.join(options.dataDir, 'PG_VERSION'));
  const snapshot = fresh && options.snapshot && existsSync(options.snapshot) ? options.snapshot : null;
  const loadDataDir = snapshot ? new Blob([await readFile(snapshot)], { type: 'application/x-gzip' }) : undefined;

  const pg = await PGlite.create({
    dataDir: options.dataDir,
    loadDataDir,
    extensions: { postgis, pg_trgm },
    parsers: {
      [types.DATE]: (value: string) => value,
      [types.NUMERIC]: (value: string) => Number.parseFloat(value),
    },
  });
  const db = createPgliteDatabase(pg);
  await migrate(db, options.log ?? (() => undefined), options.migrationsDir);
  return { db, pg, restoredFromSnapshot: snapshot !== null };
}
