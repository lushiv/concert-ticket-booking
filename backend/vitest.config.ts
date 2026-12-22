import { defineConfig } from 'vitest/config';

// Separate database so tests never wipe development data.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://tickets:tickets@localhost:5432/tickets_test';
process.env.PAYMENT_LATENCY_MS = '0';

export default defineConfig({
  test: {
    globalSetup: './tests/global-setup.ts',
    fileParallelism: false,
  },
});
