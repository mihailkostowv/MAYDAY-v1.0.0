import type { FastifyReply } from 'fastify';
import type { z } from 'zod';

export function parseOrReply<T extends z.ZodType>(schema: T, input: unknown, reply: FastifyReply): z.infer<T> | null {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const message = result.error.issues.map((issue) => `${issue.path.join('.') || 'query'}: ${issue.message}`).join('; ');
  void reply.code(400).send({ error: 'invalid_request', message });
  return null;
}
