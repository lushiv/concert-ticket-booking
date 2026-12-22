import { buildApp } from './app.js';
import { config } from './config.js';
import { runMigrations } from './db/migrate.js';
import { pool } from './db/pool.js';
import { expireOverdueBookings } from './modules/bookings/bookings.repository.js';

// Simple for local setup. In production, migrations run as a separate deploy step.
await runMigrations();

const app = buildApp({
  logger: process.stdout.isTTY ? { transport: { target: 'pino-pretty' } } : true,
});

// Housekeeping only: holdTickets() already treats expired holds as free.
const expiryTimer = setInterval(async () => {
  try {
    const expired = await expireOverdueBookings(pool);
    if (expired > 0) app.log.info({ expired }, 'Expired unpaid bookings');
  } catch (error) {
    app.log.error(error, 'Expiry job failed');
  }
}, config.EXPIRE_HOLDS_INTERVAL_MS);

await app.listen({ port: config.PORT, host: '0.0.0.0' });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    clearInterval(expiryTimer);
    await app.close();
    await pool.end();
    process.exit(0);
  });
}
