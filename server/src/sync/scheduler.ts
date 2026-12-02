import { randomUUID } from 'node:crypto';
import type { Database } from '../db/database';
import type { IngestLogger } from '../ingest/pipeline';
import { readMeta } from './meta';
import { FULL_SYNC, runSyncPlan, UPDATE_SYNC, type SyncReport, type SyncStep } from './steps';

export const AUTO_SYNC_MODES = ['off', 'empty', 'daily', 'weekly'] as const;
export type AutoSyncMode = (typeof AUTO_SYNC_MODES)[number];

const DAY_MS = 86_400_000;
const REGISTRY_REFRESH_MS = 30 * DAY_MS;
const LEASE_MS = 6 * 60 * 60 * 1000;

export interface SyncState {
  mode: AutoSyncMode;
  eventCount: number;
  lastSyncAt: Date | null;
  lastRegistryAt: Date | null;
  now: Date;
}

/** Decides which sources a scheduled run should sync, or `null` when nothing is due. */
export function planAutoSync(state: SyncState): readonly SyncStep[] | null {
  if (state.mode === 'off') return null;
  if (state.eventCount === 0) return FULL_SYNC;
  if (state.mode === 'empty') return null;
  const interval = state.mode === 'daily' ? DAY_MS : 7 * DAY_MS;
  if (state.lastSyncAt && state.now.getTime() - state.lastSyncAt.getTime() < interval) return null;
  const registryDue =
    !state.lastRegistryAt || state.now.getTime() - state.lastRegistryAt.getTime() >= REGISTRY_REFRESH_MS;
  return registryDue ? ['opensky-aircraft', ...UPDATE_SYNC] : UPDATE_SYNC;
}

async function acquireLease(db: Database, holder: string): Promise<boolean> {
  const result = await db.query(
    `INSERT INTO archive_meta (key, value) VALUES ('sync:lease', jsonb_build_object('holder', $1::text, 'expiresAt', $2::text))
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
     WHERE (archive_meta.value->>'expiresAt')::timestamptz < now() OR archive_meta.value->>'holder' = $1::text
     RETURNING key`,
    [holder, new Date(Date.now() + LEASE_MS).toISOString()],
  );
  return result.rows.length > 0;
}

async function releaseLease(db: Database, holder: string): Promise<void> {
  await db.query(`DELETE FROM archive_meta WHERE key = 'sync:lease' AND value->>'holder' = $1`, [holder]);
}

export async function readSyncState(db: Database, mode: AutoSyncMode, now = new Date()): Promise<SyncState> {
  const [count, last, registry] = await Promise.all([
    db.query<{ count: number }>('SELECT count(*)::int AS count FROM events'),
    readMeta<{ finishedAt: string }>(db, 'sync:last'),
    readMeta<{ finishedAt: string }>(db, 'sync:opensky-aircraft'),
  ]);
  return {
    mode,
    eventCount: count.rows[0]?.count ?? 0,
    lastSyncAt: last ? new Date(last.finishedAt) : null,
    lastRegistryAt: registry ? new Date(registry.finishedAt) : null,
    now,
  };
}

export interface AutoSyncOptions {
  db: Database;
  mode: AutoSyncMode;
  userAgent: string;
  cacheDir?: string;
  log: IngestLogger;
  checkIntervalMs?: number;
  onStatus?: (status: { running: boolean; step: SyncStep | null; processed: number; stage: string }) => void;
  onComplete?: (report: SyncReport) => void;
}

/**
 * Keeps the archive current without operator involvement: an empty archive is built from
 * every free source, then the sources that publish new records are re-synced on the
 * configured interval. A lease row in `archive_meta` keeps concurrent instances from
 * syncing at the same time.
 */
export class AutoSync {
  private readonly holder = randomUUID();
  private readonly controller = new AbortController();
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<SyncReport | null> | null = null;

  constructor(private readonly options: AutoSyncOptions) {}

  start(): void {
    if (this.options.mode === 'off') return;
    void this.check();
    this.timer = setInterval(() => void this.check(), this.options.checkIntervalMs ?? 60 * 60 * 1000);
    this.timer.unref();
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.controller.abort();
    await this.running?.catch(() => undefined);
  }

  /** Runs a sync now if one is due, or with an explicit plan regardless of schedule. */
  check(force?: readonly SyncStep[]): Promise<SyncReport | null> {
    if (this.running) return this.running;
    this.running = this.run(force).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  isRunning(): boolean {
    return this.running !== null;
  }

  private async run(force?: readonly SyncStep[]): Promise<SyncReport | null> {
    const { db, log } = this.options;
    const steps = force ?? planAutoSync(await readSyncState(db, this.options.mode));
    if (!steps || steps.length === 0) return null;
    if (!(await acquireLease(db, this.holder))) return null;

    log.info(`sync: starting ${steps.join(', ')}`);
    let current: SyncStep | null = null;
    try {
      const report = await runSyncPlan(steps, {
        db,
        userAgent: this.options.userAgent,
        cacheDir: this.options.cacheDir,
        signal: this.controller.signal,
        log,
        onStep: (step) => {
          current = step;
          this.options.onStatus?.({ running: true, step, processed: 0, stage: 'Starting' });
        },
        onProgress: (processed, stage) => this.options.onStatus?.({ running: true, step: current, processed, stage }),
      });
      log.info(
        `sync: finished ${report.completed.length} of ${steps.length} sources` +
          (report.failed.length > 0 ? `; failed: ${report.failed.map((item) => item.step).join(', ')}` : ''),
      );
      this.options.onComplete?.(report);
      return report;
    } finally {
      this.options.onStatus?.({ running: false, step: null, processed: 0, stage: 'Idle' });
      await releaseLease(db, this.holder).catch(() => undefined);
    }
  }
}
