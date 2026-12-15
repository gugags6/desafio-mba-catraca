import { loadConfig, loadDotEnv } from '../config.ts';
import { runMigrations } from './migrate.ts';

loadDotEnv();
const config = loadConfig();
const { applied, skipped } = await runMigrations(config.DATABASE_URL);
console.log(
  `[migrate] aplicadas: ${applied.length ? applied.join(', ') : 'nenhuma'} | já existentes: ${skipped.length}`,
);
