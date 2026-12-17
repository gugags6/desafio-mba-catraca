// F07 — link "Buscar" no menu para todos os papéis (F07-AC11).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, resetDb } from '../../helpers/db.ts';
import { type Actors, buildF03, seedAndLogin } from '../../helpers/tickets.ts';

const db = createTestDb();
const { app } = buildF03(db);
let who: Actors;

beforeAll(async () => {
  await app.ready();
});
beforeEach(async () => {
  await resetDb(db);
  who = await seedAndLogin(app, db);
});
afterAll(async () => {
  await app.close();
  await db.close();
});

const LINK = '<a href="/search">Buscar</a>';
const count = (body: string) => body.split(LINK).length - 1;

describe('F07 menu', () => {
  it('F07-AC11 link "Buscar" aparece uma vez em / e em /search para visitante, participante e organizador', async () => {
    for (const cookie of [undefined, who.P, who.A]) {
      for (const url of ['/', '/search']) {
        const res = await app.inject({ method: 'GET', url, headers: cookie ? { cookie } : {} });
        expect(res.statusCode).toBe(200);
        expect(count(res.body)).toBe(1);
        expect(res.body.indexOf(LINK)).toBeLessThan(res.body.indexOf('</nav>'));
      }
    }
  });
});
