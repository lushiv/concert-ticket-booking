import { z } from 'zod';

export const tierCodeSchema = z.enum(['VIP', 'FRONT_ROW', 'GA']);
export type TierCode = z.infer<typeof tierCodeSchema>;

const exampleEventId = '9b2f6c1e-4a8d-4f3b-a1c7-3e5d8f0b2a64';

export const eventParamsSchema = z.object({
  eventId: z.uuid().meta({ example: exampleEventId }),
});

export const eventSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  venue: z.string(),
  timezone: z.string().describe('IANA time zone of the venue, e.g. America/New_York'),
  startsAt: z.iso.datetime(),
});

export const eventListSchema = z.array(eventSchema).meta({
  example: [
    {
      id: exampleEventId,
      name: 'Summer Lights Festival',
      venue: 'Madison Square Garden, New York',
      timezone: 'America/New_York',
      startsAt: '2027-07-15T23:30:00.000Z',
    },
  ],
});

export const tierAvailabilitySchema = z.object({
  code: tierCodeSchema,
  name: z.string(),
  priceCents: z.number().int().describe('Price in US cents. 10000 = $100.00'),
  totalQuantity: z.number().int(),
  availableQuantity: z.number().int().describe('For display only, can change a moment later'),
});
export type TierAvailability = z.infer<typeof tierAvailabilitySchema>;

export const eventDetailsSchema = eventSchema
  .extend({
    maxTicketsPerTier: z.number().int().describe('Most tickets of one tier allowed in a single booking'),
    tiers: z.array(tierAvailabilitySchema),
  })
  .meta({
    example: {
      id: exampleEventId,
      name: 'Summer Lights Festival',
      venue: 'Madison Square Garden, New York',
      timezone: 'America/New_York',
      startsAt: '2027-07-15T23:30:00.000Z',
      maxTicketsPerTier: 10,
      tiers: [
        { code: 'VIP', name: 'VIP', priceCents: 10000, totalQuantity: 100, availableQuantity: 98 },
        { code: 'FRONT_ROW', name: 'Front Row', priceCents: 5000, totalQuantity: 200, availableQuantity: 200 },
        { code: 'GA', name: 'General Admission', priceCents: 1000, totalQuantity: 1000, availableQuantity: 997 },
      ],
    },
  });

export const availableTicketsQuerySchema = z.object({
  tier: tierCodeSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().regex(/^\d+$/).optional().describe('Pass nextCursor from the previous page to get the next page'),
});

export const availableTicketsSchema = z
  .object({
    tickets: z.array(
      z.object({
        id: z.string(),
        tier: tierCodeSchema,
        seatLabel: z.string().nullable().describe('null for General Admission (no seats)'),
        priceCents: z.number().int(),
      }),
    ),
    nextCursor: z.string().nullable().describe('null when there are no more pages'),
  })
  .meta({
    example: {
      tickets: [
        { id: '3', tier: 'VIP', seatLabel: 'VIP-0003', priceCents: 10000 },
        { id: '4', tier: 'VIP', seatLabel: 'VIP-0004', priceCents: 10000 },
      ],
      nextCursor: '4',
    },
  });
export type AvailableTickets = z.infer<typeof availableTicketsSchema>;
