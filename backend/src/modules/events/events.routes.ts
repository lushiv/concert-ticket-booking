import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { MAX_TICKETS_PER_TIER } from '../../config.js';
import { errorResponse, notFound, validationErrorResponse } from '../../shared/errors.js';
import { findAvailableTickets, findEventById, findEvents, findTierAvailability } from './events.repository.js';
import {
  availableTicketsQuerySchema,
  availableTicketsSchema,
  eventDetailsSchema,
  eventListSchema,
  eventParamsSchema,
} from './events.schemas.js';

const eventNotFoundResponse = errorResponse('Event does not exist', 'NOT_FOUND', 'Event not found');

export async function eventsRoutes(fastify: FastifyInstance) {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/api/events',
    {
      schema: {
        tags: ['Events'],
        summary: 'List events',
        description: 'Start here: take an event `id` for the other calls.',
        response: { 200: eventListSchema },
      },
    },
    async () => findEvents(),
  );

  app.get(
    '/api/events/:eventId',
    {
      schema: {
        tags: ['Events'],
        summary: 'Event with ticket tiers, prices and availability per tier',
        params: eventParamsSchema,
        response: { 200: eventDetailsSchema, 400: validationErrorResponse, 404: eventNotFoundResponse },
      },
    },
    async (request) => {
      const { eventId } = request.params;
      const event = await findEventById(eventId);
      if (!event) throw notFound('Event');

      const tiers = await findTierAvailability(eventId);
      return { ...event, maxTicketsPerTier: MAX_TICKETS_PER_TIER, tiers };
    },
  );

  app.get(
    '/api/events/:eventId/tickets',
    {
      schema: {
        tags: ['Events'],
        summary: 'List individual available tickets (paginated)',
        description: 'Tickets are picked automatically when booking; this list is for browsing.',
        params: eventParamsSchema,
        querystring: availableTicketsQuerySchema,
        response: { 200: availableTicketsSchema, 400: validationErrorResponse, 404: eventNotFoundResponse },
      },
    },
    async (request) => {
      const { eventId } = request.params;
      if (!(await findEventById(eventId))) throw notFound('Event');
      return findAvailableTickets(eventId, request.query);
    },
  );
}
