import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { validationErrorResponse } from '../../shared/errors.js';
import {
  bookingErrors,
  bookingParamsSchema,
  bookingSchema,
  createBookingBodySchema,
  createBookingHeadersSchema,
  payBodySchema,
  userHeadersSchema,
} from './bookings.schemas.js';
import { cancelBooking, createBooking, getBooking, payForBooking } from './bookings.service.js';

export async function bookingsRoutes(fastify: FastifyInstance) {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.post(
    '/api/bookings',
    {
      schema: {
        tags: ['Bookings'],
        summary: 'Step 1: reserve tickets',
        description:
          'Holds the tickets for a few minutes (see `expiresAt`) while the user pays. ' +
          'All tiers are held or none. Prices come from the server. ' +
          'Retrying with the same `Idempotency-Key` returns the same booking with header `Idempotent-Replayed: true`.',
        headers: createBookingHeadersSchema,
        body: createBookingBodySchema,
        response: {
          201: bookingSchema,
          400: validationErrorResponse,
          404: bookingErrors.eventNotFound,
          409: bookingErrors.insufficientInventory,
          422: bookingErrors.idempotencyKeyReused,
        },
      },
    },
    async (request, reply) => {
      const { booking, replayed } = await createBooking({
        userId: request.headers['x-user-id'],
        idempotencyKey: request.headers['idempotency-key'],
        ...request.body,
      });
      if (replayed) reply.header('Idempotent-Replayed', 'true');
      return reply.status(201).send(booking);
    },
  );

  app.post(
    '/api/bookings/:bookingId/pay',
    {
      schema: {
        tags: ['Bookings'],
        summary: 'Step 2: pay (simulated) and confirm',
        description:
          'Charges the simulated provider, then confirms the booking and marks its tickets SOLD. ' +
          'On `FAILURE` the hold stays and you can call this again. ' +
          'Calling it after the booking is CONFIRMED returns the booking (safe to retry).',
        headers: userHeadersSchema,
        params: bookingParamsSchema,
        body: payBodySchema,
        response: {
          200: bookingSchema,
          400: validationErrorResponse,
          402: bookingErrors.paymentFailed,
          404: bookingErrors.notFound,
          409: bookingErrors.payConflict,
          410: bookingErrors.holdExpired,
        },
      },
    },
    async (request) =>
      payForBooking({
        bookingId: request.params.bookingId,
        userId: request.headers['x-user-id'],
        outcome: request.body.outcome,
      }),
  );

  app.delete(
    '/api/bookings/:bookingId',
    {
      schema: {
        tags: ['Bookings'],
        summary: 'Cancel a reservation and release its tickets',
        headers: userHeadersSchema,
        params: bookingParamsSchema,
        response: {
          200: bookingSchema,
          400: validationErrorResponse,
          404: bookingErrors.notFound,
          409: bookingErrors.cancelConflict,
        },
      },
    },
    async (request) => cancelBooking(request.params.bookingId, request.headers['x-user-id']),
  );

  app.get(
    '/api/bookings/:bookingId',
    {
      schema: {
        tags: ['Bookings'],
        summary: 'Get a booking',
        headers: userHeadersSchema,
        params: bookingParamsSchema,
        response: { 200: bookingSchema, 400: validationErrorResponse, 404: bookingErrors.notFound },
      },
    },
    async (request) => getBooking(request.params.bookingId, request.headers['x-user-id']),
  );
}
