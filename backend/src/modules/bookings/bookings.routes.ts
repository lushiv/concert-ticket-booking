import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { MAX_TICKETS_PER_TIER } from '../../config.js';
import { cancelBooking, createBooking, getBooking, payForBooking } from './bookings.service.js';

const createBookingBodySchema = z.object({
  eventId: z.uuid(),
  items: z
    .array(
      z.object({
        tier: z.enum(['VIP', 'FRONT_ROW', 'GA']),
        quantity: z.number().int().min(1).max(MAX_TICKETS_PER_TIER),
      }),
    )
    .min(1)
    .refine((items) => new Set(items.map((item) => item.tier)).size === items.length, {
      message: 'Each tier can appear only once',
    }),
});

const payBodySchema = z.object({ outcome: z.enum(['SUCCESS', 'FAILURE']) });

const bookingParamsSchema = z.object({ bookingId: z.uuid() });

const userHeadersSchema = z.object({ 'x-user-id': z.string().min(1).max(100) });

const idempotencyHeadersSchema = z.object({ 'idempotency-key': z.string().min(1).max(100) });

// Users are mocked (no auth), so the caller identifies itself with X-User-Id.
function getUserId(request: FastifyRequest): string {
  return userHeadersSchema.parse(request.headers)['x-user-id'];
}

export async function bookingsRoutes(app: FastifyInstance) {
  app.post('/api/bookings', async (request, reply) => {
    const userId = getUserId(request);
    const idempotencyKey = idempotencyHeadersSchema.parse(request.headers)['idempotency-key'];
    const body = createBookingBodySchema.parse(request.body);

    const { booking, replayed } = await createBooking({ userId, idempotencyKey, ...body });
    if (replayed) reply.header('Idempotent-Replayed', 'true');
    return reply.status(201).send(booking);
  });

  app.post('/api/bookings/:bookingId/pay', async (request) => {
    const { bookingId } = bookingParamsSchema.parse(request.params);
    const { outcome } = payBodySchema.parse(request.body);
    return payForBooking({ bookingId, userId: getUserId(request), outcome });
  });

  app.delete('/api/bookings/:bookingId', async (request) => {
    const { bookingId } = bookingParamsSchema.parse(request.params);
    return cancelBooking(bookingId, getUserId(request));
  });

  app.get('/api/bookings/:bookingId', async (request) => {
    const { bookingId } = bookingParamsSchema.parse(request.params);
    return getBooking(bookingId, getUserId(request));
  });
}
