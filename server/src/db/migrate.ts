import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Database } from './database';

const MIGRATION_LOCK_KEY = 72_017_311;

export function defaultMigrationsDirectory(): string {
  if (process.env.MIGRATIONS_DIR) return path.resolve(process.env.MIGRATIONS_DIR);
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [path.resolve(here, '..', '..', 'migrations'), path.resolve(here, '..', 'migrations')];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) throw new Error('Migrations directory not found; set MIGRATIONS_DIR');
  return found;
}

/** Applies pending SQL migrations in order, one transaction per file, under an advisory lock. */
export async function migrate(
  db: Database,
  log: (message: string) => void = console.log,
  directory: string = defaultMigrationsDirectory(),
): Promise<number> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name       text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  const files = (await readdir(directory)).filter((file) => file.endsWith('.sql')).sort();
  let count = 0;

  for (const file of files) {
    const sql = await readFile(path.join(directory, file), 'utf8');
    const applied = await db.transaction(async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK_KEY]);
      const existing = await tx.query('SELECT 1 FROM schema_migrations WHERE name = $1', [file]);
      if (existing.rows.length > 0) return false;
      try {
        await tx.query(sql);
      } catch (error) {
        throw new Error(`Migration ${file} failed: ${(error as Error).message}`, { cause: error });
      }
      await tx.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
      return true;
    });
    if (applied) {
      log(`applied ${file}`);
      count += 1;
    }
  }

  if (count === 0) log('database is up to date');
  return count;
}
