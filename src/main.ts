import { buildAppWithModules } from './app.ts';
import { createPaymentWorker } from './modules/payments/index.ts';
import { loadConfig, loadDotEnv } from './shared/config.ts';
import { createDb } from './shared/db/index.ts';

loadDotEnv();
const config = loadConfig();
const db = createDb(config.DATABASE_URL);
const { app, modules } = buildAppWithModules({ config, db });

// F03 — worker da outbox de pagamentos (no mesmo processo, ADR-12). Desligável por WORKER_ENABLED.
const worker = createPaymentWorker({
  db,
  transitions: modules.tickets.transitions,
  seats: modules.events.seats,
  pollMs: config.WORKER_POLL_MS,
  log: app.log,
});
if (config.WORKER_ENABLED) worker.start();

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, 'encerrando');
  await worker.stop().catch(() => {}); // termina o job corrente antes de fechar o pool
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
  await worker.stop().catch(() => {});
  await db.close().catch(() => {});
  process.exit(1);
}
