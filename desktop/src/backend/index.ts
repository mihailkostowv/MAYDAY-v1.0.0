import { mkdirSync } from 'node:fs';
import path from 'node:path';
import {
  ArchiveCache,
  AutoSync,
  buildApp,
  FULL_SYNC,
  loadConfig,
  readMeta,
  STEP_LABELS,
  UPDATE_SYNC,
  writeMeta,
  type Database,
} from '@mayday/server/embedded';
import { AUTO_SYNC_ID, type ArchiveSettings, type BackendMessage, type BackendRequest } from '../ipc';
import { ImportQueue } from './imports';
import { openDatabase } from './openDatabase';

interface ParentPort {
  postMessage(message: BackendMessage): void;
  on(event: 'message', listener: (event: { data: BackendRequest }) => void): void;
}

const parentPort = (process as unknown as { parentPort: ParentPort }).parentPort;
const send = (message: BackendMessage) => parentPort.postMessage(message);
const SYNC_CHECK_INTERVAL_MS = 60 * 60 * 1000;
const FIRST_CHECK_DELAY_MS = 15_000;

async function readSettings(db: Database): Promise<ArchiveSettings> {
  const [autoUpdate, last, snapshot] = await Promise.all([
    readMeta<boolean>(db, 'settings:auto-update'),
    readMeta<{ finishedAt: string }>(db, 'sync:last'),
    readMeta<{ builtAt: string }>(db, 'snapshot'),
  ]);
  return {
    autoUpdate: autoUpdate ?? true,
    lastSyncAt: last?.finishedAt ?? null,
    snapshotBuiltAt: snapshot?.builtAt ?? null,
  };
}

async function main(): Promise<void> {
  const dataDir = process.env.MAYDAY_DATA_DIR;
  const resources = process.env.MAYDAY_RESOURCES;
  if (!dataDir || !resources) throw new Error('MAYDAY_DATA_DIR and MAYDAY_RESOURCES must be set');

  const databaseDir = path.join(dataDir, 'archive');
  const cacheDir = path.join(dataDir, 'cache');
  mkdirSync(cacheDir, { recursive: true });

  const { db } = await openDatabase({
    dataDir: databaseDir,
    migrationsDir: path.join(resources, 'migrations'),
    snapshot: path.join(resources, 'snapshot', 'archive.tar.gz'),
  });

  const config = loadConfig({
    NODE_ENV: 'production',
    LOG_LEVEL: 'warn',
    CORS_ORIGIN: '*',
    RATE_LIMIT_PER_MINUTE: '100000',
    HTTP_CACHE_SECONDS: '0',
    STATIC_DIR: path.join(resources, 'renderer'),
  });
  const cache = new ArchiveCache(db, 2_000);
  const app = await buildApp({ config, db, cache });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const userAgent = process.env.MAYDAY_USER_AGENT ?? 'MAYDAY-Desktop/1.0';

  const imports = new ImportQueue({
    db,
    cacheDir,
    userAgent,
    onStatus: (status) => send({ type: 'import:status', status }),
    onDataChanged: () => cache.invalidate(),
  });

  const createSync = async () => {
    const settings = await readSettings(db);
    let processed = 0;
    return new AutoSync({
      db,
      mode: settings.autoUpdate ? 'weekly' : 'empty',
      userAgent,
      cacheDir,
      log: { info: () => undefined, warn: () => undefined },
      onStatus: (status) => {
        if (!status.running) return;
        processed = status.processed;
        imports.emit({
          id: AUTO_SYNC_ID,
          kind: 'sync',
          state: 'running',
          stage: status.step ? `${STEP_LABELS[status.step]} · ${status.stage}` : status.stage,
          processed,
          message: null,
        });
        if (status.processed === 0) cache.invalidate();
      },
      onComplete: (report) => {
        cache.invalidate();
        const failed = report.failed.map((item) => STEP_LABELS[item.step]).join(', ');
        imports.emit({
          id: AUTO_SYNC_ID,
          kind: 'sync',
          state: report.failed.length > 0 && report.completed.length === 0 ? 'failed' : 'succeeded',
          stage: 'Complete',
          processed: 0,
          message: failed
            ? `Updated ${report.completed.length} sources. Could not reach: ${failed}.`
            : `Updated ${report.completed.length} sources.`,
        });
      },
    });
  };

  const runScheduledSync = (force?: boolean) =>
    imports.enqueue(async () => {
      const sync = await createSync();
      const empty = (await db.query<{ present: boolean }>('SELECT NOT EXISTS (SELECT 1 FROM events) AS present'))
        .rows[0]?.present;
      const plan = force ? (empty ? FULL_SYNC : UPDATE_SYNC) : undefined;
      return sync.check(plan).catch((error: unknown) => {
        imports.emit({
          id: AUTO_SYNC_ID,
          kind: 'sync',
          state: 'failed',
          stage: 'Stopped',
          processed: 0,
          message: error instanceof Error ? error.message : String(error),
        });
        return null;
      });
    });

  setTimeout(() => void runScheduledSync(), FIRST_CHECK_DELAY_MS).unref();
  setInterval(() => void runScheduledSync(), SYNC_CHECK_INTERVAL_MS).unref();

  const reply = (id: string, work: Promise<unknown> | unknown) =>
    Promise.resolve(work)
      .then((value) => send({ type: 'reply', id, error: null, value }))
      .catch((error: unknown) => send({ type: 'reply', id, error: (error as Error).message }));

  parentPort.on('message', ({ data }) => {
    switch (data.type) {
      case 'import:start':
        imports.start(data.id, data.request);
        void reply(data.id, null);
        break;
      case 'import:cancel':
        imports.cancel(data.id);
        void reply(data.id, null);
        break;
      case 'import:list':
        void reply(data.id, imports.list());
        break;
      case 'source:purge':
        void reply(data.id, imports.purge(data.source));
        break;
      case 'settings:get':
        void reply(data.id, readSettings(db));
        break;
      case 'settings:set':
        void reply(
          data.id,
          (async () => {
            if (typeof data.settings.autoUpdate === 'boolean') {
              await writeMeta(db, 'settings:auto-update', data.settings.autoUpdate);
            }
            return readSettings(db);
          })(),
        );
        break;
      case 'sync:now':
        void runScheduledSync(true);
        void reply(data.id, null);
        break;
      case 'shutdown':
        void app
          .close()
          .then(() => db.close())
          .finally(() => process.exit(0));
        break;
    }
  });

  send({ type: 'ready', port });
}

main().catch((error: unknown) => {
  send({ type: 'fatal', message: error instanceof Error ? (error.stack ?? error.message) : String(error) });
  process.exit(1);
});
