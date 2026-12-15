// F02-AC10 + F01-AC06/07 (com fakeGuards): matriz gerada a partir das rotas REALMENTE registradas em
// /organizer (hook onRoute). Uma rota nova sem proteção faz este teste falhar.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createUser } from '../../helpers/auth.ts';
import { createTestDb, resetDb } from '../../helpers/db.ts';
import { buildEventsTestApp, eventForm, FORM, insertEvent, NONE } from '../../helpers/events.ts';

const db = createTestDb();
const routes: Array<{ method: string; url: string }> = [];
const { app } = buildEventsTestApp(db, {
  beforeRegister: (a) =>
    a.addHook('onRoute', (r) => {
      const methods = Array.isArray(r.method) ? r.method : [r.method];
      for (const m of methods)
        if (r.url.startsWith('/organizer') && m !== 'HEAD') routes.push({ method: m, url: r.url });
    }),
});

type User = Awaited<ReturnType<typeof createUser>>;
let A: User;
let B: User;
let P: User;
let eventId = '';
const SECRET = 'Evento Secreto da Matriz';

beforeAll(async () => {
  await app.ready();
  await resetDb(db);
  A = await createUser(db, 'organizer');
  B = await createUser(db, 'organizer');
  P = await createUser(db, 'participant');
  eventId = await insertEvent(db, A.userId, { name: SECRET, capacity: 77, priceCents: 12_345 });
});
afterAll(async () => {
  await app.close();
  await db.close();
});

function request(method: string, url: string, headers: Record<string, string>) {
  return app.inject({
    method: method as 'GET' | 'POST',
    url,
    headers: method === 'POST' ? { ...FORM, ...headers } : headers,
    payload: method === 'POST' ? eventForm({ name: 'Hack', capacity: '1' }) : undefined,
  });
}

describe('F02 matriz de autorização /organizer', () => {
  it('as rotas de gestão estão registradas sob /organizer (matriz não vazia)', () => {
    const keys = routes.map((r) => `${r.method} ${r.url}`).sort();
    expect(keys).toEqual(
      [
        'GET /organizer/events',
        'GET /organizer/events/new',
        'POST /organizer/events',
        'GET /organizer/events/:id',
        'GET /organizer/events/:id/edit',
        'POST /organizer/events/:id',
        'POST /organizer/events/:id/publish',
        'POST /organizer/events/:id/cancel',
      ].sort(),
    );
  });

  it('F01-AC06 visitante: toda rota → 303 /login?next=<url>, sem dados, sem efeito', async () => {
    const snapshot = await db.query('SELECT * FROM events');
    for (const r of routes) {
      const url = r.url.replace(':id', eventId);
      const res = await request(r.method, url, {});
      expect(res.statusCode, `${r.method} ${url}`).toBe(303);
      expect(res.headers.location).toBe(`/login?next=${encodeURIComponent(url)}`);
      expect(res.body).not.toContain(SECRET);
    }
    expect(await db.query('SELECT * FROM events')).toEqual(snapshot);
  });

  it('F01-AC06 visitante pedindo JSON → 401', async () => {
    for (const r of routes.filter((x) => x.method === 'GET')) {
      const res = await app.inject({
        url: r.url.replace(':id', eventId),
        headers: { accept: 'application/json' },
      });
      expect(res.statusCode, r.url).toBe(401);
    }
  });

  it('F01-AC07 participante: toda rota → 403 genérico, sem dados, sem efeito', async () => {
    const snapshot = await db.query('SELECT * FROM events');
    for (const r of routes) {
      const url = r.url.replace(':id', eventId);
      const res = await request(r.method, url, P.headers);
      expect(res.statusCode, `${r.method} ${url}`).toBe(403);
      expect(res.body).toContain('data-page="forbidden"');
      expect(res.body).not.toContain(SECRET);
    }
    expect(await db.query('SELECT * FROM events')).toEqual(snapshot);
  });

  it('F02-AC10 organizador B: toda rota com :id do evento de A → 404 idêntico ao inexistente; banco intacto', async () => {
    const snapshot = await db.query('SELECT * FROM events');
    const reference = await request('GET', `/organizer/events/${NONE}`, B.headers);
    expect(reference.statusCode).toBe(404);
    const withId = routes.filter((r) => r.url.includes(':id'));
    expect(withId.length).toBe(5);
    for (const r of withId) {
      for (const id of [eventId, NONE, 'nao-e-uuid']) {
        const url = r.url.replace(':id', id);
        const res = await request(r.method, url, B.headers);
        expect(res.statusCode, `${r.method} ${url}`).toBe(404);
        expect(res.body, `${r.method} ${url}`).toBe(reference.body);
        expect(res.body).not.toContain(SECRET);
        expect(res.body).not.toContain('12345');
      }
    }
    expect(await db.query('SELECT * FROM events')).toEqual(snapshot);
  });

  it('organizador A (dono) acessa as páginas do próprio evento (controle positivo)', async () => {
    const res = await request('GET', `/organizer/events/${eventId}`, A.headers);
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain(SECRET);
  });
});
