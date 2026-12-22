import type { FastifyInstance } from 'fastify';
import { pool } from '../../db/pool.js';

export async function healthRoutes(app: FastifyInstance) {
  app.get('/health', { schema: { tags: ['Health'], summary: 'Liveness: the process is up' } }, async () => ({
    status: 'ok',
  }));

  app.get('/ready', { schema: { tags: ['Health'], summary: 'Readiness: the database is reachable' } }, async () => {
    await pool.query('SELECT 1');
    return { status: 'ready' };
  });
}
