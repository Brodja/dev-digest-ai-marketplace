import Fastify from 'fastify';
import { toErrorResponse } from './errors.js';
import { registerHooks } from './routes/hooks.js';

export function buildApp() {
  const app = Fastify({ logger: true });
  app.setErrorHandler((err, _request, reply) => {
    const { status, body } = toErrorResponse(err);
    return reply.code(status).send(body);
  });
  registerHooks(app);
  return app;
}
