import { z } from 'zod';
import { MAX_TICKETS_PER_TIER } from '../../config.js';
import { errorResponse } from '../../shared/errors.js';
import { ticketIdSchema, tierCodeSchema } from '../events/events.schemas.js';

export const userHeadersSchema = z.looseObject({
  'x-user-id': z.string().min(1).max(100).meta({ description: 'Mocked user (no auth)', example: 'emma.johnson' }),
});

export const createBookingHeadersSchema = userHeadersSchema.extend({
  'idempotency-key': z.string().min(1).max(100).meta({
    description: 'A new UUID per booking attempt. Send the same value when retrying the same attempt.',
    example: '0b7e4c52-6f1a-4d1e-9a43-1c2b5d7e8f90',
  }),
});

const bookingItemSchema = z
  .object({
    tier: tierCodeSchema,
    quantity: z
      .number()
      .int()
      .min(1)
      .max(MAX_TICKETS_PER_TIER)
      .optional()
      .describe('Best available: the server picks the tickets'),
    ticketIds: z
      .array(ticketIdSchema)
      .min(1)
      .max(MAX_TICKETS_PER_TIER)
      .refine((ids) => new Set(ids).size === ids.length, { message: 'Each ticket can appear only once' })
      .optional()
      .describe('Chosen seats: ids from GET /api/events/{eventId}/tickets'),
  })
  .refine((item) => (item.quantity === undefined) !== (item.ticketIds === undefined), {
    message: 'Send either quantity or ticketIds',
  });

export const createBookingBodySchema = z
  .object({
    eventId: z.uuid(),
    items: z
      .array(bookingItemSchema)
      .min(1)
      .refine((items) => new Set(items.map((item) => item.tier)).size === items.length, {
        message: 'Each tier can appear only once',
      }),
  })
  .meta({
    example: {
      eventId: '9b2f6c1e-4a8d-4f3b-a1c7-3e5d8f0b2a64',
      items: [
        { tier: 'VIP', ticketIds: ['41', '42'] },
        { tier: 'GA', quantity: 3 },
      ],
    },
  });
export type CreateBookingBody = z.infer<typeof createBookingBodySchema>;

export const bookingParamsSchema = z.object({
  bookingId: z.uuid().meta({ example: '5c8a1e2f-3b4d-4c6e-8f9a-0b1c2d3e4f5a' }),
});

export const payBodySchema = z
  .object({
    outcome: z.enum(['SUCCESS', 'FAILURE']).describe('Simulated payment result'),
  })
  .meta({ example: { outcome: 'SUCCESS' } });

const bookingStatusSchema = z.enum(['PENDING_PAYMENT', 'CONFIRMED', 'EXPIRED', 'CANCELLED']);
export type BookingStatus = z.infer<typeof bookingStatusSchema>;

export const bookingSchema = z
  .object({
    id: z.uuid(),
    eventId: z.uuid(),
    status: bookingStatusSchema,
    totalCents: z.number().int().describe('Calculated on the server from database prices'),
    expiresAt: z.iso.datetime().describe('Hold ends at this time if not paid'),
    secondsLeft: z
      .number()
      .int()
      .describe(
        'Seconds until the hold ends, by the server clock (0 unless PENDING_PAYMENT). Count down from this instead of comparing expiresAt with the device clock, which may be wrong.',
      ),
    createdAt: z.iso.datetime(),
    confirmedAt: z.iso.datetime().nullable(),
    items: z.array(z.object({ tier: tierCodeSchema, quantity: z.number().int(), unitPriceCents: z.number().int() })),
    tickets: z
      .array(z.object({ id: z.string(), tier: tierCodeSchema, seatLabel: z.string().nullable() }))
      .describe('Tickets currently held or sold for this booking. Empty after cancel or expiry.'),
  })
  .meta({
    example: {
      id: '5c8a1e2f-3b4d-4c6e-8f9a-0b1c2d3e4f5a',
      eventId: '9b2f6c1e-4a8d-4f3b-a1c7-3e5d8f0b2a64',
      status: 'PENDING_PAYMENT',
      totalCents: 23000,
      expiresAt: '2026-12-22T10:05:00.000Z',
      secondsLeft: 300,
      createdAt: '2026-12-22T10:00:00.000Z',
      confirmedAt: null,
      items: [
        { tier: 'VIP', quantity: 2, unitPriceCents: 10000 },
        { tier: 'GA', quantity: 3, unitPriceCents: 1000 },
      ],
      tickets: [
        { id: '1', tier: 'VIP', seatLabel: 'VIP-0001' },
        { id: '2', tier: 'VIP', seatLabel: 'VIP-0002' },
        { id: '301', tier: 'GA', seatLabel: null },
        { id: '302', tier: 'GA', seatLabel: null },
        { id: '303', tier: 'GA', seatLabel: null },
      ],
    },
  });
export type Booking = z.infer<typeof bookingSchema>;

export const bookingErrors = {
  notFound: errorResponse('Booking does not exist or belongs to another user', 'NOT_FOUND', 'Booking not found'),
  eventNotFound: errorResponse('Event does not exist', 'NOT_FOUND', 'Event not found'),
  inventoryConflict: errorResponse(
    'INSUFFICIENT_INVENTORY (not enough tickets left in a tier), SEAT_UNAVAILABLE (a chosen seat was taken, ' +
      'details.ticketIds lists which) or EVENT_STARTED (the concert has already started). Nothing was held.',
    'INSUFFICIENT_INVENTORY',
    'Only 1 VIP tickets available',
    { tier: 'VIP', available: 1 },
  ),
  idempotencyKeyReused: errorResponse(
    'This Idempotency-Key was already used with a different body',
    'IDEMPOTENCY_KEY_REUSED',
    'This Idempotency-Key was already used for a different request',
  ),
  paymentFailed: errorResponse(
    'Payment declined. Tickets stay held, so the user can retry.',
    'PAYMENT_FAILED',
    'Payment was declined. Your tickets are still held, please try again.',
  ),
  payConflict: errorResponse(
    'INVALID_STATE (booking cancelled/expired) or PAYMENT_IN_PROGRESS (another pay call is running)',
    'PAYMENT_IN_PROGRESS',
    'A payment for this booking is already in progress',
  ),
  holdExpired: errorResponse(
    'The hold ended before payment finished. Any payment taken was refunded.',
    'HOLD_EXPIRED',
    'Your ticket hold expired. Any payment taken has been refunded.',
  ),
  cancelConflict: errorResponse(
    'Only PENDING_PAYMENT bookings can be cancelled',
    'INVALID_STATE',
    'Booking is CONFIRMED',
  ),
};
