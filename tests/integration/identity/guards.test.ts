// F01 — hook de sessão e guardas reais (P-F01-1/2), com a mesma semântica de tests/helpers/auth.ts.
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runSeed } from '../../../db/seed/seed.ts';
import { createIdentityModule } from '../../../src/modules/identity/index.ts';
import { createTestDb, resetDb, testConfig } from '../../helpers/db.ts';
import { loginCookie } from '../../helpers/identity.ts';

const config = testConfig();
const db = createTestDb();
const identity = createIdentityModule({ db, config });
const app = Fastify();
identity.register(app);
app.get('/whoami', async (req) => ({ auth: req.auth }));
app.get('/me', { preHandler: identity.guards.requireAuth }, async (req) => ({ email: req.auth?.email }));
app.get('/api/me', { preHandler: identity.guards.requireAuth }, async (req) => ({ email: req.auth?.email }));
app.get('/only-participant', { preHandler: identity.guards.requireRole('participant') }, async () => 'ok');

let participant = '';
let organizer = '';

beforeAll(async () => {
  await app.ready();
  await resetDb(db);
  await runSeed(db, config);
  participant = await loginCookie(app, config.SEED_PARTICIPANT_EMAIL, config.SEED_PARTICIPANT_PASSWORD);
  organizer = await loginCookie(app, config.SEED_ORGANIZER_A_EMAIL, config.SEED_ORGANIZER_A_PASSWORD);
});
afterAll(async () => {
  await app.close();
  await db.close();
});

describe('F01 hook de sessão e guardas', () => {
  it('request.auth é null para visitante e AuthContext completo para logado', async () => {
    expect((await app.inject({ url: '/whoami' })).json()).toEqual({ auth: null });
    const [a] = await db.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [
      config.SEED_ORGANIZER_A_EMAIL,
    ]);
    expect((await app.inject({ url: '/whoami', headers: { cookie: organizer } })).json()).toEqual({
      auth: {
        userId: a?.id,
        role: 'organizer',
        name: expect.any(String),
        email: config.SEED_ORGANIZER_A_EMAIL,
      },
    });
  });

  it('requireAuth: visitante → 303 /login?next= (página) ou 401 (JSON / /api)', async () => {
    const page = await app.inject({ url: '/me?x=1' });
    expect(page.statusCode).toBe(303);
    expect(page.headers.location).toBe('/login?next=%2Fme%3Fx%3D1');
    const json = await app.inject({ url: '/me', headers: { accept: 'application/json' } });
    expect(json.statusCode).toBe(401);
    expect(json.json()).toEqual({ error: 'unauthenticated' });
    const api = await app.inject({ url: '/api/me' });
    expect(api.statusCode).toBe(401);
  });

  it('requireAuth: qualquer usuário logado passa', async () => {
    expect((await app.inject({ url: '/me', headers: { cookie: participant } })).statusCode).toBe(200);
    expect((await app.inject({ url: '/me', headers: { cookie: organizer } })).statusCode).toBe(200);
  });

  it('requireRole: papel errado → 403 genérico; papel certo passa; visitante → 303', async () => {
    const denied = await app.inject({ url: '/only-participant', headers: { cookie: organizer } });
    expect(denied.statusCode).toBe(403);
    expect(denied.body).toContain('data-page="forbidden"');
    expect(
      (await app.inject({ url: '/only-participant', headers: { cookie: participant } })).statusCode,
    ).toBe(200);
    expect((await app.inject({ url: '/only-participant' })).statusCode).toBe(303);
  });
});
