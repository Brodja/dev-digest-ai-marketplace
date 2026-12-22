import type { FastifyInstance } from 'fastify';
import { recordEvent } from '../ledger.js';
import { assertTrusted } from '../lib/trust.js';

export function registerHooks(app: FastifyInstance): void {
  app.post('/hooks/payments', async (request, reply) => {
    assertTrusted(request.headers['x-provider-signature'], request.body);
    await recordEvent(request.body);
    return reply.code(204).send();
  });
}
