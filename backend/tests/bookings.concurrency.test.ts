import { afterAll, describe, expect, it } from 'vitest';
import { pool } from '../src/db/pool.js';
import { app, availableTicketIds, pay, reserve, resetWithEvent, ticketCounts } from './helpers.js';

// Real Postgres, pool of 20 connections, so up to 20 booking transactions truly overlap.

afterAll(async () => {
  await app.close();
  await pool.end();
});

describe('concurrent bookings', () => {
  it('sells the last ticket to exactly one of 100 parallel buyers', async () => {
    const eventId = await resetWithEvent({ VIP: 1 });

    const responses = await Promise.all(
      Array.from({ length: 100 }, (_, i) => reserve(eventId, [{ tier: 'VIP', quantity: 1 }], { userId: `user-${i}` })),
    );

    const statuses = responses.map((response) => response.statusCode);
    expect(statuses.filter((status) => status === 201)).toHaveLength(1);
    expect(statuses.filter((status) => status === 409)).toHaveLength(99);
    expect(await ticketCounts('VIP')).toEqual({ HELD: 1 });
  });

  it('never oversells when 200 buyers ask for more tickets than exist', async () => {
    const eventId = await resetWithEvent({ GA: 50 });

    const responses = await Promise.all(
      Array.from({ length: 200 }, (_, i) =>
        reserve(eventId, [{ tier: 'GA', quantity: (i % 5) + 1 }], { userId: `user-${i}` }),
      ),
    );

    const bookings = responses.filter((response) => response.statusCode === 201).map((response) => response.json());
    const ticketIds = bookings.flatMap((booking) => booking.tickets.map((ticket: { id: string }) => ticket.id));

    for (const booking of bookings) expect(booking.tickets).toHaveLength(booking.items[0].quantity);
    expect(new Set(ticketIds).size).toBe(ticketIds.length);
    expect(ticketIds.length).toBeLessThanOrEqual(50);
    const counts = await ticketCounts('GA');
    expect(counts.HELD).toBe(ticketIds.length);
    expect((counts.HELD ?? 0) + (counts.AVAILABLE ?? 0)).toBe(50);
  });

  it('gives a seat to exactly one of 50 buyers who pick it at the same moment', async () => {
    const eventId = await resetWithEvent({ VIP: 10 });
    const [seat] = await availableTicketIds(eventId, 'VIP');

    const responses = await Promise.all(
      Array.from({ length: 50 }, (_, i) =>
        reserve(eventId, [{ tier: 'VIP', ticketIds: [seat!] }], { userId: `user-${i}` }),
      ),
    );

    const statuses = responses.map((response) => response.statusCode);
    expect(statuses.filter((status) => status === 201)).toHaveLength(1);
    expect(statuses.filter((status) => status === 409)).toHaveLength(49);
    expect(await ticketCounts('VIP')).toEqual({ HELD: 1, AVAILABLE: 9 });
  });

  it('never shares a seat or deadlocks when buyers pick overlapping seats in any order', async () => {
    const eventId = await resetWithEvent({ VIP: 6 });
    const seats = await availableTicketIds(eventId, 'VIP');
    // Each buyer wants two neighbouring seats, listed in either order: [s0,s1], [s2,s1], [s2,s3]...
    const picks = Array.from({ length: 40 }, (_, i) => {
      const a = seats[i % 5]!;
      const b = seats[(i % 5) + 1]!;
      return i % 2 ? [b, a] : [a, b];
    });

    const responses = await Promise.all(
      picks.map((ticketIds, i) => reserve(eventId, [{ tier: 'VIP', ticketIds }], { userId: `user-${i}` })),
    );

    expect(responses.every((response) => [201, 409].includes(response.statusCode))).toBe(true);
    const held = responses
      .filter((response) => response.statusCode === 201)
      .flatMap((response) => response.json().tickets.map((ticket: { id: string }) => ticket.id));
    expect(new Set(held).size).toBe(held.length);
    expect((await ticketCounts('VIP')).HELD).toBe(held.length);
  });

  it('creates one booking when the same request is retried 10 times in parallel', async () => {
    const eventId = await resetWithEvent({ VIP: 10 });

    const responses = await Promise.all(
      Array.from({ length: 10 }, () =>
        reserve(eventId, [{ tier: 'VIP', quantity: 2 }], { idempotencyKey: 'same-key' }),
      ),
    );

    expect(responses.every((response) => response.statusCode === 201)).toBe(true);
    expect(new Set(responses.map((response) => response.json().id)).size).toBe(1);
    expect(await ticketCounts('VIP')).toEqual({ HELD: 2, AVAILABLE: 8 });
  });

  it('charges once when "pay" is clicked several times at the same moment', async () => {
    const eventId = await resetWithEvent({ VIP: 5 });
    const booking = (await reserve(eventId, [{ tier: 'VIP', quantity: 1 }])).json();

    const responses = await Promise.all(Array.from({ length: 5 }, () => pay(booking.id, 'SUCCESS')));

    for (const response of responses) expect([200, 409]).toContain(response.statusCode);
    const { rows } = await pool.query(`SELECT status FROM payments WHERE booking_id = $1`, [booking.id]);
    expect(rows).toEqual([{ status: 'SUCCEEDED' }]);
    expect(await ticketCounts('VIP')).toEqual({ SOLD: 1, AVAILABLE: 4 });
  });
});
