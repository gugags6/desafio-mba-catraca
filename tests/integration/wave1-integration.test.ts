// Integração da Wave 1 (F01 + F02) pela app REAL: login de verdade, guardas reais nas rotas de F02.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runSeed } from '../../db/seed/seed.ts';
import { buildApp } from '../../src/app.ts';
import { createTestDb, resetDb, testConfig } from '../helpers/db.ts';
import { FORM, loginCookie } from '../helpers/identity.ts';

const config = testConfig();
const db = createTestDb();
const app = buildApp({ config, db });
let A = '';
let B = '';
let P = '';

function eventForm(name: string): string {
  return new URLSearchParams({
    name,
    venue: 'Teatro',
    startsAt: new Date(Date.now() + 10 * 864e5).toISOString(),
    capacity: '3',
    price: '20,00',
  }).toString();
}

beforeAll(async () => {
  await app.ready();
  await resetDb(db);
  await runSeed(db, config);
  A = await loginCookie(app, config.SEED_ORGANIZER_A_EMAIL, config.SEED_ORGANIZER_A_PASSWORD);
  B = await loginCookie(app, config.SEED_ORGANIZER_B_EMAIL, config.SEED_ORGANIZER_B_PASSWORD);
  P = await loginCookie(app, config.SEED_PARTICIPANT_EMAIL, config.SEED_PARTICIPANT_PASSWORD);
});
afterAll(async () => {
  await app.close();
  await db.close();
});

describe('Wave 1: F01 real + F02', () => {
  it('X01 organizador A logado pela F01 real cria e publica evento; ownerId = id de A', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/organizer/events',
      headers: { ...FORM, cookie: A },
      payload: eventForm('X01 real'),
    });
    expect(created.statusCode).toBe(303);
    const id = String(created.headers.location).split('/').pop();
    const pub = await app.inject({
      method: 'POST',
      url: `/organizer/events/${id}/publish`,
      headers: { cookie: A },
    });
    expect(pub.statusCode).toBe(303);
    const [row] = await db.query<{ email: string; status: string }>(
      'SELECT u.email, e.status FROM events e JOIN users u ON u.id = e.owner_id WHERE e.id = $1',
      [id],
    );
    expect(row).toEqual({ email: config.SEED_ORGANIZER_A_EMAIL, status: 'published' });
    expect((await app.inject({ url: '/' })).body).toContain(`data-event-id="${id}"`);
  });

  it('X02 visitante → 303 /login (401 JSON); participante → 403; organizador B → 404 sem dados', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/organizer/events',
      headers: { ...FORM, cookie: A },
      payload: eventForm('Privado X02'),
    });
    const id = String(created.headers.location).split('/').pop();
    const url = `/organizer/events/${id}`;
    const visitor = await app.inject({ url });
    expect(visitor.statusCode).toBe(303);
    expect(visitor.headers.location).toBe(`/login?next=${encodeURIComponent(url)}`);
    expect((await app.inject({ url, headers: { accept: 'application/json' } })).statusCode).toBe(401);
    const participant = await app.inject({ url, headers: { cookie: P } });
    expect(participant.statusCode).toBe(403);
    expect(participant.body).not.toContain('Privado X02');
    const orgB = await app.inject({ url, headers: { cookie: B } });
    const none = await app.inject({
      url: '/organizer/events/00000000-0000-4000-8000-000000000000',
      headers: { cookie: B },
    });
    expect(orgB.statusCode).toBe(404);
    expect(orgB.body).toBe(none.body);
    for (const action of ['', '/publish', '/cancel']) {
      const res = await app.inject({ method: 'POST', url: `${url}${action}`, headers: { cookie: P } });
      expect(res.statusCode).toBe(403);
    }
    const [row] = await db.query<{ status: string }>('SELECT status FROM events WHERE id = $1', [id]);
    expect(row?.status).toBe('draft');
  });

  it('logout pela F01 real tira o acesso à gestão de F02', async () => {
    const cookie = await loginCookie(app, config.SEED_ORGANIZER_A_EMAIL, config.SEED_ORGANIZER_A_PASSWORD);
    expect((await app.inject({ url: '/organizer/events', headers: { cookie } })).statusCode).toBe(200);
    await app.inject({ method: 'POST', url: '/logout', headers: { cookie } });
    const after = await app.inject({ url: '/organizer/events', headers: { cookie } });
    expect(after.statusCode).toBe(303);
    expect(after.headers.location).toBe('/login?next=%2Forganizer%2Fevents');
  });
});
