import type { Booking, EventDetails } from '../api/types';

export const eventId = '9b2f6c1e-4a8d-4f3b-a1c7-3e5d8f0b2a64';
export const bookingId = '5c8a1e2f-3b4d-4c6e-8f9a-0b1c2d3e4f5a';

export const eventDetails: EventDetails = {
  id: eventId,
  name: "New Year's Eve Countdown Live",
  venue: 'Brooklyn Pier Arena',
  city: 'New York, USA',
  timezone: 'America/New_York',
  startsAt: '2027-01-01T02:00:00.000Z',
  description: 'Ring in 2027 with three stages of live music.',
  imageUrl: '/images/events/nye-new-york.jpg',
  maxTicketsPerTier: 10,
  tiers: [
    { code: 'VIP', name: 'VIP', priceCents: 10_000, totalQuantity: 100, availableQuantity: 3 },
    { code: 'FRONT_ROW', name: 'Front Row', priceCents: 5_000, totalQuantity: 200, availableQuantity: 0 },
    { code: 'GA', name: 'General Admission', priceCents: 1_000, totalQuantity: 1000, availableQuantity: 500 },
  ],
};

export function pendingBooking(overrides: Partial<Booking> = {}): Booking {
  return {
    id: bookingId,
    eventId,
    status: 'PENDING_PAYMENT',
    totalCents: 23_000,
    expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    secondsLeft: 300,
    createdAt: new Date().toISOString(),
    confirmedAt: null,
    items: [
      { tier: 'VIP', quantity: 2, unitPriceCents: 10_000 },
      { tier: 'GA', quantity: 3, unitPriceCents: 1_000 },
    ],
    tickets: [
      { id: '1', tier: 'VIP', seatLabel: 'VIP-0001' },
      { id: '2', tier: 'VIP', seatLabel: 'VIP-0002' },
      { id: '301', tier: 'GA', seatLabel: null },
      { id: '302', tier: 'GA', seatLabel: null },
      { id: '303', tier: 'GA', seatLabel: null },
    ],
    ...overrides,
  };
}
