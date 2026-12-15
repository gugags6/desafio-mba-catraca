// Recria e migra o banco isolado de testes (catraca_test) uma vez por execução (data-model.md §7).
import { loadConfig, loadDotEnv } from '../../src/shared/config.ts';
import { ensureDatabase, runMigrations } from '../../src/shared/db/migrate.ts';

export default async function setup(): Promise<void> {
  loadDotEnv();
  const { TEST_DATABASE_URL, DATABASE_URL } = loadConfig();
  if (TEST_DATABASE_URL === DATABASE_URL) {
    throw new Error('TEST_DATABASE_URL não pode ser igual a DATABASE_URL (os testes recriam o banco).');
  }
  try {
    await ensureDatabase(TEST_DATABASE_URL, { recreate: true });
  } catch (err) {
    throw new Error(
      `Não foi possível acessar o PostgreSQL de testes (${(err as Error).message}). ` +
        'Rode `npm run gates` (sobe o banco automaticamente) ou `docker compose up -d --wait`.',
    );
  }
  await runMigrations(TEST_DATABASE_URL);
}
