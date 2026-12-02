import type { Database } from '../db/database';
import { AirportResolver } from './airports';
import { crossReferenceEvents } from './dedupe/crossReference';
import { decideMatch, type MatchSubject } from './dedupe/matcher';
import { resolveEvents } from './dedupe/resolve';
import { AircraftRegistry } from './registry';
import {
  createEventShell,
  deleteOrphanEvents,
  findCandidates,
  finishRun,
  flagForReview,
  getSource,
  linkRecord,
  startRun,
  upsertRecord,
  type RunCounters,
} from './store';
import type { AdapterOptions, NormalizedRecord, SourceAdapter } from './types';

export interface IngestLogger {
  info(message: string): void;
  warn(message: string): void;
}

export interface IngestProgress {
  source: string;
  stage: 'reading' | 'cross-referencing' | 'done';
  seen: number;
  inserted: number;
  merged: number;
}

export interface IngestRunOptions {
  onProgress?: (progress: IngestProgress) => void;
}

export interface IngestResult extends RunCounters {
  crossMerged: number;
  crossFlagged: number;
}

const BATCH_SIZE = 250;
const ANALYZE_EVERY = 2500;

/**
 * Refreshes planner statistics. Embedded PostgreSQL has no autovacuum, so without this
 * the planner keeps estimates from when the tables were empty while an import grows them.
 */
export async function refreshStatistics(db: Database): Promise<void> {
  await db.query('ANALYZE events, source_records');
}

function toSubject(record: NormalizedRecord): MatchSubject {
  return {
    occurredOn: record.occurredOn,
    datePrecision: record.datePrecision,
    kind: record.kind,
    lon: record.location?.lon ?? null,
    lat: record.location?.lat ?? null,
    countryCode: record.countryCode,
    registration: record.registration,
    aircraftFamily: record.aircraftFamily,
    operator: record.operator,
    flightNumber: record.flightNumber,
    fatalities: record.fatalities,
  };
}

interface BatchContext {
  db: Database;
  sourceId: number;
  runId: number;
  airports: AirportResolver;
  registry: AircraftRegistry;
  counters: RunCounters;
}

async function processBatch(batch: NormalizedRecord[], context: BatchContext): Promise<void> {
  await context.airports.enrich(batch);
  await context.registry.enrich(batch);

  await context.db.transaction(async (tx) => {
    const dirty = new Set<number>();

    for (const record of batch) {
      const upserted = await upsertRecord(tx, context.sourceId, context.runId, record);
      if (!upserted) {
        context.counters.unchanged += 1;
        continue;
      }
      if (upserted.inserted) context.counters.inserted += 1;
      else context.counters.updated += 1;

      if (upserted.eventId !== null) {
        dirty.add(upserted.eventId);
        continue;
      }

      const candidates = await findCandidates(tx, context.sourceId, record);
      const decision = decideMatch(toSubject(record), candidates);

      if (decision.action === 'merge') {
        await linkRecord(tx, upserted.recordId, decision.candidate.eventId, 'merged', decision.result);
        dirty.add(decision.candidate.eventId);
        context.counters.merged += 1;
        continue;
      }

      const eventId = await createEventShell(tx, record);
      await linkRecord(tx, upserted.recordId, eventId, 'created', null);
      dirty.add(eventId);

      if (decision.action === 'review') {
        await flagForReview(tx, upserted.recordId, decision.candidate.eventId, decision.result);
        context.counters.flagged += 1;
      }
    }

    await resolveEvents(tx, dirty);
  });
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new Error('Import cancelled');
}

/**
 * Streams records from an adapter through normalisation, enrichment and matching, then
 * cross-references every event the run touched against the rest of the archive.
 */
export async function runIngest<Raw>(
  db: Database,
  adapter: SourceAdapter<Raw>,
  options: AdapterOptions,
  log: IngestLogger,
  runOptions: IngestRunOptions = {},
): Promise<IngestResult> {
  const source = await getSource(db, adapter.source);
  const runId = await startRun(db, source.id, { files: options.files, flags: options.flags });
  const counters: RunCounters = { seen: 0, inserted: 0, updated: 0, unchanged: 0, skipped: 0, merged: 0, flagged: 0 };
  const context: BatchContext = {
    db,
    sourceId: source.id,
    runId,
    airports: new AirportResolver(db),
    registry: new AircraftRegistry(db),
    counters,
  };
  const skipReasons = new Map<string, number>();
  const startedAt = new Date();
  const report = (stage: IngestProgress['stage']) =>
    runOptions.onProgress?.({
      source: adapter.source,
      stage,
      seen: counters.seen,
      inserted: counters.inserted,
      merged: counters.merged,
    });

  let batch: NormalizedRecord[] = [];
  let analyzedAt = 0;
  try {
    await refreshStatistics(db);
    report('reading');
    for await (const raw of adapter.read(options)) {
      counters.seen += 1;
      const result = adapter.normalize(raw);
      if (!result.ok) {
        counters.skipped += 1;
        skipReasons.set(result.reason, (skipReasons.get(result.reason) ?? 0) + 1);
        continue;
      }
      batch.push(result.record);
      if (batch.length >= BATCH_SIZE) {
        throwIfAborted(options.signal);
        await processBatch(batch, context);
        batch = [];
        if (counters.seen - analyzedAt >= ANALYZE_EVERY) {
          analyzedAt = counters.seen;
          await refreshStatistics(db);
        }
        report('reading');
        if (counters.seen % (BATCH_SIZE * 20) < BATCH_SIZE) {
          log.info(`${adapter.source}: ${counters.seen.toLocaleString('en-US')} records processed`);
        }
      }
    }
    if (batch.length > 0) await processBatch(batch, context);

    report('cross-referencing');
    await refreshStatistics(db);
    const cross = await crossReferenceEvents(db, log, { touchedSince: startedAt, signal: options.signal });
    const removed = await deleteOrphanEvents(db);
    await finishRun(db, runId, counters, null);

    const seconds = ((Date.now() - startedAt.getTime()) / 1000).toFixed(1);
    log.info(
      `${adapter.source}: done in ${seconds}s - seen ${counters.seen}, inserted ${counters.inserted}, ` +
        `updated ${counters.updated}, unchanged ${counters.unchanged}, merged ${counters.merged}, ` +
        `flagged ${counters.flagged}, skipped ${counters.skipped}, cross-source merges ${cross.merged}` +
        (removed > 0 ? `, removed ${removed} orphaned events` : ''),
    );
    for (const [reason, count] of [...skipReasons].sort((a, b) => b[1] - a[1]).slice(0, 8)) {
      log.warn(`${adapter.source}: skipped ${count} - ${reason}`);
    }
    report('done');
    return { ...counters, crossMerged: cross.merged, crossFlagged: cross.flagged };
  } catch (error) {
    await finishRun(db, runId, counters, error instanceof Error ? error.message : String(error));
    throw error;
  }
}
