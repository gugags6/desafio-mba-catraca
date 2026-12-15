import { afterAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../../src/shared/db/migrate.ts';
import { createTestDb, testConfig } from '../helpers/db.ts';

describe('B0 migrations', () => {
  const db = createTestDb();
  afterAll(() => db.close());

  it('são idempotentes: segunda execução não aplica nada', async () => {
    const { applied, skipped } = await runMigrations(testConfig().DATABASE_URL);
    expect(applied).toEqual([]);
    expect(skipped).toEqual([
      '0001_users_sessions.sql',
      '0002_events.sql',
      '0003_partner_api_keys.sql',
      '0004_tickets.sql',
      '0005_payment_jobs.sql',
    ]);
  });

  it('criam as tabelas do modelo de dados', async () => {
    const rows = await db.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name",
    );
    expect(rows.map((r) => r.table_name)).toEqual([
      'events',
      'partner_api_keys',
      'payment_jobs',
      'schema_migrations',
      'sessions',
      'tickets',
      'users',
    ]);
  });

  it('garantem no banco as restrições críticas (UNIQUE code, status válidos, preço > 0)', async () => {
    const constraints = await db.query<{ def: string }>(
      `SELECT pg_get_constraintdef(c.oid) AS def FROM pg_constraint c
       JOIN pg_class t ON t.oid = c.conrelid WHERE t.relname IN ('tickets', 'events')`,
    );
    const defs = constraints.map((c) => c.def).join('\n');
    expect(defs).toContain('UNIQUE (code)');
    expect(defs).toMatch(/status = ANY .*pending.*confirmed.*declined.*cancelled.*refunded/);
    expect(defs).toContain('(capacity >= 1)');
    expect(defs).toContain('(price_cents > 0)');
  });
});
