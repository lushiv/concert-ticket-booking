import { randomUUID } from 'node:crypto';
import { buildApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { createEvent, type EventSeed, type TierQuantities } from '../src/db/seed.js';

export const app = buildApp();

export async function resetWithEvent(quantities: Partial<TierQuantities>, sold?: EventSeed['sold']): Promise<string> {
  await pool.query('TRUNCATE idempotency_keys, payments, booking_items, tickets, bookings, ticket_tiers, events');
  return createEvent({
    name: 'Test Concert',
    venue: 'Test Hall',
    city: 'New York, USA',
    timezone: 'America/New_York',
    startsAt: '2027-07-15T23:30:00Z',
    description: '',
    imageUrl: null,
    quantities: { VIP: 0, FRONT_ROW: 0, GA: 0, ...quantities },
    sold,
  });
}

export function reserve(
  eventId: string,
  items: { tier: string; quantity?: number; ticketIds?: string[] }[],
  options: { userId?: string; idempotencyKey?: string } = {},
) {
  return app.inject({
    method: 'POST',
    url: '/api/bookings',
    headers: {
      'x-user-id': options.userId ?? 'emma.johnson',
      'idempotency-key': options.idempotencyKey ?? randomUUID(),
    },
    payload: { eventId, items },
  });
}

export function pay(bookingId: string, outcome: 'SUCCESS' | 'FAILURE', userId = 'emma.johnson') {
  return app.inject({
    method: 'POST',
    url: `/api/bookings/${bookingId}/pay`,
    headers: { 'x-user-id': userId },
    payload: { outcome },
  });
}

export async function ticketCounts(tier: string) {
  const { rows } = await pool.query<{ status: string; count: number }>(
    `SELECT t.status, count(*)::int AS count
     FROM tickets t JOIN ticket_tiers tt ON tt.id = t.tier_id
     WHERE tt.code = $1
     GROUP BY t.status`,
    [tier],
  );
  return Object.fromEntries(rows.map((row) => [row.status, row.count])) as Record<string, number>;
}

export async function expireHold(bookingId: string) {
  await pool.query(`UPDATE bookings SET expires_at = now() - interval '1 second' WHERE id = $1`, [bookingId]);
  await pool.query(
    `UPDATE tickets SET hold_expires_at = now() - interval '1 second' WHERE booking_id = $1 AND status = 'HELD'`,
    [bookingId],
  );
}

export async function availableTicketIds(eventId: string, tier: string): Promise<string[]> {
  const response = await app.inject({ url: `/api/events/${eventId}/tickets?tier=${tier}&limit=200` });
  return response.json().tickets.map((ticket: { id: string }) => ticket.id);
}
