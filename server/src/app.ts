import compress from '@fastify/compress';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Config } from './config';
import type { Database } from './db/database';
import { ArchiveCache } from './lib/archiveCache';
import { archiveRoutes } from './routes/archive';
import { eventRoutes } from './routes/events';
import { healthRoutes } from './routes/health';

export interface AppDependencies {
  config: Config;
  db: Database;
  cache?: ArchiveCache;
}

export async function buildApp({
  config,
  db,
  cache = new ArchiveCache(db),
}: AppDependencies): Promise<FastifyInstance> {
  const app = Fastify({
    logger:
      config.NODE_ENV === 'development'
        ? { level: config.LOG_LEVEL, transport: { target: 'pino-pretty', options: { singleLine: true } } }
        : { level: config.LOG_LEVEL },
    trustProxy: true,
  });

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, {
    origin: config.CORS_ORIGIN === '*' ? true : config.CORS_ORIGIN.split(',').map((origin) => origin.trim()),
    methods: ['GET', 'HEAD', 'OPTIONS'],
  });
  await app.register(compress, { global: true, threshold: 1024, encodings: ['br', 'gzip'] });
  await app.register(rateLimit, { max: config.RATE_LIMIT_PER_MINUTE, timeWindow: '1 minute' });

  app.setErrorHandler((error, request, reply) => {
    const statusCode = (error as { statusCode?: number }).statusCode ?? 500;
    if (statusCode >= 500) request.log.error(error);
    void reply.code(statusCode).send({
      error: statusCode >= 500 ? 'internal_error' : 'request_error',
      message: statusCode >= 500 ? 'Unexpected server error' : (error as Error).message,
    });
  });

  const staticRoot = config.STATIC_DIR ? path.resolve(config.STATIC_DIR) : null;
  if (staticRoot) {
    await app.register(fastifyStatic, {
      root: staticRoot,
      wildcard: false,
      setHeaders: (response, filePath) => {
        const immutable = filePath.includes(`${path.sep}assets${path.sep}`);
        response.header('Cache-Control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    });
  }

  app.setNotFoundHandler((request, reply) => {
    const wantsPage =
      request.method === 'GET' && !request.url.startsWith('/api/') && request.headers.accept?.includes('text/html');
    if (staticRoot && wantsPage) return reply.header('Cache-Control', 'no-cache').sendFile('index.html');
    return reply.code(404).send({ error: 'not_found', message: 'Route not found' });
  });

  await app.register(
    async (api) => {
      await api.register(healthRoutes, { db });
      await api.register(archiveRoutes, { cache, maxAge: config.HTTP_CACHE_SECONDS });
      await api.register(eventRoutes, { db, maxAge: config.HTTP_CACHE_SECONDS });
    },
    { prefix: '/api' },
  );

  return app;
}
