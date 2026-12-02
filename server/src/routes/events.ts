import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { Database } from '../db/database';
import { filterQuerySchema, listQuerySchema } from '../lib/filters';
import { getEventDetail, listEvents, matchMappedEventIds } from '../repositories/events';
import { cacheControl } from './cacheControl';
import { parseOrReply } from './validation';

interface EventRoutesOptions {
  db: Database;
  maxAge: number;
}

const idParams = z.object({ id: z.coerce.number().int().positive() });

export const eventRoutes: FastifyPluginAsync<EventRoutesOptions> = async (app, { db, maxAge }) => {
  app.get('/events', async (request, reply) => {
    const query = parseOrReply(listQuerySchema, request.query, reply);
    if (!query) return reply;
    const { cursor, limit, ...filters } = query;
    reply.header('Cache-Control', cacheControl(maxAge, 0.5));
    return listEvents(db, filters, { cursor, limit });
  });

  app.get('/events/match', async (request, reply) => {
    const filters = parseOrReply(filterQuerySchema, request.query, reply);
    if (!filters) return reply;
    reply.header('Cache-Control', cacheControl(maxAge));
    return matchMappedEventIds(db, filters);
  });

  app.get('/events/:id', async (request, reply) => {
    const params = parseOrReply(idParams, request.params, reply);
    if (!params) return reply;
    const detail = await getEventDetail(db, params.id);
    if (!detail) {
      return reply.code(404).send({ error: 'not_found', message: `Event ${params.id} does not exist` });
    }
    reply.header('Cache-Control', cacheControl(maxAge, 5));
    return detail;
  });
};
