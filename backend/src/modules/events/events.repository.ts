import type { z } from 'zod';
import { pool } from '../../db/pool.js';
import type { AvailableTickets, TierAvailability, TierCode, eventSchema } from './events.schemas.js';

type Event = z.infer<typeof eventSchema>;

export async function findEvents(): Promise<Event[]> {
  const { rows } = await pool.query<Event>(
    `SELECT id, name, venue, city, timezone, starts_at AS "startsAt", description, image_url AS "imageUrl"
     FROM events
     WHERE starts_at > now()
     ORDER BY starts_at`,
  );
  return rows;
}

export async function findEventById(eventId: string): Promise<Event | undefined> {
  const { rows } = await pool.query<Event>(
    `SELECT id, name, venue, city, timezone, starts_at AS "startsAt", description, image_url AS "imageUrl"
     FROM events
     WHERE id = $1`,
    [eventId],
  );
  return rows[0];
}

// Display only, read without locks. The booking transaction is the source of truth.
// Expired holds count as available, same rule as holdTickets().
export async function findTierAvailability(eventId: string): Promise<TierAvailability[]> {
  const { rows } = await pool.query<TierAvailability>(
    `SELECT tt.code,
            tt.name,
            tt.price_cents    AS "priceCents",
            tt.total_quantity AS "totalQuantity",
            count(t.id) FILTER (
              WHERE t.status = 'AVAILABLE' OR (t.status = 'HELD' AND t.hold_expires_at < now())
            )::int            AS "availableQuantity"
     FROM ticket_tiers tt
     LEFT JOIN tickets t ON t.tier_id = tt.id
     WHERE tt.event_id = $1
     GROUP BY tt.id
     ORDER BY tt.price_cents DESC`,
    [eventId],
  );
  return rows;
}

// Keyset pagination (id > cursor) stays fast on deep pages, unlike OFFSET.
export async function findAvailableTickets(
  eventId: string,
  filter: { tier?: TierCode; limit: number; cursor?: string },
): Promise<AvailableTickets> {
  const { rows } = await pool.query<AvailableTickets['tickets'][number]>(
    `SELECT t.id::text,
            tt.code        AS tier,
            t.seat_label   AS "seatLabel",
            tt.price_cents AS "priceCents"
     FROM tickets t
     JOIN ticket_tiers tt ON tt.id = t.tier_id
     WHERE t.event_id = $1
       AND (t.status = 'AVAILABLE' OR (t.status = 'HELD' AND t.hold_expires_at < now()))
       AND ($2::text IS NULL OR tt.code = $2)
       AND t.id > $3
     ORDER BY t.id
     LIMIT $4`,
    [eventId, filter.tier ?? null, filter.cursor ?? 0, filter.limit + 1],
  );
  // One extra row was fetched to know if another page exists.
  const tickets = rows.slice(0, filter.limit);
  const hasMore = rows.length > filter.limit;
  return { tickets, nextCursor: hasMore ? tickets.at(-1)!.id : null };
}
