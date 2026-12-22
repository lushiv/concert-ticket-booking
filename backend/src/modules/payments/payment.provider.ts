import { setTimeout as sleep } from 'node:timers/promises';
import { config } from '../../config.js';

export type PaymentOutcome = 'SUCCESS' | 'FAILURE';

// Simulated provider: the caller chooses the outcome. A real provider would
// receive bookingId as its idempotency key so retries never charge twice.
export async function chargePayment(payment: {
  bookingId: string;
  amountCents: number;
  outcome: PaymentOutcome;
}): Promise<boolean> {
  await sleep(config.PAYMENT_LATENCY_MS);
  return payment.outcome === 'SUCCESS';
}

export async function refundPayment(_payment: { bookingId: string; amountCents: number }): Promise<void> {
  await sleep(config.PAYMENT_LATENCY_MS);
}
