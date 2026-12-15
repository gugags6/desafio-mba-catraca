import type { FastifyInstance } from 'fastify';
import type { Db } from '../db/index.ts';

/** GET /health — usado pelo `npm run up` e pelos gates (web-routes.md §4). */
export function registerHealthRoute(app: FastifyInstance, deps: { db: Db }): void {
  app.get('/health', async (_req, reply) => {
    try {
      await deps.db.query('SELECT 1');
      return { status: 'ok', db: 'ok' };
    } catch {
      return reply.code(503).send({ status: 'error', db: 'down' });
    }
  });
}
