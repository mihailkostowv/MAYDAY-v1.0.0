import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import {
  createAdapter,
  FULL_SYNC,
  isSyncStep,
  runIngest,
  runSyncPlan,
  writeMeta,
  type SyncStep,
} from '@mayday/server/embedded';
import { openDatabase } from '../src/backend/openDatabase';

const desktop = path.resolve(__dirname, '..');
const root = path.resolve(desktop, '..');

const { values } = parseArgs({
  options: {
    steps: { type: 'string' },
    out: { type: 'string' },
    'min-events': { type: 'string' },
    'cache-dir': { type: 'string' },
    'keep-payloads': { type: 'boolean' },
    synthetic: { type: 'string' },
  },
});

const log = {
  info: (message: string) => console.log(message),
  warn: (message: string) => console.warn(message),
};

const SEGMENT = /^[0-9A-F]{24}$/;

/** Name of the write-ahead log segment that follows `name` (16 MB segments, 256 per log file). */
export function nextSegment(name: string): string {
  const timeline = name.slice(0, 8);
  let log = Number.parseInt(name.slice(8, 16), 16);
  let segment = Number.parseInt(name.slice(16, 24), 16) + 1;
  if (segment > 0xff) {
    segment = 0;
    log += 1;
  }
  const hex = (value: number) => value.toString(16).toUpperCase().padStart(8, '0');
  return `${timeline}${hex(log)}${hex(segment)}`;
}

/**
 * Removes write-ahead log segments a cleanly shut down database no longer needs: those
 * before the last checkpoint's redo point, and recycled segments beyond the one after the
 * current insert position. PostgreSQL recreates segments on demand.
 */
async function pruneWal(directory: string, redo: string, current: string): Promise<number> {
  const keepUntil = nextSegment(current);
  let removed = 0;
  for (const name of await readdir(directory)) {
    if (!SEGMENT.test(name)) continue;
    if (name >= redo && name <= keepUntil) continue;
    await rm(path.join(directory, name));
    removed += 1;
  }
  return removed;
}

async function main(): Promise<void> {
  const steps = (values.steps ? values.steps.split(',').map((step) => step.trim()) : [...FULL_SYNC]).filter(Boolean);
  const invalid = steps.filter((step) => !isSyncStep(step));
  if (invalid.length > 0) throw new Error(`Unknown steps: ${invalid.join(', ')}`);
  const out = path.resolve(values.out ?? path.join(desktop, 'snapshot', 'archive.tar.gz'));
  const minEvents = Number(values['min-events'] ?? 1000);
  const userAgent = process.env.INGEST_USER_AGENT ?? 'MAYDAY-SnapshotBuilder/1.0';

  const workdir = await mkdtemp(path.join(os.tmpdir(), 'mayday-snapshot-'));
  const dataDir = path.join(workdir, 'db');
  const migrationsDir = path.join(root, 'server', 'migrations');
  const { db } = await openDatabase({ dataDir, migrationsDir, log: log.info });
  let open = true;

  try {
    const report = await runSyncPlan(steps as SyncStep[], {
      db,
      userAgent,
      cacheDir: values['cache-dir'],
      log,
      onStep: (step, index) => log.info(`snapshot: [${index + 1}/${steps.length}] ${step}`),
    });

    if (values.synthetic) {
      await runIngest(
        db,
        createAdapter('synthetic')!,
        { files: {}, flags: { count: values.synthetic }, userAgent, log },
        log,
      );
    }

    log.info('snapshot: compacting');
    await db.query('TRUNCATE aircraft_registry');
    if (!values['keep-payloads']) await db.query(`UPDATE source_records SET payload = '{}'::jsonb`);

    const totals = await db.query<{ events: number; mapped: number }>(
      'SELECT count(*)::int AS events, count(*) FILTER (WHERE geom IS NOT NULL)::int AS mapped FROM events',
    );
    const sources = await db.query<{ code: string; count: number }>(`
      SELECT s.code, count(DISTINCT r.event_id)::int AS count
      FROM source_records r JOIN sources s ON s.id = r.source_id
      GROUP BY s.code ORDER BY count DESC
    `);
    const events = totals.rows[0]?.events ?? 0;
    if (events < minEvents) {
      throw new Error(
        `Snapshot holds ${events} events, below the minimum of ${minEvents}. ` +
          `Failed sources: ${report.failed.map((item) => `${item.step} (${item.message})`).join('; ') || 'none'}`,
      );
    }

    await writeMeta(db, 'snapshot', {
      builtAt: new Date().toISOString(),
      events,
      mapped: totals.rows[0]?.mapped ?? 0,
      sources: sources.rows,
      failed: report.failed,
    });
    await db.query('VACUUM (FULL, ANALYZE)');
    await db.query('CHECKPOINT');
    const position = (
      await db.query<{ redo: string; current: string }>(
        'SELECT redo_wal_file AS redo, pg_walfile_name(pg_current_wal_lsn()) AS current FROM pg_control_checkpoint()',
      )
    ).rows[0]!;
    await db.close();
    open = false;

    const pruned = await pruneWal(path.join(dataDir, 'pg_wal'), position.redo, position.current);
    log.info(`snapshot: removed ${pruned} write-ahead log segments that are already applied or unused`);

    const reopened = await openDatabase({ dataDir, migrationsDir, log: log.info });
    const check = await reopened.db.query<{ events: number }>('SELECT count(*)::int AS events FROM events');
    if (check.rows[0]?.events !== events) throw new Error('Archive check after compaction failed');
    const archive = await reopened.pg.dumpDataDir('gzip');
    await reopened.db.close();
    await mkdir(path.dirname(out), { recursive: true });
    await writeFile(out, Buffer.from(await archive.arrayBuffer()));
    log.info(
      `snapshot: wrote ${path.relative(root, out)} (${(archive.size / 1e6).toFixed(1)} MB) with ${events} events from ` +
        sources.rows.map((row) => `${row.code} ${row.count}`).join(', '),
    );
    if (report.failed.length > 0) {
      log.warn(`snapshot: sources that could not be fetched: ${report.failed.map((item) => item.step).join(', ')}`);
    }
  } finally {
    if (open) await db.close();
    await rm(workdir, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
