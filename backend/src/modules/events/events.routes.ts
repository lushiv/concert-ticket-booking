import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { MAX_TICKETS_PER_TIER } from '../../config.js';
import { notFound } from '../../shared/errors.js';
import { findEventById, findEvents, findTierAvailability } from './events.repository.js';

const eventParamsSchema = z.object({ eventId: z.uuid() });

export async function eventsRoutes(app: FastifyInstance) {
  app.get('/api/events', async () => findEvents());

  app.get('/api/events/:eventId', async (request) => {
    const { eventId } = eventParamsSchema.parse(request.params);
    const event = await findEventById(eventId);
    if (!event) throw notFound('Event');

    const tiers = await findTierAvailability(eventId);
    return { ...event, maxTicketsPerTier: MAX_TICKETS_PER_TIER, tiers };
  });
}
