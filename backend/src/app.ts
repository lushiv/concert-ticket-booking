import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyError, type FastifyServerOptions } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import { config } from './config.js';
import { bookingsRoutes } from './modules/bookings/bookings.routes.js';
import { demoRoutes } from './modules/demo/demo.routes.js';
import { eventsRoutes } from './modules/events/events.routes.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { AppError } from './shared/errors.js';
import { apiDescription } from './swagger.js';

export function buildApp(options: FastifyServerOptions = {}) {
  const app = Fastify(options);

  // The same zod schemas validate requests, shape responses and generate the Swagger docs.
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.register(swagger, {
    openapi: {
      info: { title: 'Concert Ticket Booking API', version: '1.0.0', description: apiDescription },
      tags: [
        { name: 'Events', description: 'Catalog and availability' },
        { name: 'Bookings', description: 'Reserve → pay → confirm' },
        { name: 'Health', description: 'Liveness and readiness probes' },
      ],
    },
    transform: jsonSchemaTransform,
  });
  app.register(swaggerUi, { routePrefix: '/docs' });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: { code: error.code, message: error.message, details: error.details },
      });
    }
    if (hasZodFastifySchemaValidationErrors(error)) {
      const issues = error.validation.map((issue) => ({
        path: `${error.validationContext}${issue.instancePath}`,
        message: issue.message,
      }));
      return reply
        .status(400)
        .send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid request', details: { issues } } });
    }
    // Fastify's own client errors, e.g. malformed JSON or wrong content type.
    if (error.statusCode && error.statusCode < 500) {
      return reply.status(error.statusCode).send({ error: { code: error.code, message: error.message } });
    }
    request.log.error(error);
    return reply.status(500).send({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' } });
  });

  app.register(healthRoutes);
  app.register(eventsRoutes);
  app.register(bookingsRoutes);
  if (config.DEMO_RESET) app.register(demoRoutes);

  return app;
}
