import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { resetDemoData } from '../../db/seed.js';

// Registered only when DEMO_RESET=true (docker-compose), so testers can start from clean data.
export async function demoRoutes(fastify: FastifyInstance) {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.post(
    '/api/demo/reset',
    {
      schema: {
        tags: ['Demo'],
        summary: 'Reset demo data',
        description:
          'Deletes all bookings and restores the demo concerts. For local testing only: available when the API runs with `DEMO_RESET=true`.',
        response: { 204: z.null().describe('Demo data restored') },
      },
    },
    async (_request, reply) => {
      await resetDemoData();
      return reply.status(204).send(null);
    },
  );
}
