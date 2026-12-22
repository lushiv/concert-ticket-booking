import { pool } from '../../db/pool.js';

export type TierCode = 'VIP' | 'FRONT_ROW' | 'GA';

export type Event = { id: string; name: string; venue: string; startsAt: Date };

export type TierAvailability = {
  code: TierCode;
  name: string;
  priceCents: number;
  totalQuantity: number;
  availableQuantity: number;
};

export async function findEvents(): Promise<Event[]> {
  const { rows } = await pool.query<Event>(
    `SELECT id, name, venue, starts_at AS "startsAt"
     FROM events
     ORDER BY starts_at`,
  );
  return rows;
}

export async function findEventById(eventId: string): Promise<Event | undefined> {
  const { rows } = await pool.query<Event>(
    `SELECT id, name, venue, starts_at AS "startsAt"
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
