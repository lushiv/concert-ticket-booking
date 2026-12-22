import Fastify, { type FastifyServerOptions } from 'fastify';
import { ZodError } from 'zod';
import { pool } from './db/pool.js';
import { bookingsRoutes } from './modules/bookings/bookings.routes.js';
import { eventsRoutes } from './modules/events/events.routes.js';
import { AppError } from './shared/errors.js';

export function buildApp(options: FastifyServerOptions = {}) {
  const app = Fastify(options);

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: { code: error.code, message: error.message, details: error.details },
      });
    }
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: { code: 'VALIDATION_ERROR', message: 'Invalid request', details: { issues: error.issues } },
      });
    }
    request.log.error(error);
    return reply.status(500).send({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' } });
  });

  app.get('/health', async () => ({ status: 'ok' }));
  app.get('/ready', async () => {
    await pool.query('SELECT 1');
    return { status: 'ready' };
  });

  app.register(eventsRoutes);
  app.register(bookingsRoutes);

  return app;
}
