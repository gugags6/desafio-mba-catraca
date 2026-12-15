import { type Config, loadConfig, loadDotEnv } from '../../src/shared/config.ts';
import { createDb, type Db } from '../../src/shared/db/index.ts';

loadDotEnv();

/** Config de teste: DATABASE_URL aponta para o banco isolado catraca_test. */
export function testConfig(overrides: Partial<Config> = {}): Config {
  const base = loadConfig();
  return { ...base, DATABASE_URL: base.TEST_DATABASE_URL, ...overrides };
}

export function createTestDb(): Db {
  return createDb(testConfig().DATABASE_URL);
}

/** Limpa todas as tabelas de domínio (mantém schema_migrations). */
export async function resetDb(db: Db): Promise<void> {
  await db.query(
    'TRUNCATE payment_jobs, tickets, events, sessions, partner_api_keys, users RESTART IDENTITY CASCADE',
  );
}
