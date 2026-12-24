import type pg from 'pg';
import type { TierCode } from '../events/events.schemas.js';
import type { Booking, BookingStatus } from './bookings.schemas.js';

type Db = pg.Pool | pg.PoolClient;

type PaymentStatus = 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'REFUNDED';

type LockedBooking = {
  id: string;
  userId: string;
  status: BookingStatus;
  totalCents: number;
  ticketCount: number;
  isExpired: boolean;
};

// Returns the existing row if the key was already used. A parallel request with the same key
// waits on the primary key until the first transaction finishes, so only one booking is created.
export async function insertIdempotencyKey(
  db: Db,
  key: { userId: string; key: string; requestHash: string },
): Promise<{ requestHash: string; bookingId: string } | undefined> {
  const { rowCount } = await db.query(
    `INSERT INTO idempotency_keys (user_id, key, request_hash)
     VALUES ($1, $2, $3)
     ON CONFLICT DO NOTHING`,
    [key.userId, key.key, key.requestHash],
  );
  if (rowCount === 1) return undefined;

  const { rows } = await db.query<{ requestHash: string; bookingId: string }>(
    `SELECT request_hash AS "requestHash", booking_id AS "bookingId"
     FROM idempotency_keys
     WHERE user_id = $1 AND key = $2`,
    [key.userId, key.key],
  );
  return rows[0];
}

export async function setIdempotencyKeyBooking(db: Db, userId: string, key: string, bookingId: string) {
  await db.query(`UPDATE idempotency_keys SET booking_id = $3 WHERE user_id = $1 AND key = $2`, [
    userId,
    key,
    bookingId,
  ]);
}

export async function findTierPrices(db: Db, eventId: string) {
  const { rows } = await db.query<{ id: string; code: TierCode; priceCents: number; eventStarted: boolean }>(
    `SELECT tt.id, tt.code, tt.price_cents AS "priceCents", e.starts_at <= now() AS "eventStarted"
     FROM ticket_tiers tt
     JOIN events e ON e.id = tt.event_id
     WHERE tt.event_id = $1`,
    [eventId],
  );
  return rows;
}

// Expiry uses the database clock, not the app server's, so all servers agree on it.
export async function insertBooking(
  db: Db,
  booking: { id: string; eventId: string; userId: string; totalCents: number; holdMinutes: number },
): Promise<{ expiresAt: string }> {
  const { rows } = await db.query<{ expiresAt: string }>(
    `INSERT INTO bookings (id, event_id, user_id, status, total_cents, expires_at)
     VALUES ($1, $2, $3, 'PENDING_PAYMENT', $4, now() + make_interval(mins => $5))
     RETURNING expires_at AS "expiresAt"`,
    [booking.id, booking.eventId, booking.userId, booking.totalCents, booking.holdMinutes],
  );
  return rows[0]!;
}

export async function insertBookingItem(
  db: Db,
  item: { bookingId: string; tierId: string; quantity: number; unitPriceCents: number },
) {
  await db.query(
    `INSERT INTO booking_items (booking_id, tier_id, quantity, unit_price_cents)
     VALUES ($1, $2, $3, $4)`,
    [item.bookingId, item.tierId, item.quantity, item.unitPriceCents],
  );
}

// Prevents double-booking. FOR UPDATE locks the picked tickets until commit, so no other
// transaction can take them. SKIP LOCKED lets parallel buyers take different free tickets
// instead of waiting in line. Expired holds count as free; their old booking then fails to confirm.
// Trade-off: under load it may report "sold out" slightly early, but it never oversells.
export async function holdTickets(
  db: Db,
  hold: { bookingId: string; tierId: string; quantity: number; expiresAt: string },
): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `WITH picked AS (
       SELECT id
       FROM tickets
       WHERE tier_id = $1
         AND (status = 'AVAILABLE' OR (status = 'HELD' AND hold_expires_at < now()))
       ORDER BY id
       LIMIT $2
       FOR UPDATE SKIP LOCKED
     )
     UPDATE tickets t
     SET status = 'HELD', booking_id = $3, hold_expires_at = $4, updated_at = now()
     FROM picked
     WHERE t.id = picked.id
     RETURNING t.id`,
    [hold.tierId, hold.quantity, hold.bookingId, hold.expiresAt],
  );
  return rows.map((row) => row.id);
}

// Holds the exact seats the buyer chose. Unlike holdTickets there is no SKIP LOCKED: if another
// buyer is mid-transaction on the same seat we wait for them (milliseconds), then the WHERE is
// re-checked on the committed row, so the answer "this seat is taken" is always true.
// Rows are locked in id order, so two buyers with overlapping seats cannot deadlock.
export async function holdChosenTickets(
  db: Db,
  hold: { bookingId: string; tierId: string; ticketIds: string[]; expiresAt: string },
): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `WITH picked AS (
       SELECT id
       FROM tickets
       WHERE id = ANY($1::bigint[])
         AND tier_id = $2
         AND (status = 'AVAILABLE' OR (status = 'HELD' AND hold_expires_at < now()))
       ORDER BY id
       FOR UPDATE
     )
     UPDATE tickets t
     SET status = 'HELD', booking_id = $3, hold_expires_at = $4, updated_at = now()
     FROM picked
     WHERE t.id = picked.id
     RETURNING t.id`,
    [hold.ticketIds, hold.tierId, hold.bookingId, hold.expiresAt],
  );
  return rows.map((row) => row.id);
}

// Row lock serializes pay, cancel and the expiry job on the same booking.
export async function findBookingForUpdate(db: Db, bookingId: string): Promise<LockedBooking | undefined> {
  const { rows } = await db.query<LockedBooking>(
    `SELECT b.id,
            b.user_id      AS "userId",
            b.status,
            b.total_cents  AS "totalCents",
            (SELECT sum(quantity)::int FROM booking_items WHERE booking_id = b.id) AS "ticketCount",
            b.expires_at <= now() AS "isExpired"
     FROM bookings b
     WHERE b.id = $1
     FOR UPDATE`,
    [bookingId],
  );
  return rows[0];
}

// Locks the tickets still validly held, so nobody can reclaim them before we commit.
export async function lockHeldTickets(db: Db, bookingId: string): Promise<number> {
  const { rowCount } = await db.query(
    `SELECT id
     FROM tickets
     WHERE booking_id = $1 AND status = 'HELD' AND hold_expires_at > now()
     FOR UPDATE`,
    [bookingId],
  );
  return rowCount ?? 0;
}

export async function markTicketsSold(db: Db, bookingId: string) {
  await db.query(
    `UPDATE tickets
     SET status = 'SOLD', hold_expires_at = NULL, updated_at = now()
     WHERE booking_id = $1 AND status = 'HELD'`,
    [bookingId],
  );
}

export async function releaseHeldTickets(db: Db, bookingId: string) {
  await db.query(
    `UPDATE tickets
     SET status = 'AVAILABLE', booking_id = NULL, hold_expires_at = NULL, updated_at = now()
     WHERE booking_id = $1 AND status = 'HELD'`,
    [bookingId],
  );
}

export async function updateBookingStatus(db: Db, bookingId: string, status: BookingStatus) {
  await db.query(
    `UPDATE bookings
     SET status = $2, confirmed_at = CASE WHEN $2 = 'CONFIRMED' THEN now() END
     WHERE id = $1`,
    [bookingId, status],
  );
}

// Safe to run on several servers at once: an already expired booking no longer matches.
export async function expireOverdueBookings(db: Db): Promise<number> {
  const { rows } = await db.query<{ count: number }>(
    `WITH expired AS (
       UPDATE bookings
       SET status = 'EXPIRED'
       WHERE status = 'PENDING_PAYMENT' AND expires_at < now()
       RETURNING id
     ), released AS (
       UPDATE tickets
       SET status = 'AVAILABLE', booking_id = NULL, hold_expires_at = NULL, updated_at = now()
       WHERE booking_id IN (SELECT id FROM expired) AND status = 'HELD'
     )
     SELECT count(*)::int AS count FROM expired`,
  );
  return rows[0]!.count;
}

// A hold past its end time reads as EXPIRED straight away, without waiting for the expiry job,
// and its tickets are no longer listed (another buyer may already have them).
export async function findBooking(db: Db, bookingId: string): Promise<(Booking & { userId: string }) | undefined> {
  const { rows } = await db.query<Booking & { userId: string }>(
    `SELECT b.id,
            b.event_id     AS "eventId",
            b.user_id      AS "userId",
            CASE WHEN b.status = 'PENDING_PAYMENT' AND b.expires_at <= now() THEN 'EXPIRED' ELSE b.status END AS status,
            b.total_cents  AS "totalCents",
            b.expires_at   AS "expiresAt",
            CASE WHEN b.status = 'PENDING_PAYMENT'
                 THEN greatest(0, ceil(extract(epoch FROM b.expires_at - now())))::int ELSE 0 END AS "secondsLeft",
            b.created_at   AS "createdAt",
            b.confirmed_at AS "confirmedAt",
            (SELECT json_agg(json_build_object(
                      'tier', tt.code, 'quantity', bi.quantity, 'unitPriceCents', bi.unit_price_cents)
                    ORDER BY tt.price_cents DESC)
             FROM booking_items bi JOIN ticket_tiers tt ON tt.id = bi.tier_id
             WHERE bi.booking_id = b.id) AS items,
            (SELECT coalesce(json_agg(json_build_object(
                      'id', t.id::text, 'tier', tt.code, 'seatLabel', t.seat_label)
                    ORDER BY t.id), '[]')
             FROM tickets t JOIN ticket_tiers tt ON tt.id = t.tier_id
             WHERE t.booking_id = b.id AND (t.status = 'SOLD' OR t.hold_expires_at > now())) AS tickets
     FROM bookings b
     WHERE b.id = $1`,
    [bookingId],
  );
  return rows[0];
}

// Returns undefined if a payment is already pending or succeeded (partial unique index).
export async function insertPendingPayment(db: Db, bookingId: string, amountCents: number) {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO payments (booking_id, status, amount_cents)
     VALUES ($1, 'PENDING', $2)
     ON CONFLICT (booking_id) WHERE status IN ('PENDING', 'SUCCEEDED') DO NOTHING
     RETURNING id`,
    [bookingId, amountCents],
  );
  return rows[0]?.id;
}

export async function updatePaymentStatus(db: Db, paymentId: string, status: PaymentStatus) {
  await db.query(`UPDATE payments SET status = $2, updated_at = now() WHERE id = $1`, [paymentId, status]);
}
