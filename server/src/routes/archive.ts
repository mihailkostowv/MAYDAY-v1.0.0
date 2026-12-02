import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type { ArchiveCache, EncodedBody } from '../lib/archiveCache';
import { cacheControl } from './cacheControl';

interface ArchiveRoutesOptions {
  cache: ArchiveCache;
  maxAge: number;
}

type Encoding = 'br' | 'gzip' | 'identity';

function negotiateEncoding(request: FastifyRequest): Encoding {
  const header = request.headers['accept-encoding'];
  const accepted = (Array.isArray(header) ? header.join(',') : (header ?? '')).toLowerCase();
  if (/\bbr\b/.test(accepted)) return 'br';
  if (/\bgzip\b/.test(accepted)) return 'gzip';
  return 'identity';
}

function bodyFor(encoded: EncodedBody, encoding: Encoding): Buffer {
  if (encoding === 'br') return encoded.brotli;
  if (encoding === 'gzip') return encoded.gzip;
  return encoded.identity;
}

export const archiveRoutes: FastifyPluginAsync<ArchiveRoutesOptions> = async (app, { cache, maxAge }) => {
  app.get('/points', { compress: false }, async (request, reply) => {
    const snapshot = await cache.get();
    const { points } = snapshot;
    reply.header('ETag', points.etag);
    reply.header('Cache-Control', cacheControl(maxAge));
    reply.header('Vary', 'Accept-Encoding');
    if (request.headers['if-none-match'] === points.etag) return reply.code(304).send();

    const encoding = negotiateEncoding(request);
    if (encoding !== 'identity') reply.header('Content-Encoding', encoding);
    return reply.type('application/json; charset=utf-8').send(bodyFor(points, encoding));
  });

  app.get('/stats', async (request, reply) => {
    const snapshot = await cache.get();
    const etag = `"stats-${snapshot.version}"`;
    reply.header('ETag', etag);
    reply.header('Cache-Control', cacheControl(maxAge));
    if (request.headers['if-none-match'] === etag) return reply.code(304).send();
    return snapshot.stats;
  });
};
