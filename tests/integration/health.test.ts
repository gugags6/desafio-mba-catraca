import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { createDb } from '../../src/shared/db/index.ts';
import { createTestDb, testConfig } from '../helpers/db.ts';

describe('B0 health check', () => {
  const db = createTestDb();
  const app = buildApp({ config: testConfig(), db });

  beforeAll(() => app.ready());
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it('GET /health → 200 com banco acessível', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', db: 'ok' });
  });

  it('GET /health → 503 quando o banco está inacessível', async () => {
    const deadDb = createDb('postgres://catraca:catraca@127.0.0.1:1/nada', { max: 1 });
    const deadApp = buildApp({ config: testConfig(), db: deadDb });
    try {
      const res = await deadApp.inject({ method: 'GET', url: '/health' });
      expect(res.statusCode).toBe(503);
      expect(res.json()).toEqual({ status: 'error', db: 'down' });
    } finally {
      await deadApp.close();
      await deadDb.close();
    }
  });
});
