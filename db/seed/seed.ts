import type { Config } from '../../src/shared/config.ts';
import { hashApiKey } from '../../src/shared/crypto/api-key.ts';
import { passwordHasher } from '../../src/shared/crypto/password.ts';
import type { Db } from '../../src/shared/db/index.ts';

export const SEED_PARTNER_NAME = 'Parceiro Demo';

export interface SeedReport {
  users: Array<{ email: string; role: string; created: boolean }>;
  partnerKey: { name: string; created: boolean };
}

/**
 * Seed idempotente (data-model.md §6): 2 organizadores, 1 participante e 1 chave de parceiro.
 * Usa ON CONFLICT DO NOTHING — rodar N vezes não duplica nem falha. Registros existentes
 * não são alterados (senhas trocadas no .env exigem banco novo: `npm run down -- --purge`).
 * Não cria eventos nem ingressos.
 */
export async function runSeed(db: Db, config: Config): Promise<SeedReport> {
  const users = [
    {
      name: 'Organizador A',
      email: config.SEED_ORGANIZER_A_EMAIL,
      password: config.SEED_ORGANIZER_A_PASSWORD,
      role: 'organizer',
    },
    {
      name: 'Organizador B',
      email: config.SEED_ORGANIZER_B_EMAIL,
      password: config.SEED_ORGANIZER_B_PASSWORD,
      role: 'organizer',
    },
    {
      name: 'Participante Seed',
      email: config.SEED_PARTICIPANT_EMAIL,
      password: config.SEED_PARTICIPANT_PASSWORD,
      role: 'participant',
    },
  ] as const;

  return db.withTransaction(async (tx) => {
    const report: SeedReport = { users: [], partnerKey: { name: SEED_PARTNER_NAME, created: false } };
    for (const u of users) {
      const email = u.email.toLowerCase();
      const res = await tx.query(
        `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4)
         ON CONFLICT (email) DO NOTHING`,
        [u.name, email, await passwordHasher.hash(u.password), u.role],
      );
      report.users.push({ email, role: u.role, created: res.rowCount === 1 });
    }
    const key = await tx.query(
      'INSERT INTO partner_api_keys (name, key_hash) VALUES ($1, $2) ON CONFLICT (key_hash) DO NOTHING',
      [SEED_PARTNER_NAME, hashApiKey(config.PARTNER_API_KEY_SEED)],
    );
    report.partnerKey.created = key.rowCount === 1;
    return report;
  });
}
