import {
  createAdapter,
  isSyncStep,
  purgeSource,
  resolveEvents,
  runIngest,
  runSyncStep,
  type Database,
} from '@mayday/server/embedded';
import { CSV_SOURCES, type ImportRequest, type ImportStatus } from '../ipc';

export interface ImportContext {
  db: Database;
  cacheDir: string;
  userAgent: string;
  onStatus: (status: ImportStatus) => void;
  onDataChanged: () => void;
}

/**
 * Runs one import at a time against the embedded database. PGlite is single-connection,
 * so serialising imports avoids long lock waits for the API serving the window.
 */
export class ImportQueue {
  private readonly controllers = new Map<string, AbortController>();
  private readonly latest = new Map<string, ImportStatus>();
  private tail: Promise<void> = Promise.resolve();

  constructor(private readonly context: ImportContext) {}

  start(id: string, request: ImportRequest): void {
    const controller = new AbortController();
    this.controllers.set(id, controller);
    this.emit({ id, kind: request.kind, state: 'running', stage: 'Queued', processed: 0, message: null });
    this.tail = this.tail.then(() => this.run(id, request, controller.signal)).catch(() => undefined);
  }

  /** Queues arbitrary work behind running imports, used by scheduled syncs. */
  enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task);
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  cancel(id: string): void {
    this.controllers.get(id)?.abort();
  }

  list(): ImportStatus[] {
    return [...this.latest.values()];
  }

  emit(status: ImportStatus): void {
    this.latest.set(status.id, status);
    this.context.onStatus(status);
  }

  async purge(source: string): Promise<void> {
    await this.enqueue(async () => {
      const remaining = await purgeSource(this.context.db, source, () => undefined);
      if (remaining.length > 0) await this.context.db.transaction((tx) => resolveEvents(tx, remaining));
    });
    this.context.onDataChanged();
  }

  private async run(id: string, request: ImportRequest, signal: AbortSignal): Promise<void> {
    const { db, cacheDir, userAgent } = this.context;
    let lastMessage = 'Starting';
    const status = (state: ImportStatus['state'], stage: string, processed: number, message: string | null) =>
      this.emit({ id, kind: request.kind, state, stage, processed, message });
    const log = {
      info: (message: string) => {
        lastMessage = message;
        status('running', message, 0, null);
      },
      warn: (message: string) => {
        lastMessage = message;
      },
    };

    try {
      if (signal.aborted) throw new Error('Import cancelled');
      if (isSyncStep(request.kind)) {
        await runSyncStep(request.kind, {
          db,
          userAgent,
          cacheDir,
          signal,
          log,
          file: request.file,
          onProgress: (processed, stage) => status('running', stage, processed, null),
        });
      } else {
        await this.runSource(request, signal, log, (processed, stage) => status('running', stage, processed, null));
      }
      this.context.onDataChanged();
      status('succeeded', 'Complete', 0, lastMessage);
    } catch (error) {
      this.context.onDataChanged();
      status(
        signal.aborted ? 'cancelled' : 'failed',
        'Stopped',
        0,
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      this.controllers.delete(id);
    }
  }

  private async runSource(
    request: ImportRequest,
    signal: AbortSignal,
    log: { info(message: string): void; warn(message: string): void },
    onProgress: (processed: number, stage: string) => void,
  ): Promise<void> {
    let source: string;
    const files: Record<string, string> = {};
    const flags: Record<string, string> = { cacheDir: this.context.cacheDir };
    if (request.kind === 'csv') {
      if (!request.source || !(CSV_SOURCES as readonly string[]).includes(request.source)) {
        throw new Error('Choose which source the CSV file comes from');
      }
      if (!request.file) throw new Error('Choose a CSV file to import');
      source = request.source;
      files.file = request.file;
    } else if (request.kind === 'synthetic') {
      source = 'synthetic';
      flags.count = '30000';
    } else {
      throw new Error(`Unsupported import "${request.kind}"`);
    }
    const adapter = createAdapter(source);
    if (!adapter) throw new Error(`Unsupported source "${source}"`);
    await runIngest(this.context.db, adapter, { files, flags, userAgent: this.context.userAgent, signal, log }, log, {
      onProgress: (progress) =>
        onProgress(
          progress.seen,
          progress.stage === 'cross-referencing' ? 'Cross-referencing sources' : `Importing ${source}`,
        ),
    });
  }
}
