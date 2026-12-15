// F01-AC02 sob concorrência: 10 POST /signup simultâneos com o mesmo e-mail, servidor real + fetch.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { createTestDb, resetDb, testConfig } from '../helpers/db.ts';

const config = testConfig();
const db = createTestDb();
const app = buildApp({ config, db });
let base = '';

beforeAll(async () => {
  await resetDb(db);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  if (!addr || typeof addr === 'string') throw new Error('sem endereço');
  base = `http://127.0.0.1:${addr.port}`;
});
afterAll(async () => {
  await app.close();
  await db.close();
});

describe('F01 cadastro concorrente', () => {
  for (const round of [1, 2]) {
    it(`F01-AC02 10 cadastros simultâneos com o mesmo e-mail → 1×303, 9×409, 1 linha (rodada ${round})`, async () => {
      const email = `corrida.${round}.${Date.now()}@example.com`;
      const statuses = await Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          fetch(`${base}/signup`, {
            method: 'POST',
            redirect: 'manual',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              name: `U${i}`,
              email: i % 2 ? email.toUpperCase() : email,
              password: 'senha-forte-1',
            }),
          }).then(async (r) => {
            await r.arrayBuffer();
            return r.status;
          }),
        ),
      );
      expect(statuses.filter((s) => s === 303)).toHaveLength(1);
      expect(statuses.filter((s) => s === 409)).toHaveLength(9);
      const [c] = await db.query<{ n: string }>('SELECT count(*) AS n FROM users WHERE email = $1', [email]);
      expect(c?.n).toBe('1');
    });
  }
});
