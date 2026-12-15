// F01-AC06/07 com guardas REAIS. A área do organizador é de F02; aqui uma rota-sonda reproduz o padrão
// contratado (hook requireRole('organizer') no ESCOPO /organizer, security.md §1) e expõe "dados de evento"
// para provar que eles não vazam. Após o merge de F02, X02 verifica as rotas reais (contrato F01-C06/C07).
import Fastify from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runSeed } from '../../../db/seed/seed.ts';
import { createIdentityModule } from '../../../src/modules/identity/index.ts';
import { createTestDb, resetDb, testConfig } from '../../helpers/db.ts';
import { loginCookie } from '../../helpers/identity.ts';

const SECRET = 'Evento Privado A';
const config = testConfig();
const db = createTestDb();
const identity = createIdentityModule({ db, config });
const app = Fastify();
identity.register(app);
let mutations = 0;
app.register(
  async (scope) => {
    scope.addHook('preHandler', identity.guards.requireRole('organizer'));
    const data = async () => ({ events: [{ id: 'e1', name: SECRET }] });
    const mutate = async () => {
      mutations += 1;
      return { ok: true };
    };
    scope.get('/events', data);
    scope.get('/events/new', data);
    scope.get('/events/:id', data);
    scope.get('/events/:id/edit', data);
    scope.post('/events', mutate);
    scope.post('/events/:id', mutate);
    scope.post('/events/:id/publish', mutate);
    scope.post('/events/:id/cancel', mutate);
  },
  { prefix: '/organizer' },
);

const GETS = [
  '/organizer/events',
  '/organizer/events/new',
  '/organizer/events/e1',
  '/organizer/events/e1/edit',
];
const POSTS = [
  '/organizer/events',
  '/organizer/events/e1',
  '/organizer/events/e1/publish',
  '/organizer/events/e1/cancel',
];

let participant = '';
let organizer = '';

beforeAll(async () => {
  await app.ready();
  await resetDb(db);
  await runSeed(db, config);
  participant = await loginCookie(app, config.SEED_PARTICIPANT_EMAIL, config.SEED_PARTICIPANT_PASSWORD);
  organizer = await loginCookie(app, config.SEED_ORGANIZER_A_EMAIL, config.SEED_ORGANIZER_A_PASSWORD);
});
beforeEach(() => {
  mutations = 0;
});
afterAll(async () => {
  await app.close();
  await db.close();
});

describe('F01 área do organizador com guardas reais', () => {
  it('F01-AC06 visitante em qualquer página → 303 /login?next=<url> sem dados de evento', async () => {
    for (const url of GETS) {
      const res = await app.inject({ url });
      expect(res.statusCode, url).toBe(303);
      expect(res.headers.location).toBe(`/login?next=${encodeURIComponent(url)}`);
      expect(res.body).not.toContain(SECRET);
    }
  });

  it('F01-AC06 visitante em qualquer ação (POST) → 303 /login, sem efeito', async () => {
    for (const url of POSTS) {
      const res = await app.inject({ method: 'POST', url });
      expect(res.statusCode, url).toBe(303);
      expect(res.headers.location).toMatch(/^\/login\?next=/);
    }
    expect(mutations).toBe(0);
  });

  it('F01-AC06 visitante pedindo JSON (endpoint) → 401 {"error":"unauthenticated"}', async () => {
    for (const url of GETS) {
      const res = await app.inject({ url, headers: { accept: 'application/json' } });
      expect(res.statusCode, url).toBe(401);
      expect(res.json()).toEqual({ error: 'unauthenticated' });
    }
  });

  it('F01-AC06 cookie inválido é tratado como visitante', async () => {
    const res = await app.inject({
      url: '/organizer/events',
      headers: { cookie: 'catraca_session=forjado' },
    });
    expect(res.statusCode).toBe(303);
    expect(res.body).not.toContain(SECRET);
  });

  it('F01-AC07 participante autenticado em qualquer URL → 403 genérico sem dados', async () => {
    for (const url of GETS) {
      const res = await app.inject({ url, headers: { cookie: participant } });
      expect(res.statusCode, url).toBe(403);
      expect(res.body).toContain('data-page="forbidden"');
      expect(res.body).not.toContain(SECRET);
    }
    for (const url of POSTS) {
      const res = await app.inject({ method: 'POST', url, headers: { cookie: participant } });
      expect(res.statusCode, url).toBe(403);
    }
    const json = await app.inject({
      url: '/organizer/events',
      headers: { cookie: participant, accept: 'application/json' },
    });
    expect(json.statusCode).toBe(403);
    expect(mutations).toBe(0);
  });

  it('organizador autenticado passa pelas guardas (controle positivo)', async () => {
    const res = await app.inject({ url: '/organizer/events', headers: { cookie: organizer } });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain(SECRET);
    const post = await app.inject({
      method: 'POST',
      url: '/organizer/events/e1/publish',
      headers: { cookie: organizer },
    });
    expect(post.statusCode).toBe(200);
    expect(mutations).toBe(1);
  });
});
