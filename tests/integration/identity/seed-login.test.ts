// X00a / X00b (parte automatizável): seed idempotente + login real das contas seed.
// O `up → down → up` é verificado no contrato F01-C10, fora do Vitest.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runSeed } from '../../../db/seed/seed.ts';
import { buildApp } from '../../../src/app.ts';
import { createTestDb, resetDb, testConfig } from '../../helpers/db.ts';
import { loginRequest } from '../../helpers/identity.ts';

const config = testConfig();
const db = createTestDb();
const app = buildApp({ config, db });

beforeAll(async () => {
  await app.ready();
  await resetDb(db);
});
afterAll(async () => {
  await app.close();
  await db.close();
});

describe('F01 credenciais seed', () => {
  it('X00b seed executada 2× não duplica usuários nem a chave', async () => {
    await runSeed(db, config);
    await runSeed(db, config);
    const [c] = await db.query<{ users: string; keys: string }>(
      'SELECT (SELECT count(*) FROM users) AS users, (SELECT count(*) FROM partner_api_keys) AS keys',
    );
    expect(c).toEqual({ users: '3', keys: '1' });
  });

  it('X00a as 3 contas seed fazem login pela implementação real (303)', async () => {
    for (const [email, password] of [
      [config.SEED_ORGANIZER_A_EMAIL, config.SEED_ORGANIZER_A_PASSWORD],
      [config.SEED_ORGANIZER_B_EMAIL, config.SEED_ORGANIZER_B_PASSWORD],
      [config.SEED_PARTICIPANT_EMAIL, config.SEED_PARTICIPANT_PASSWORD],
    ] as const) {
      expect((await loginRequest(app, email, password)).statusCode, email).toBe(303);
    }
  });
});
