import { buildApp } from './app.ts';
import { loadConfig, loadDotEnv } from './shared/config.ts';
import { createDb } from './shared/db/index.ts';

loadDotEnv();
const config = loadConfig();
const db = createDb(config.DATABASE_URL);
const app = buildApp({ config, db });

// F03 (Wave 2) adiciona aqui: worker de pagamento, iniciado se config.WORKER_ENABLED.

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, 'encerrando');
  await app.close().catch(() => {});
  await db.close().catch(() => {});
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

try {
  await app.listen({ port: config.PORT, host: config.HOST });
} catch (err) {
  app.log.error(err);
  await db.close().catch(() => {});
  process.exit(1);
}
