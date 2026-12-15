import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runSeed } from '../../db/seed/seed.ts';
import { hashApiKey } from '../../src/shared/crypto/api-key.ts';
import { passwordHasher } from '../../src/shared/crypto/password.ts';
import { createTestDb, resetDb, testConfig } from '../helpers/db.ts';

describe('B0 seed (RNF04)', () => {
  const db = createTestDb();
  const config = testConfig();

  beforeAll(() => resetDb(db));
  afterAll(() => db.close());

  it('cria organizador A, organizador B, participante e chave de parceiro', async () => {
    const report = await runSeed(db, config);
    expect(report.users.every((u) => u.created)).toBe(true);
    expect(report.partnerKey.created).toBe(true);

    const users = await db.query<{ email: string; role: string }>(
      'SELECT email, role FROM users ORDER BY email',
    );
    expect(users).toEqual([
      { email: config.SEED_ORGANIZER_A_EMAIL, role: 'organizer' },
      { email: config.SEED_ORGANIZER_B_EMAIL, role: 'organizer' },
      { email: config.SEED_PARTICIPANT_EMAIL, role: 'participant' },
    ]);
  });

  it('é idempotente: rodar mais 2 vezes não duplica nem falha', async () => {
    for (let i = 0; i < 2; i++) {
      const report = await runSeed(db, config);
      expect(report.users.some((u) => u.created)).toBe(false);
      expect(report.partnerKey.created).toBe(false);
    }
    const [counts] = await db.query<{ users: string; keys: string; events: string }>(
      `SELECT (SELECT count(*) FROM users) AS users, (SELECT count(*) FROM partner_api_keys) AS keys,
              (SELECT count(*) FROM events) AS events`,
    );
    expect(counts).toEqual({ users: '3', keys: '1', events: '0' });
  });

  it('grava senhas como hash scrypt verificável, nunca em texto puro (RNF12)', async () => {
    const [row] = await db.query<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE email = $1',
      [config.SEED_ORGANIZER_A_EMAIL],
    );
    expect(row?.password_hash).toMatch(/^scrypt\$/);
    expect(row?.password_hash).not.toContain(config.SEED_ORGANIZER_A_PASSWORD);
    expect(await passwordHasher.verify(config.SEED_ORGANIZER_A_PASSWORD, row?.password_hash ?? '')).toBe(
      true,
    );
    expect(await passwordHasher.verify('senha-errada', row?.password_hash ?? '')).toBe(false);
  });

  it('grava apenas o SHA-256 da chave de parceiro (F05-AC12)', async () => {
    const [row] = await db.query<{ key_hash: string }>('SELECT key_hash FROM partner_api_keys');
    expect(row?.key_hash).toBe(hashApiKey(config.PARTNER_API_KEY_SEED));
    expect(row?.key_hash).not.toContain(config.PARTNER_API_KEY_SEED);
  });
});
