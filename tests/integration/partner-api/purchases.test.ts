import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, resetDb } from '../../helpers/db.ts';
import { insertEvent } from '../../helpers/events.ts';
import { api, buyApi } from '../../helpers/partner.ts';
import { type Actors, buildF03, card, publishedEvent, seedAndLogin } from '../../helpers/tickets.ts';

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

const GHOST = '00000000-0000-4000-8000-000000000000';
const VALID = { buyerEmail: 'cliente@example.com', cardNumber: card('0001') };
const url = (id: string) => `/api/partner/events/${id}/purchases`;

async function counts() {
  const [r] = await db.query<{ t: number; j: number }>(
    'SELECT (SELECT count(*)::int FROM tickets) AS t, (SELECT count(*)::int FROM payment_jobs) AS j',
  );
  return r;
}

describe('F05 POST /api/partner/events/{eventId}/purchases', () => {
  it('F05-AC04 compra válida → 202 com exatamente ticketId, code, status "pending"; ingresso channel = partner', async () => {
    const e = await publishedEvent(db, who.aId, 5, 12_345);
    const t0 = performance.now();
    const res = await buyApi(app, e, card('0003'));
    expect(performance.now() - t0).toBeLessThan(2000); // não espera o gateway
    expect(res.statusCode).toBe(202);
    expect(res.headers['content-type']).toBe('application/json; charset=utf-8');
    const body = res.json();
    expect(Object.keys(body)).toEqual(['ticketId', 'code', 'status']);
    expect(body.status).toBe('pending');
    expect(body.code).toMatch(/^CAT-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    const [t] = await db.query<Record<string, unknown>>(
      `SELECT t.status, t.channel, t.buyer_user_id, t.partner_key_id = k.id AS seed_key, t.price_cents, t.code,
              (SELECT count(*)::int FROM payment_jobs j WHERE j.ticket_id = t.id) AS jobs
         FROM tickets t, partner_api_keys k WHERE t.id = $1`,
      [body.ticketId],
    );
    expect(t).toEqual({
      status: 'pending',
      channel: 'partner',
      buyer_user_id: null,
      seed_key: true,
      price_cents: 12_345,
      code: body.code,
      jobs: 1,
    });
  });

  it('F05-AC04 campos extras no corpo são ignorados; uma compra = um ingresso', async () => {
    const e = await publishedEvent(db, who.aId, 5);
    const res = await api(app, 'POST', url(e), {
      body: { ...VALID, quantity: 5, status: 'confirmed', priceCents: 1 },
    });
    expect(res.statusCode).toBe(202);
    expect(await counts()).toEqual({ t: 1, j: 1 });
    const [t] = await db.query<{ status: string; price_cents: number }>(
      'SELECT status, price_cents FROM tickets',
    );
    expect(t).toEqual({ status: 'pending', price_cents: 10_000 });
  });

  it('F05-AC05 corpo inválido → 422 {"error":"invalid_request"} em todas as variantes, sem criar ingresso', async () => {
    const e = await publishedEvent(db, who.aId, 5);
    const variants: Array<[string, Parameters<typeof api>[3]]> = [
      ['e-mail inválido', { body: { ...VALID, buyerEmail: 'nao-e-email' } }],
      ['e-mail ausente', { body: { cardNumber: VALID.cardNumber } }],
      ['cartão 15 dígitos', { body: { ...VALID, cardNumber: '411111111111000' } }],
      ['cartão 17 dígitos', { body: { ...VALID, cardNumber: '41111111111100011' } }],
      ['cartão não numérico', { body: { ...VALID, cardNumber: '4111abcd11110001' } }],
      ['cartão com espaços', { body: { ...VALID, cardNumber: '4111 1111 1111 0001' } }],
      ['cartão como number', { body: { ...VALID, cardNumber: 4111111111110001 } }],
      ['cartão ausente', { body: { buyerEmail: VALID.buyerEmail } }],
      ['corpo {}', { body: {} }],
      ['corpo null', { body: 'null' }],
      ['corpo array', { body: '[]' }],
      ['JSON malformado', { body: '{"buyerEmail":' }],
      ['Content-Type text/plain', { body: JSON.stringify(VALID), contentType: 'text/plain' }],
      [
        'form-urlencoded',
        { body: new URLSearchParams(VALID).toString(), contentType: 'application/x-www-form-urlencoded' },
      ],
      ['sem Content-Type', { body: JSON.stringify(VALID), contentType: null }],
      ['sem corpo', {}],
    ];
    for (const [name, opts] of variants) {
      const res = await api(app, 'POST', url(e), opts);
      expect(res.statusCode, name).toBe(422);
      expect(res.body, name).toBe('{"error":"invalid_request"}');
    }
    expect(await counts()).toEqual({ t: 0, j: 0 });
  });

  it('F05-AC05 corpo grande demais também é corpo inválido (422, não 413)', async () => {
    const e = await publishedEvent(db, who.aId, 5);
    const res = await api(app, 'POST', url(e), { body: { ...VALID, pad: 'x'.repeat(1_100_000) } });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ error: 'invalid_request' });
  });

  it('F05-AC06 evento inexistente, id não UUID, draft ou cancelado → 404 {"error":"event_not_available"}', async () => {
    const draft = await insertEvent(db, who.aId, { status: 'draft' });
    const cancelled = await insertEvent(db, who.aId, { status: 'cancelled' });
    for (const id of [GHOST, 'nao-e-uuid', draft, cancelled]) {
      const res = await api(app, 'POST', url(id), { body: VALID });
      expect(res.statusCode, id).toBe(404);
      expect(res.body).toBe('{"error":"event_not_available"}');
    }
    expect(await counts()).toEqual({ t: 0, j: 0 });
  });

  it('F05-AC07 precedência: corpo inválido em evento inexistente → 422 (corpo vence)', async () => {
    for (const id of [GHOST, 'nao-e-uuid']) {
      const res = await api(app, 'POST', url(id), { body: { ...VALID, cardNumber: '123' } });
      expect(res.statusCode).toBe(422);
      expect(res.json()).toEqual({ error: 'invalid_request' });
    }
  });

  it('F05-AC07 precedência: corpo válido em evento esgotado E cancelado → 404 (evento vence vaga)', async () => {
    const e = await publishedEvent(db, who.aId, 1);
    expect((await buyApi(app, e, card('0003'))).statusCode).toBe(202);
    expect((await buyApi(app, e, card('0003'))).statusCode).toBe(409); // esgotado
    await db.query("UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1", [e]);
    const res = await buyApi(app, e, card('0001'));
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'event_not_available' });
  });

  it('F05-AC08 evento esgotado → 409 {"error":"sold_out"}; pendente ocupa vaga e nada é criado', async () => {
    const e = await publishedEvent(db, who.aId, 2);
    expect((await buyApi(app, e, card('0003'))).statusCode).toBe(202);
    expect((await buyApi(app, e, card('0003'))).statusCode).toBe(202);
    const res = await buyApi(app, e, card('0001'));
    expect(res.statusCode).toBe(409);
    expect(res.body).toBe('{"error":"sold_out"}');
    expect(await counts()).toEqual({ t: 2, j: 2 });
  });

  it('nenhum cenário do contrato produz 500', async () => {
    const e = await publishedEvent(db, who.aId, 1);
    const statuses = [
      (await buyApi(app, e, card('0001'))).statusCode,
      (await buyApi(app, e, card('0001'))).statusCode,
      (await api(app, 'POST', url('%00'), { body: VALID })).statusCode,
      (await api(app, 'GET', '/api/partner/tickets/%00')).statusCode,
    ];
    expect(statuses.every((s) => s < 500)).toBe(true);
  });
});
