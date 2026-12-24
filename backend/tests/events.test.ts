import { afterAll, describe, expect, it } from 'vitest';
import { pool } from '../src/db/pool.js';
import { app, reserve, resetWithEvent, ticketCounts } from './helpers.js';

afterAll(async () => {
  await app.close();
  await pool.end();
});

describe('events', () => {
  it('shows availability per tier, excluding held tickets', async () => {
    const eventId = await resetWithEvent({ VIP: 3, GA: 5 });
    await reserve(eventId, [{ tier: 'VIP', quantity: 2 }]);

    const response = await app.inject({ url: `/api/events/${eventId}` });

    expect(response.statusCode).toBe(200);
    expect(response.json().tiers).toEqual([
      { code: 'VIP', name: 'VIP', priceCents: 10_000, totalQuantity: 3, availableQuantity: 1 },
      { code: 'FRONT_ROW', name: 'Front Row', priceCents: 5_000, totalQuantity: 0, availableQuantity: 0 },
      { code: 'GA', name: 'General Admission', priceCents: 1_000, totalQuantity: 5, availableQuantity: 5 },
    ]);
  });

  it('pages through available tickets of one tier', async () => {
    const eventId = await resetWithEvent({ VIP: 5, GA: 5 });
    await reserve(eventId, [{ tier: 'VIP', quantity: 1 }]);

    const firstPage = (await app.inject({ url: `/api/events/${eventId}/tickets?tier=VIP&limit=3` })).json();
    const secondPage = (
      await app.inject({ url: `/api/events/${eventId}/tickets?tier=VIP&limit=3&cursor=${firstPage.nextCursor}` })
    ).json();

    expect(firstPage.tickets.map((ticket: { seatLabel: string }) => ticket.seatLabel)).toEqual([
      'VIP-0002',
      'VIP-0003',
      'VIP-0004',
    ]);
    expect(secondPage).toEqual({
      tickets: [{ id: expect.any(String), tier: 'VIP', seatLabel: 'VIP-0005', priceCents: 10_000 }],
      nextCursor: null,
    });
  });

  it('seeds past sales as real sold tickets, and new buyers get the next free seats', async () => {
    const eventId = await resetWithEvent({ VIP: 10, GA: 9 }, { VIP: 0.7, GA: 1 });

    const tiers = (await app.inject({ url: `/api/events/${eventId}` })).json().tiers;
    expect(tiers.find((tier: { code: string }) => tier.code === 'VIP').availableQuantity).toBe(3);
    expect(tiers.find((tier: { code: string }) => tier.code === 'GA').availableQuantity).toBe(0);
    expect(await ticketCounts('VIP')).toEqual({ SOLD: 7, AVAILABLE: 3 });

    const booking = (await reserve(eventId, [{ tier: 'VIP', quantity: 2 }])).json();
    expect(booking.tickets.map((ticket: { seatLabel: string }) => ticket.seatLabel)).toEqual(['VIP-0008', 'VIP-0009']);
  });

  it('lists only concerts that have not started yet', async () => {
    const eventId = await resetWithEvent({ VIP: 1 });
    expect((await app.inject({ url: '/api/events' })).json()).toHaveLength(1);

    await pool.query(`UPDATE events SET starts_at = now() - interval '1 hour' WHERE id = $1`, [eventId]);

    expect((await app.inject({ url: '/api/events' })).json()).toEqual([]);
  });

  it('returns 404 for an unknown event', async () => {
    const response = await app.inject({ url: '/api/events/00000000-0000-4000-8000-000000000000' });

    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe('NOT_FOUND');
  });

  it('returns 400 for a page cursor too large to be a ticket id', async () => {
    const eventId = await resetWithEvent({ VIP: 1 });

    const response = await app.inject({ url: `/api/events/${eventId}/tickets?cursor=99999999999999999999` });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('has no demo reset unless DEMO_RESET is on', async () => {
    const response = await app.inject({ method: 'POST', url: '/api/demo/reset' });

    expect(response.statusCode).toBe(404);
  });

  it('returns 400 with the standard error shape for malformed JSON', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { 'content-type': 'application/json', 'x-user-id': 'emma.johnson', 'idempotency-key': 'k' },
      payload: '{"eventId": ',
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('FST_ERR_CTP_INVALID_JSON_BODY');
  });
});
