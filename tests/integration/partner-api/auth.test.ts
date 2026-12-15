import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, resetDb } from '../../helpers/db.ts';
import { api, NO_KEY } from '../../helpers/partner.ts';
import { type Actors, buildF03, card, publishedEvent, seedAndLogin } from '../../helpers/tickets.ts';

const db = createTestDb();
const { app } = buildF03(db);
let who: Actors;
let eventId = '';
let ticketId = '';

beforeAll(async () => {
  await app.ready();
});
beforeEach(async () => {
  await resetDb(db);
  who = await seedAndLogin(app, db);
  eventId = await publishedEvent(db, who.aId, 5);
  const r = await api(app, 'POST', `/api/partner/events/${eventId}/purchases`, {
    body: { buyerEmail: 'a@example.com', cardNumber: card('0001') },
  });
  ticketId = r.json().ticketId;
});
afterAll(async () => {
  await app.close();
  await db.close();
});

const routes = () =>
  [
    ['GET', '/api/partner/events', undefined],
    [
      'POST',
      `/api/partner/events/${eventId}/purchases`,
      { buyerEmail: 'b@example.com', cardNumber: card('0001') },
    ],
    ['GET', `/api/partner/tickets/${ticketId}`, undefined],
  ] as const;

async function counts() {
  const [r] = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM tickets');
  return r?.n;
}

describe('F05 autenticação por X-Api-Key', () => {
  it('F05-AC01 3 rotas × (sem header, chave vazia, chave inválida) → 401 {"error":"unauthorized"} — 9 combinações', async () => {
    const before = await counts();
    let n = 0;
    for (const [method, url, body] of routes()) {
      for (const key of [NO_KEY, '', 'ck_invalida_123'] as const) {
        const res = await api(app, method, url, { key, body });
        expect(res.statusCode, `${method} ${url} ${String(key)}`).toBe(401);
        expect(res.body).toBe('{"error":"unauthorized"}');
        expect(res.headers['content-type']).toMatch(/^application\/json/);
        n += 1;
      }
    }
    expect(n).toBe(9);
    expect(await counts()).toBe(before); // nenhuma compra sem chave
  });

  it('F05-AC01 chave revogada → 401 nas 3 rotas', async () => {
    await db.query('UPDATE partner_api_keys SET revoked_at = now()');
    for (const [method, url, body] of routes()) {
      const res = await api(app, method, url, { body });
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual({ error: 'unauthorized' });
    }
  });

  it('F05-AC01 auth vem antes do corpo e dos parâmetros: sem chave + JSON malformado / ids inválidos → 401', async () => {
    const malformed = await api(app, 'POST', `/api/partner/events/${eventId}/purchases`, {
      key: NO_KEY,
      body: '{"buyerEmail":',
    });
    expect(malformed.statusCode).toBe(401);
    expect(
      (await api(app, 'POST', '/api/partner/events/nao-uuid/purchases', { key: 'x', body: {} })).statusCode,
    ).toBe(401);
    expect((await api(app, 'GET', '/api/partner/tickets/nao-uuid', { key: NO_KEY })).statusCode).toBe(401);
  });

  it('cookie de sessão não substitui a chave: participante logado sem X-Api-Key → 401', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/partner/events', headers: { cookie: who.P } });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: 'unauthorized' });
  });

  it('o escopo /api/partner não afeta as rotas web (formulário de compra continua funcionando)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/events/${eventId}/purchase`,
      headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: who.P },
      payload: new URLSearchParams({ buyerEmail: 'p@example.com', cardNumber: card('0001') }).toString(),
    });
    expect(res.statusCode).toBe(303);
  });
});
