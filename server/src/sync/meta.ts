import type { Database } from '../db/database';

export async function readMeta<T>(db: Database, key: string): Promise<T | null> {
  const result = await db.query<{ value: T }>('SELECT value FROM archive_meta WHERE key = $1', [key]);
  return result.rows[0]?.value ?? null;
}

export async function writeMeta(db: Database, key: string, value: unknown): Promise<void> {
  await db.query(
    `INSERT INTO archive_meta (key, value, updated_at) VALUES ($1, $2::jsonb, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, JSON.stringify(value)],
  );
}
