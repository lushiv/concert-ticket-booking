import { afterAll, describe, expect, it, vi } from 'vitest';

// The reset route exists only when DEMO_RESET is on, so turn it on before the app loads.
vi.stubEnv('DEMO_RESET', 'true');
const { pool } = await import('../src/db/pool.js');
const { DEMO_EVENTS } = await import('../src/db/seed-data.js');
const { app, reserve, resetWithEvent } = await import('./helpers.js');

afterAll(async () => {
  await app.close();
  await pool.end();
  vi.unstubAllEnvs();
});

describe('demo reset', () => {
  it('deletes all bookings and restores the demo concerts', async () => {
    const eventId = await resetWithEvent({ VIP: 2 });
    const booking = (await reserve(eventId, [{ tier: 'VIP', quantity: 1 }])).json();

    const response = await app.inject({ method: 'POST', url: '/api/demo/reset' });

    expect(response.statusCode).toBe(204);
    const events = (await app.inject({ url: '/api/events' })).json();
    expect(events).toHaveLength(DEMO_EVENTS.length);
    const lookup = await app.inject({ url: `/api/bookings/${booking.id}`, headers: { 'x-user-id': 'emma.johnson' } });
    expect(lookup.statusCode).toBe(404);
  });

  it('never shows a half-reset list of concerts', async () => {
    await resetWithEvent({ VIP: 1 });

    const reset = app.inject({ method: 'POST', url: '/api/demo/reset' });
    const counts = await Promise.all(
      Array.from({ length: 20 }, async () => (await app.inject({ url: '/api/events' })).json().length),
    );
    await reset;

    for (const count of counts) expect([1, DEMO_EVENTS.length]).toContain(count);
  });
});
