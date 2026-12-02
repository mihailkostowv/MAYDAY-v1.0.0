import type { Database } from '../../db/database';
import { loadEventRecords, writeCanonical } from '../store';
import { resolveCanonical } from './resolver';

/** Rebuilds the canonical row of each event from its linked source records. */
export async function resolveEvents(db: Database, ids: Iterable<number>): Promise<number> {
  let count = 0;
  for (const id of ids) {
    const records = await loadEventRecords(db, id);
    if (records.length === 0) continue;
    await writeCanonical(db, id, resolveCanonical(records));
    count += 1;
  }
  return count;
}

export async function resolveAllEvents(db: Database, log: (message: string) => void, batchSize = 500): Promise<void> {
  const ids = (await db.query<{ id: number }>('SELECT id FROM events ORDER BY id')).rows.map((row) => row.id);
  for (let offset = 0; offset < ids.length; offset += batchSize) {
    const slice = ids.slice(offset, offset + batchSize);
    await db.transaction((tx) => resolveEvents(tx, slice));
  }
  log(`resolve: refreshed ${ids.length.toLocaleString('en-US')} events`);
}
