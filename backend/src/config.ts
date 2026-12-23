import { z } from 'zod';

const envSchema = z.object({
  DATABASE_URL: z.string().default('postgres://tickets:tickets@localhost:5432/tickets'),
  PORT: z.coerce.number().int().default(3000),
  HOLD_MINUTES: z.coerce.number().int().positive().default(5),
  PAYMENT_LATENCY_MS: z.coerce.number().int().min(0).default(300),
  EXPIRE_HOLDS_INTERVAL_MS: z.coerce.number().int().positive().default(30_000),
  // Turns on POST /api/demo/reset. For local testing only, never in production.
  DEMO_RESET: z.stringbool().default(false),
});

export const config = envSchema.parse(process.env);

export const MAX_TICKETS_PER_TIER = 10;
