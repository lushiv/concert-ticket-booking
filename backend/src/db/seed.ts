import { fileURLToPath } from 'node:url';
import { pool, withTransaction } from './pool.js';

export type TierQuantities = { VIP: number; FRONT_ROW: number; GA: number };

const tiers = [
  { code: 'VIP', name: 'VIP', priceCents: 10_000, seatPrefix: 'VIP-' },
  { code: 'FRONT_ROW', name: 'Front Row', priceCents: 5_000, seatPrefix: 'FR-' },
  { code: 'GA', name: 'General Admission', priceCents: 1_000, seatPrefix: null },
] as const;

export async function createEvent(quantities: TierQuantities): Promise<string> {
  return withTransaction(async (client) => {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO events (name, venue, timezone, starts_at)
       VALUES ('Summer Lights Festival', 'Madison Square Garden, New York', 'America/New_York', '2027-07-15T23:30:00Z')
       RETURNING id`,
    );
    const eventId = rows[0]!.id;

    for (const tier of tiers) {
      const quantity = quantities[tier.code];
      const { rows: tierRows } = await client.query<{ id: string }>(
        `INSERT INTO ticket_tiers (event_id, code, name, price_cents, total_quantity)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [eventId, tier.code, tier.name, tier.priceCents, quantity],
      );
      await client.query(
        `INSERT INTO tickets (event_id, tier_id, seat_label)
         SELECT $1, $2, $3 || lpad(n::text, 4, '0')
         FROM generate_series(1, $4::int) AS n`,
        [eventId, tierRows[0]!.id, tier.seatPrefix, quantity],
      );
    }
    return eventId;
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { rowCount } = await pool.query('SELECT 1 FROM events LIMIT 1');
  if (rowCount === 0) {
    const eventId = await createEvent({ VIP: 100, FRONT_ROW: 200, GA: 1_000 });
    console.log(`Seeded event ${eventId}`);
  } else {
    console.log('Database already has events, skipping seed');
  }
  await pool.end();
}
