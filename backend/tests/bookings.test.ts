import { afterAll, describe, expect, it } from 'vitest';
import { pool } from '../src/db/pool.js';
import { expireOverdueBookings } from '../src/modules/bookings/bookings.repository.js';
import { app, availableTicketIds, expireHold, pay, reserve, resetWithEvent, ticketCounts } from './helpers.js';

afterAll(async () => {
  await app.close();
  await pool.end();
});

describe('reserve', () => {
  it('holds tickets across tiers and prices them on the server', async () => {
    const eventId = await resetWithEvent({ VIP: 5, FRONT_ROW: 5, GA: 5 });

    const response = await reserve(eventId, [
      { tier: 'VIP', quantity: 2 },
      { tier: 'FRONT_ROW', quantity: 1 },
      { tier: 'GA', quantity: 3 },
    ]);

    expect(response.statusCode).toBe(201);
    const booking = response.json();
    expect(booking.status).toBe('PENDING_PAYMENT');
    expect(booking.totalCents).toBe(2 * 10_000 + 1 * 5_000 + 3 * 1_000);
    expect(booking.tickets).toHaveLength(6);
    // Counted on the server clock, so a wrong device clock cannot shorten or stretch the hold.
    expect(booking.secondsLeft).toBeGreaterThan(290);
    expect(booking.secondsLeft).toBeLessThanOrEqual(300);
  });

  it('refuses a concert that has already started', async () => {
    const eventId = await resetWithEvent({ VIP: 5 });
    await pool.query(`UPDATE events SET starts_at = now() - interval '1 hour' WHERE id = $1`, [eventId]);

    const response = await reserve(eventId, [{ tier: 'VIP', quantity: 1 }]);

    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('EVENT_STARTED');
    expect(await ticketCounts('VIP')).toEqual({ AVAILABLE: 5 });
  });

  it('is all-or-nothing: if one tier is short, no tier is held', async () => {
    const eventId = await resetWithEvent({ VIP: 5, FRONT_ROW: 1 });

    const response = await reserve(eventId, [
      { tier: 'VIP', quantity: 2 },
      { tier: 'FRONT_ROW', quantity: 2 },
    ]);

    expect(response.statusCode).toBe(409);
    expect(response.json().error).toMatchObject({
      code: 'INSUFFICIENT_INVENTORY',
      details: { tier: 'FRONT_ROW', available: 1 },
    });
    expect(await ticketCounts('VIP')).toEqual({ AVAILABLE: 5 });
    expect(await ticketCounts('FRONT_ROW')).toEqual({ AVAILABLE: 1 });
  });

  it('rejects the same Idempotency-Key with a different request', async () => {
    const eventId = await resetWithEvent({ VIP: 5 });

    await reserve(eventId, [{ tier: 'VIP', quantity: 1 }], { idempotencyKey: 'key-1' });
    const response = await reserve(eventId, [{ tier: 'VIP', quantity: 3 }], { idempotencyKey: 'key-1' });

    expect(response.statusCode).toBe(422);
    expect(response.json().error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it.each([
    ['zero quantity', [{ tier: 'VIP', quantity: 0 }]],
    ['above the per-tier limit', [{ tier: 'VIP', quantity: 11 }]],
    ['unknown tier', [{ tier: 'BALCONY', quantity: 1 }]],
    [
      'same tier twice',
      [
        { tier: 'VIP', quantity: 1 },
        { tier: 'VIP', quantity: 1 },
      ],
    ],
    ['no items', []],
    ['both quantity and ticketIds', [{ tier: 'VIP', quantity: 1, ticketIds: ['1'] }]],
    ['neither quantity nor ticketIds', [{ tier: 'VIP' }]],
    ['the same seat twice', [{ tier: 'VIP', ticketIds: ['1', '1'] }]],
    ['a ticket id that is not a number', [{ tier: 'VIP', ticketIds: ['abc'] }]],
    ['a ticket id too large for the database', [{ tier: 'VIP', ticketIds: ['99999999999999999999'] }]],
  ])('rejects %s', async (_name, items) => {
    const eventId = await resetWithEvent({ VIP: 20 });

    const response = await reserve(eventId, items);

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_ERROR');
  });
});

describe('reserve chosen seats', () => {
  it('holds exactly the seats the buyer picked, mixed with best-available tiers', async () => {
    const eventId = await resetWithEvent({ VIP: 10, GA: 5 });
    const vip = await availableTicketIds(eventId, 'VIP');
    const chosen = [vip[6]!, vip[2]!];

    const response = await reserve(eventId, [
      { tier: 'VIP', ticketIds: chosen },
      { tier: 'GA', quantity: 2 },
    ]);

    expect(response.statusCode).toBe(201);
    const booking = response.json();
    expect(booking.totalCents).toBe(2 * 10_000 + 2 * 1_000);
    expect(booking.items).toContainEqual({ tier: 'VIP', quantity: 2, unitPriceCents: 10_000 });
    const vipTickets = booking.tickets.filter((ticket: { tier: string }) => ticket.tier === 'VIP');
    expect(vipTickets.map((ticket: { seatLabel: string }) => ticket.seatLabel).sort()).toEqual([
      'VIP-0003',
      'VIP-0007',
    ]);
  });

  it('rejects a seat someone else holds, says which, and holds nothing', async () => {
    const eventId = await resetWithEvent({ VIP: 10, GA: 5 });
    const [first, second] = await availableTicketIds(eventId, 'VIP');
    await reserve(eventId, [{ tier: 'VIP', ticketIds: [first!] }], { userId: 'aarav.sharma' });

    const response = await reserve(eventId, [
      { tier: 'VIP', ticketIds: [first!, second!] },
      { tier: 'GA', quantity: 1 },
    ]);

    expect(response.statusCode).toBe(409);
    expect(response.json().error).toMatchObject({
      code: 'SEAT_UNAVAILABLE',
      details: { tier: 'VIP', ticketIds: [first] },
    });
    expect(await ticketCounts('VIP')).toEqual({ HELD: 1, AVAILABLE: 9 });
    expect(await ticketCounts('GA')).toEqual({ AVAILABLE: 5 });
  });

  it('rejects a ticket id from another tier', async () => {
    const eventId = await resetWithEvent({ VIP: 2, GA: 2 });
    const [ga] = await availableTicketIds(eventId, 'GA');

    const response = await reserve(eventId, [{ tier: 'VIP', ticketIds: [ga!] }]);

    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('SEAT_UNAVAILABLE');
  });

  it('lets a buyer pick a seat whose hold expired', async () => {
    const eventId = await resetWithEvent({ VIP: 2 });
    const [seat] = await availableTicketIds(eventId, 'VIP');
    const first = (await reserve(eventId, [{ tier: 'VIP', ticketIds: [seat!] }], { userId: 'aarav.sharma' })).json();
    await expireHold(first.id);

    const response = await reserve(eventId, [{ tier: 'VIP', ticketIds: [seat!] }]);

    expect(response.statusCode).toBe(201);
    expect((await pay(first.id, 'SUCCESS', 'aarav.sharma')).statusCode).toBe(410);
  });
});

describe('pay', () => {
  it('confirms the booking and marks tickets SOLD', async () => {
    const eventId = await resetWithEvent({ VIP: 5 });
    const booking = (await reserve(eventId, [{ tier: 'VIP', quantity: 2 }])).json();

    const response = await pay(booking.id, 'SUCCESS');

    expect(response.statusCode).toBe(200);
    expect(response.json().status).toBe('CONFIRMED');
    expect(await ticketCounts('VIP')).toEqual({ SOLD: 2, AVAILABLE: 3 });
  });

  it('keeps the hold after a failed payment so the user can retry', async () => {
    const eventId = await resetWithEvent({ VIP: 5 });
    const booking = (await reserve(eventId, [{ tier: 'VIP', quantity: 1 }])).json();

    const failed = await pay(booking.id, 'FAILURE');
    expect(failed.statusCode).toBe(402);
    expect(await ticketCounts('VIP')).toEqual({ HELD: 1, AVAILABLE: 4 });

    const retried = await pay(booking.id, 'SUCCESS');
    expect(retried.json().status).toBe('CONFIRMED');
  });

  it('refuses to pay after the hold expired', async () => {
    const eventId = await resetWithEvent({ VIP: 1 });
    const booking = (await reserve(eventId, [{ tier: 'VIP', quantity: 1 }])).json();
    await expireHold(booking.id);

    const response = await pay(booking.id, 'SUCCESS');

    expect(response.statusCode).toBe(410);
    expect(response.json().error.code).toBe('HOLD_EXPIRED');
  });

  it('lets another buyer take an expired hold, and the first buyer can no longer confirm', async () => {
    const eventId = await resetWithEvent({ VIP: 1 });
    const emma = (await reserve(eventId, [{ tier: 'VIP', quantity: 1 }], { userId: 'emma.johnson' })).json();
    await expireHold(emma.id);

    const aarav = await reserve(eventId, [{ tier: 'VIP', quantity: 1 }], { userId: 'aarav.sharma' });
    expect(aarav.statusCode).toBe(201);

    expect((await pay(emma.id, 'SUCCESS', 'emma.johnson')).statusCode).toBe(410);
    expect((await pay(aarav.json().id, 'SUCCESS', 'aarav.sharma')).json().status).toBe('CONFIRMED');
    expect(await ticketCounts('VIP')).toEqual({ SOLD: 1 });
  });
});

describe('cancel and expiry', () => {
  it('reads as EXPIRED as soon as the hold ends, before the expiry job runs', async () => {
    const eventId = await resetWithEvent({ VIP: 2 });
    const booking = (await reserve(eventId, [{ tier: 'VIP', quantity: 1 }])).json();
    await expireHold(booking.id);

    const response = await app.inject({ url: `/api/bookings/${booking.id}`, headers: { 'x-user-id': 'emma.johnson' } });

    expect(response.json()).toMatchObject({ status: 'EXPIRED', tickets: [] });
  });

  it('cancel releases the tickets', async () => {
    const eventId = await resetWithEvent({ GA: 3 });
    const booking = (await reserve(eventId, [{ tier: 'GA', quantity: 3 }])).json();

    const response = await app.inject({
      method: 'DELETE',
      url: `/api/bookings/${booking.id}`,
      headers: { 'x-user-id': 'emma.johnson' },
    });

    expect(response.json().status).toBe('CANCELLED');
    expect(await ticketCounts('GA')).toEqual({ AVAILABLE: 3 });
  });

  it('the expiry job expires unpaid bookings and frees their tickets', async () => {
    const eventId = await resetWithEvent({ GA: 3 });
    const booking = (await reserve(eventId, [{ tier: 'GA', quantity: 2 }])).json();
    await expireHold(booking.id);

    expect(await expireOverdueBookings(pool)).toBe(1);

    const { rows } = await pool.query(`SELECT status FROM bookings WHERE id = $1`, [booking.id]);
    expect(rows[0].status).toBe('EXPIRED');
    expect(await ticketCounts('GA')).toEqual({ AVAILABLE: 3 });
  });

  it("hides other users' bookings", async () => {
    const eventId = await resetWithEvent({ GA: 1 });
    const booking = (await reserve(eventId, [{ tier: 'GA', quantity: 1 }], { userId: 'emma.johnson' })).json();

    const response = await app.inject({ url: `/api/bookings/${booking.id}`, headers: { 'x-user-id': 'aarav.sharma' } });

    expect(response.statusCode).toBe(404);
  });
});
