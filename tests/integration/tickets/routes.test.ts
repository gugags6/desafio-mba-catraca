// F03 — rotas web pela app REAL (F01 + F02 + F03): login de verdade, guardas reais, worker via runOnce.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, resetDb } from '../../helpers/db.ts';
import { eventForm } from '../../helpers/events.ts';
import { FORM, sessionCookie } from '../../helpers/identity.ts';
import {
  type Actors,
  buildF03,
  buyWeb,
  card,
  config,
  makeJobsDue,
  publishedEvent,
  seedAndLogin,
  ticketStatus,
} from '../../helpers/tickets.ts';

const db = createTestDb();
const { app, modules, worker } = buildF03(db);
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

const myTickets = (cookie: string, q = '') =>
  app.inject({ method: 'GET', url: `/my-tickets${q}`, headers: { cookie } });
const detail = (id: string, cookie?: string) =>
  app.inject({ method: 'GET', url: `/events/${id}`, headers: cookie ? { cookie } : {} });

async function ticketCount(): Promise<number> {
  const [r] = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM tickets');
  return r?.n ?? -1;
}

describe('F03 rotas web', () => {
  it('F03-AC01 compra pela vitrine responde em < 2 s com 303 → "Meus ingressos" mostrando pending', async () => {
    const eventId = await publishedEvent(db, who.aId, 5);
    const t0 = performance.now();
    const r = await buyWeb(app, who.P, eventId, card('0001'));
    const elapsed = performance.now() - t0;
    expect(r.status).toBe(303);
    expect(elapsed).toBeLessThan(2000);
    expect(r.res.headers.location).toBe(`/my-tickets?highlight=${r.ticketId}`);
    expect(await ticketStatus(db, r.ticketId as string)).toBe('pending');
    const page = await myTickets(who.P, `?highlight=${r.ticketId}`);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('data-purchase-accepted');
    expect(page.body).toMatch(new RegExp(`data-ticket-id="${r.ticketId}"[^>]*data-ticket-status="pending"`));
  });

  it('F03-AC17 visitante que tenta comprar é redirecionado ao login com next = detalhe do evento; nada é criado', async () => {
    const eventId = await publishedEvent(db, who.aId, 5);
    const page = await detail(eventId);
    expect(page.body).toContain('data-purchase="login"');
    const r = await buyWeb(app, null, eventId, card('0001'));
    expect(r.status).toBe(303);
    expect(r.res.headers.location).toBe(`/login?next=%2Fevents%2F${eventId}`);
    expect(await ticketCount()).toBe(0);
  });

  it('F03-AC17 compra do participante grava channel = web e buyer_user_id dele', async () => {
    const eventId = await publishedEvent(db, who.aId, 5);
    const r = await buyWeb(app, who.P, eventId, card('0001'), 'outro-email@test.local');
    const [t] = await db.query<Record<string, unknown>>(
      'SELECT channel, buyer_user_id, buyer_email, partner_key_id FROM tickets WHERE id = $1',
      [r.ticketId],
    );
    expect(t).toEqual({
      channel: 'web',
      buyer_user_id: who.pId,
      buyer_email: 'outro-email@test.local',
      partner_key_id: null,
    });
  });

  it('organizador não compra: sem formulário no detalhe e POST → 403 sem ingresso', async () => {
    const eventId = await publishedEvent(db, who.aId, 5);
    expect((await detail(eventId, who.B)).body).toContain('data-purchase="organizer"');
    const r = await buyWeb(app, who.B, eventId, card('0001'));
    expect(r.status).toBe(403);
    expect(await ticketCount()).toBe(0);
  });

  it('F03-AC03 cartão inválido → 422 no detalhe do evento com a mensagem e o e-mail digitado; nada gravado', async () => {
    const eventId = await publishedEvent(db, who.aId, 5);
    const r = await buyWeb(app, who.P, eventId, '123', 'digitado@test.local');
    expect(r.status).toBe(422);
    expect(r.res.body).toContain('data-purchase-error="validation_failed"');
    expect(r.res.body).toContain('Informe um cartão com exatamente 16 dígitos.');
    expect(r.res.body).toContain('value="digitado@test.local"');
    expect(await ticketCount()).toBe(0);
  });

  it('F03-AC05 lotação esgotada → 409 com "Ingressos esgotados." e o detalhe mostra a seção sold-out', async () => {
    const eventId = await publishedEvent(db, who.aId, 1);
    expect((await buyWeb(app, who.P, eventId, card('0003'))).status).toBe(303);
    const r = await buyWeb(app, who.P, eventId, card('0001'));
    expect(r.status).toBe(409);
    expect(r.res.body).toContain('data-purchase-error="sold_out"');
    expect(r.res.body).toContain('data-purchase="sold-out"');
    expect(await ticketCount()).toBe(1);
  });

  it('X04 evento draft, e published depois cancelado em F02 → compra recusada (404) sem ingresso', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/organizer/events',
      headers: { ...FORM, cookie: who.A },
      payload: eventForm({ capacity: '5' }),
    });
    expect(created.statusCode).toBe(303);
    const eventId = String(created.headers.location).split('/').pop() as string;
    expect((await buyWeb(app, who.P, eventId, card('0001'))).status).toBe(404); // draft
    await app.inject({
      method: 'POST',
      url: `/organizer/events/${eventId}/publish`,
      headers: { cookie: who.A },
    });
    expect((await buyWeb(app, who.P, eventId, card('0001'))).status).toBe(303);
    const cancel = await app.inject({
      method: 'POST',
      url: `/organizer/events/${eventId}/cancel`,
      headers: { cookie: who.A },
    });
    expect(cancel.statusCode).toBe(303);
    expect((await buyWeb(app, who.P, eventId, card('0001'))).status).toBe(404);
    expect(await ticketCount()).toBe(1);
    const [t] = await db.query<{ status: string }>('SELECT status FROM tickets');
    expect(t?.status).toBe('cancelled'); // cascata de F03 disparada pela rota de F02
    expect((await buyWeb(app, who.P, '00000000-0000-4000-8000-000000000000', card('0001'))).status).toBe(404);
  });

  it('X06 preço alterado em F02 entre duas compras preserva o priceCents histórico de cada ingresso', async () => {
    const eventId = await publishedEvent(db, who.aId, 10, 10_000);
    const a = await buyWeb(app, who.P, eventId, card('0001'));
    const edit = await app.inject({
      method: 'POST',
      url: `/organizer/events/${eventId}`,
      headers: { ...FORM, cookie: who.A },
      payload: eventForm({ capacity: '10', price: '200,00' }),
    });
    expect(edit.statusCode).toBe(303);
    const b = await buyWeb(app, who.P, eventId, card('0001'));
    const rows = await db.query<{ id: string; price_cents: number }>('SELECT id, price_cents FROM tickets');
    const price = (id: string | null) => rows.find((r) => r.id === id)?.price_cents;
    expect(price(a.ticketId)).toBe(10_000);
    expect(price(b.ticketId)).toBe(20_000);
  });

  it('F03-AC11 X03 "Meus ingressos": nome do evento, status e código; status reflete o gateway; não mostra de outros', async () => {
    const eventId = await publishedEvent(db, who.aId, 10);
    const [ev] = await db.query<{ name: string }>('SELECT name FROM events WHERE id = $1', [eventId]);
    const ok = await buyWeb(app, who.P, eventId, card('0001'));
    const no = await buyWeb(app, who.P, eventId, card('0002'));
    // outro participante compra pela vitrine
    const other = await app.inject({
      method: 'POST',
      url: '/signup',
      headers: FORM,
      payload: new URLSearchParams({
        name: 'Outra',
        email: 'outra@test.local',
        password: 'senha-forte-1',
      }).toString(),
    });
    const otherCookie = sessionCookie(other) as string;
    expect(otherCookie).toBeTruthy();
    const theirs = await buyWeb(app, otherCookie, eventId, card('0001'), 'outra@test.local');
    // compra de parceiro (API) com o e-mail do participante seed: não é dele (sem buyer_user_id)
    const [key] = await db.query<{ id: string }>('SELECT id FROM partner_api_keys LIMIT 1');
    const api = await modules.tickets.purchase.purchase({
      channel: 'partner',
      eventId,
      partnerKeyId: key?.id as string,
      buyerEmail: config.SEED_PARTICIPANT_EMAIL,
      cardNumber: card('0001'),
    });

    await makeJobsDue(db);
    await worker.runOnce(100);

    const page = await myTickets(who.P);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain(ev?.name as string);
    const okCode = (await modules.tickets.tickets.getById(ok.ticketId as string))?.code as string;
    expect(page.body).toMatch(
      new RegExp(
        `data-ticket-id="${ok.ticketId}" data-ticket-code="${okCode}" data-ticket-status="confirmed"`,
      ),
    );
    expect(page.body).toMatch(
      new RegExp(`data-ticket-id="${no.ticketId}"[^>]*data-ticket-status="declined"`),
    );
    expect(page.body).not.toContain(theirs.ticketId as string);
    expect(page.body).not.toContain(api.ticketId);
    expect(page.body).not.toContain(api.code);
    expect(page.body.match(/data-ticket-id=/g)).toHaveLength(2);

    const theirPage = await myTickets(otherCookie, `?highlight=${ok.ticketId}`);
    expect(theirPage.body).toContain(theirs.ticketId as string);
    expect(theirPage.body).not.toContain(ok.ticketId as string);
    expect(theirPage.body).not.toContain('data-purchase-accepted'); // highlight de outro dono é ignorado
  });

  it('"Meus ingressos": visitante → login; organizador → 403', async () => {
    const v = await app.inject({ method: 'GET', url: '/my-tickets' });
    expect(v.statusCode).toBe(303);
    expect(String(v.headers.location)).toMatch(/^\/login\?next=/);
    expect((await myTickets(who.A)).statusCode).toBe(403);
  });

  it('X05 compra de F03 reduz em 1 as vagas da vitrine de F02', async () => {
    const eventId = await publishedEvent(db, who.aId, 3);
    const seats = async () => /data-available-seats="(\d+)"/.exec((await detail(eventId)).body)?.[1];
    expect(await seats()).toBe('3');
    await buyWeb(app, who.P, eventId, card('0001'));
    expect(await seats()).toBe('2');
  });
});
