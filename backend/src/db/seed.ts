import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { pool, withTransaction } from './pool.js';
import { DEMO_EVENTS } from './seed-data.js';

type TierCodeKey = 'VIP' | 'FRONT_ROW' | 'GA';
export type TierQuantities = Record<TierCodeKey, number>;

export type EventSeed = {
  name: string;
  venue: string;
  city: string;
  timezone: string;
  startsAt: string;
  description: string;
  imageUrl: string | null;
  quantities: TierQuantities;
  sold?: Partial<Record<TierCodeKey, number>>;
};

const tiers = [
  { code: 'VIP', name: 'VIP', priceCents: 10_000, seatPrefix: 'VIP-', ticketsPerPastOrder: 2 },
  { code: 'FRONT_ROW', name: 'Front Row', priceCents: 5_000, seatPrefix: 'FR-', ticketsPerPastOrder: 2 },
  { code: 'GA', name: 'General Admission', priceCents: 1_000, seatPrefix: null, ticketsPerPastOrder: 4 },
] as const;

/** Creates an event with its tiers, one row per ticket, and (optionally) past sales. Returns the event id. */
export function createEvent(event: EventSeed): Promise<string> {
  return withTransaction((client) => insertEvent(client, event));
}

async function insertEvent(client: pg.PoolClient, event: EventSeed): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO events (name, venue, city, timezone, starts_at, description, image_url)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id`,
    [event.name, event.venue, event.city, event.timezone, event.startsAt, event.description, event.imageUrl],
  );
  const eventId = rows[0]!.id;

  for (const tier of tiers) {
    const quantity = event.quantities[tier.code];
    const { rows: tierRows } = await client.query<{ id: string }>(
      `INSERT INTO ticket_tiers (event_id, code, name, price_cents, total_quantity)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id`,
      [eventId, tier.code, tier.name, tier.priceCents, quantity],
    );
    const tierId = tierRows[0]!.id;
    await client.query(
      `INSERT INTO tickets (event_id, tier_id, seat_label)
       SELECT $1, $2, $3 || lpad(n::text, 4, '0')
       FROM generate_series(1, $4::int) AS n`,
      [eventId, tierId, tier.seatPrefix, quantity],
    );

    const soldCount = Math.round(quantity * (event.sold?.[tier.code] ?? 0));
    if (soldCount > 0) {
      await recordPastSales(client, { eventId, tierId, soldCount, ...tier });
    }
  }
  return eventId;
}

// Past orders go through the same tables as real ones (CONFIRMED booking, SOLD tickets,
// SUCCEEDED payment), so every count the app shows comes from real rows.
async function recordPastSales(
  client: pg.PoolClient,
  sale: { eventId: string; tierId: string; soldCount: number; priceCents: number; ticketsPerPastOrder: number },
) {
  await client.query(
    `WITH picked AS (
       SELECT id, (row_number() OVER (ORDER BY id) - 1) / $4 AS order_no
       FROM tickets WHERE tier_id = $2 ORDER BY id LIMIT $3
     ), orders AS (
       SELECT order_no, gen_random_uuid() AS booking_id, count(*)::int AS quantity
       FROM picked GROUP BY order_no
     ), new_bookings AS (
       INSERT INTO bookings (id, event_id, user_id, status, total_cents, expires_at, confirmed_at)
       SELECT booking_id, $1, 'past-buyer-' || order_no, 'CONFIRMED', quantity * $5, now(), now() FROM orders
     ), new_items AS (
       INSERT INTO booking_items (booking_id, tier_id, quantity, unit_price_cents)
       SELECT booking_id, $2, quantity, $5 FROM orders
     ), new_payments AS (
       INSERT INTO payments (booking_id, status, amount_cents)
       SELECT booking_id, 'SUCCEEDED', quantity * $5 FROM orders
     )
     UPDATE tickets t
     SET status = 'SOLD', booking_id = o.booking_id
     FROM picked p JOIN orders o USING (order_no)
     WHERE t.id = p.id`,
    [sale.eventId, sale.tierId, sale.soldCount, sale.ticketsPerPastOrder, sale.priceCents],
  );
}

/**
 * Deletes every booking and event, then creates the demo concerts again.
 * One transaction: other requests wait for it and then see the new data, never a half-empty list.
 */
export function resetDemoData() {
  return withTransaction(async (client) => {
    await client.query('TRUNCATE idempotency_keys, payments, booking_items, tickets, bookings, ticket_tiers, events');
    for (const event of DEMO_EVENTS) await insertEvent(client, event);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { rowCount } = await pool.query('SELECT 1 FROM events LIMIT 1');
  if (rowCount === 0) {
    await resetDemoData();
    console.log(`Seeded ${DEMO_EVENTS.length} events`);
  } else {
    console.log('Database already has events, skipping seed');
  }
  await pool.end();
}
