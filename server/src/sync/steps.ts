import type { Database } from '../db/database';
import { createAdapter } from '../ingest/adapters';
import { download } from '../ingest/download';
import { importAirports } from '../ingest/importAirports';
import { runIngest, type IngestLogger } from '../ingest/pipeline';
import { importOpenSkyRegistry } from '../ingest/registry';
import { enrichWikipediaSummaries } from '../ingest/wikipedia';
import { writeMeta } from './meta';

export const OURAIRPORTS_URL = 'https://davidmegginson.github.io/ourairports-data/airports.csv';

export const SYNC_STEPS = [
  'airports',
  'opensky-aircraft',
  'wikidata',
  'wikipedia-summaries',
  'ntsb',
  'ntsb-pre2008',
] as const;
export type SyncStep = (typeof SYNC_STEPS)[number];

/**
 * Order for a first full build. Reference data comes first so accident records are
 * geocoded and enriched as they are ingested instead of being backfilled afterwards.
 */
export const FULL_SYNC: readonly SyncStep[] = [
  'airports',
  'opensky-aircraft',
  'wikidata',
  'wikipedia-summaries',
  'ntsb',
  'ntsb-pre2008',
];

/** Sources that publish new records regularly; the frozen pre-2008 NTSB archive is excluded. */
export const UPDATE_SYNC: readonly SyncStep[] = ['wikidata', 'wikipedia-summaries', 'ntsb'];

export const STEP_LABELS: Record<SyncStep, string> = {
  airports: 'Airports',
  'opensky-aircraft': 'OpenSky aircraft registry',
  wikidata: 'Wikidata',
  'wikipedia-summaries': 'Wikipedia summaries',
  ntsb: 'NTSB, 2008 to present',
  'ntsb-pre2008': 'NTSB, earlier years',
};

export interface StepContext {
  db: Database;
  userAgent: string;
  cacheDir?: string;
  signal?: AbortSignal;
  log: IngestLogger;
  file?: string;
  onProgress?: (processed: number, stage: string) => void;
}

export interface StepResult {
  step: SyncStep;
  processed: number;
  inserted: number;
  merged: number;
}

export function isSyncStep(value: unknown): value is SyncStep {
  return typeof value === 'string' && (SYNC_STEPS as readonly string[]).includes(value);
}

/** Runs one source end to end and records when it last completed in `archive_meta`. */
export async function runSyncStep(step: SyncStep, context: StepContext): Promise<StepResult> {
  const { db, userAgent, cacheDir, signal, log, file } = context;
  let result: StepResult = { step, processed: 0, inserted: 0, merged: 0 };

  switch (step) {
    case 'airports': {
      const path = file ?? (await download(OURAIRPORTS_URL, { userAgent, cacheDir, signal, log }));
      const count = await importAirports(db, path, log.info);
      result = { ...result, processed: count };
      break;
    }
    case 'wikipedia-summaries': {
      const filled = await enrichWikipediaSummaries(
        db,
        { userAgent, signal, onProgress: (done, total) => context.onProgress?.(done, `Summaries ${done} of ${total}`) },
        log,
      );
      result = { ...result, processed: filled };
      break;
    }
    case 'opensky-aircraft': {
      const imported = await importOpenSkyRegistry(
        db,
        { file, cacheDir, userAgent, signal, onProgress: (count) => context.onProgress?.(count, 'Aircraft registry') },
        log,
      );
      result = { ...result, processed: imported.aircraft };
      break;
    }
    default: {
      const adapter = createAdapter(step === 'ntsb-pre2008' ? 'ntsb' : step)!;
      const files: Record<string, string> = {};
      if (file)
        files[file.toLowerCase().endsWith('.mdb') ? 'mdb' : file.toLowerCase().endsWith('.zip') ? 'zip' : 'file'] =
          file;
      const flags: Record<string, string> = {};
      if (cacheDir) flags.cacheDir = cacheDir;
      if (step === 'ntsb-pre2008') flags.dataset = 'pre2008';
      const counters = await runIngest(db, adapter, { files, flags, userAgent, signal, log }, log, {
        onProgress: (progress) =>
          context.onProgress?.(
            progress.seen,
            progress.stage === 'cross-referencing' ? 'Cross-referencing sources' : STEP_LABELS[step],
          ),
      });
      result = {
        ...result,
        processed: counters.seen,
        inserted: counters.inserted,
        merged: counters.merged + counters.crossMerged,
      };
    }
  }

  await writeMeta(db, `sync:${step}`, { finishedAt: new Date().toISOString(), ...result });
  return result;
}

export interface SyncReport {
  completed: StepResult[];
  failed: Array<{ step: SyncStep; message: string }>;
}

/** Runs several steps in order. A failing source is reported and skipped so the others still sync. */
export async function runSyncPlan(
  steps: readonly SyncStep[],
  context: Omit<StepContext, 'file'> & { onStep?: (step: SyncStep, index: number) => void },
): Promise<SyncReport> {
  const report: SyncReport = { completed: [], failed: [] };
  for (const [index, step] of steps.entries()) {
    if (context.signal?.aborted) throw new Error('Sync cancelled');
    context.onStep?.(step, index);
    try {
      report.completed.push(await runSyncStep(step, context));
    } catch (error) {
      if (context.signal?.aborted) throw error;
      const message = error instanceof Error ? error.message : String(error);
      context.log.warn(`${step}: ${message}`);
      report.failed.push({ step, message });
    }
  }
  await writeMeta(context.db, 'sync:last', {
    finishedAt: new Date().toISOString(),
    steps,
    failed: report.failed,
  });
  return report;
}
