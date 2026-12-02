import { buildApp } from './app';
import { config } from './config';
import { ArchiveCache } from './lib/archiveCache';
import { db } from './db/connection';
import { AutoSync } from './sync/scheduler';

async function main(): Promise<void> {
  const cache = new ArchiveCache(db);
  const app = await buildApp({ config, db, cache });
  const sync = new AutoSync({
    db,
    mode: config.AUTO_SYNC,
    userAgent: config.INGEST_USER_AGENT,
    cacheDir: config.SYNC_CACHE_DIR,
    log: { info: (message) => app.log.info(message), warn: (message) => app.log.warn(message) },
    onComplete: () => cache.invalidate(),
  });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'shutting down');
    try {
      await sync.stop();
      await app.close();
      await db.close();
      process.exit(0);
    } catch (error) {
      app.log.error(error);
      process.exit(1);
    }
  };

  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ host: config.HOST, port: config.PORT });
  sync.start();
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
