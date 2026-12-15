// `npm run db:seed` — executa a seed idempotente no banco de DATABASE_URL.
import { loadConfig, loadDotEnv } from '../../src/shared/config.ts';
import { createDb } from '../../src/shared/db/index.ts';
import { runSeed } from './seed.ts';

loadDotEnv();
const config = loadConfig();
const db = createDb(config.DATABASE_URL, { max: 2 });
try {
  const r = await runSeed(db, config);
  const fmt = (created: boolean) => (created ? 'criado' : 'já existia');
  for (const u of r.users) console.log(`[seed] ${u.role.padEnd(11)} ${u.email} — ${fmt(u.created)}`);
  console.log(`[seed] chave de parceiro "${r.partnerKey.name}" — ${fmt(r.partnerKey.created)}`);
} finally {
  await db.close();
}
