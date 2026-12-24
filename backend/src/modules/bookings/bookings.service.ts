import { createHash, randomUUID } from 'node:crypto';
import { config } from '../../config.js';
import { pool, withTransaction } from '../../db/pool.js';
import { AppError, notFound } from '../../shared/errors.js';
import { chargePayment, refundPayment, type PaymentOutcome } from '../payments/payment.provider.js';
import {
  findBooking,
  findBookingForUpdate,
  findTierPrices,
  holdChosenTickets,
  holdTickets,
  insertBooking,
  insertBookingItem,
  insertIdempotencyKey,
  insertPendingPayment,
  lockHeldTickets,
  markTicketsSold,
  releaseHeldTickets,
  setIdempotencyKeyBooking,
  updateBookingStatus,
  updatePaymentStatus,
} from './bookings.repository.js';
import type { Booking, CreateBookingBody } from './bookings.schemas.js';

type CreateBookingInput = CreateBookingBody & { userId: string; idempotencyKey: string };

// Holds the tickets for HOLD_MINUTES. All tiers are held or none (one transaction).
export async function createBooking(input: CreateBookingInput): Promise<{ booking: Booking; replayed: boolean }> {
  // Sorted: same hash for any item order, and a fixed lock order across tiers (avoids deadlocks).
  const items = [...input.items]
    .sort((a, b) => a.tier.localeCompare(b.tier))
    .map((item) => (item.ticketIds ? { ...item, ticketIds: [...item.ticketIds].sort() } : item));
  const requestHash = createHash('sha256')
    .update(JSON.stringify({ eventId: input.eventId, items }))
    .digest('hex');

  const result = await withTransaction(async (client) => {
    const existingKey = await insertIdempotencyKey(client, {
      userId: input.userId,
      key: input.idempotencyKey,
      requestHash,
    });
    if (existingKey) {
      if (existingKey.requestHash !== requestHash) {
        throw new AppError(
          422,
          'IDEMPOTENCY_KEY_REUSED',
          'This Idempotency-Key was already used for a different request',
        );
      }
      return { bookingId: existingKey.bookingId, replayed: true };
    }

    // Prices come from the database, never from the client.
    const tiers = await findTierPrices(client, input.eventId);
    if (tiers.length === 0) throw notFound('Event');
    if (tiers[0]!.eventStarted) throw new AppError(409, 'EVENT_STARTED', 'This concert has already started');

    const lines = items.map((item) => {
      const tier = tiers.find((tier) => tier.code === item.tier);
      if (!tier) throw notFound(`Tier ${item.tier}`);
      const quantity = item.ticketIds?.length ?? item.quantity!;
      return { tier: item.tier, ticketIds: item.ticketIds, quantity, tierId: tier.id, unitPriceCents: tier.priceCents };
    });
    const totalCents = lines.reduce((sum, line) => sum + line.quantity * line.unitPriceCents, 0);

    const bookingId = randomUUID();
    const { expiresAt } = await insertBooking(client, {
      id: bookingId,
      eventId: input.eventId,
      userId: input.userId,
      totalCents,
      holdMinutes: config.HOLD_MINUTES,
    });

    for (const line of lines) {
      const hold = { bookingId, tierId: line.tierId, expiresAt };
      const held = line.ticketIds
        ? await holdChosenTickets(client, { ...hold, ticketIds: line.ticketIds })
        : await holdTickets(client, { ...hold, quantity: line.quantity });

      // Throwing rolls back the whole booking, including tiers already held.
      if (held.length < line.quantity && line.ticketIds) {
        const taken = line.ticketIds.filter((id) => !held.includes(id));
        throw new AppError(409, 'SEAT_UNAVAILABLE', `Some chosen ${line.tier} seats are no longer available`, {
          tier: line.tier,
          ticketIds: taken,
        });
      }
      if (held.length < line.quantity) {
        throw new AppError(409, 'INSUFFICIENT_INVENTORY', `Only ${held.length} ${line.tier} tickets available`, {
          tier: line.tier,
          available: held.length,
        });
      }
      await insertBookingItem(client, { bookingId, ...line });
    }

    await setIdempotencyKeyBooking(client, input.userId, input.idempotencyKey, bookingId);
    return { bookingId, replayed: false };
  });

  return { booking: await getBooking(result.bookingId, input.userId), replayed: result.replayed };
}

// The payment call runs between two short transactions, never inside one,
// so no row locks are held while waiting on the provider. Safe to retry.
export async function payForBooking(input: {
  bookingId: string;
  userId: string;
  outcome: PaymentOutcome;
}): Promise<Booking> {
  const pending = await withTransaction(async (client) => {
    const booking = await findBookingForUpdate(client, input.bookingId);
    if (!booking || booking.userId !== input.userId) throw notFound('Booking');
    if (booking.status === 'CONFIRMED') return undefined;
    if (booking.status !== 'PENDING_PAYMENT') {
      throw new AppError(409, 'INVALID_STATE', `Booking is ${booking.status}`);
    }
    if (booking.isExpired) throw holdExpired();

    const paymentId = await insertPendingPayment(client, booking.id, booking.totalCents);
    if (!paymentId) throw new AppError(409, 'PAYMENT_IN_PROGRESS', 'A payment for this booking is already in progress');
    return { paymentId, amountCents: booking.totalCents };
  });
  if (!pending) return getBooking(input.bookingId, input.userId);

  const paid = await chargePayment({
    bookingId: input.bookingId,
    amountCents: pending.amountCents,
    outcome: input.outcome,
  });
  if (!paid) {
    // Hold is kept so the user can retry until it expires.
    await updatePaymentStatus(pool, pending.paymentId, 'FAILED');
    throw new AppError(402, 'PAYMENT_FAILED', 'Payment was declined. Your tickets are still held, please try again.');
  }

  // The hold may have been lost during payment (expired, cancelled, or reclaimed by another buyer).
  const confirmed = await withTransaction(async (client) => {
    const booking = (await findBookingForUpdate(client, input.bookingId))!;
    const heldCount = await lockHeldTickets(client, input.bookingId);

    if (booking.status !== 'PENDING_PAYMENT' || heldCount !== booking.ticketCount) {
      await releaseHeldTickets(client, input.bookingId);
      if (booking.status === 'PENDING_PAYMENT') await updateBookingStatus(client, input.bookingId, 'EXPIRED');
      await updatePaymentStatus(client, pending.paymentId, 'REFUNDED');
      return false;
    }

    await markTicketsSold(client, input.bookingId);
    await updateBookingStatus(client, input.bookingId, 'CONFIRMED');
    await updatePaymentStatus(client, pending.paymentId, 'SUCCEEDED');
    return true;
  });

  if (!confirmed) {
    // TODO(prod): a reconciliation job should retry refunds that fail here.
    await refundPayment({ bookingId: input.bookingId, amountCents: pending.amountCents });
    throw holdExpired();
  }
  return getBooking(input.bookingId, input.userId);
}

export async function cancelBooking(bookingId: string, userId: string): Promise<Booking> {
  await withTransaction(async (client) => {
    const booking = await findBookingForUpdate(client, bookingId);
    if (!booking || booking.userId !== userId) throw notFound('Booking');
    if (booking.status !== 'PENDING_PAYMENT') {
      throw new AppError(409, 'INVALID_STATE', `Booking is ${booking.status}`);
    }
    await releaseHeldTickets(client, bookingId);
    await updateBookingStatus(client, bookingId, 'CANCELLED');
  });
  return getBooking(bookingId, userId);
}

export async function getBooking(bookingId: string, userId: string): Promise<Booking> {
  const booking = await findBooking(pool, bookingId);
  if (!booking || booking.userId !== userId) throw notFound('Booking');
  const { userId: _owner, ...details } = booking;
  return details;
}

const holdExpired = () =>
  new AppError(410, 'HOLD_EXPIRED', 'Your ticket hold expired. Any payment taken has been refunded.');
