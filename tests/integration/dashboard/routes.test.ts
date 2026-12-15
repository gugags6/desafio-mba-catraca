// F04 — painel na página de gestão (app real): marcadores data-metric, receita formatada, canais web e partner.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fixtureTicket, postCheckin, readMetrics } from '../../helpers/checkin.ts';
import { createTestDb, resetDb } from '../../helpers/db.ts';
import { eventForm } from '../../helpers/events.ts';
import { FORM } from '../../helpers/identity.ts';
import { type Actors, buildF03, buyWeb, card, makeJobsDue, seedAndLogin } from '../../helpers/tickets.ts';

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

const page = (eventId: string) =>
  app.inject({ method: 'GET', url: `/organizer/events/${eventId}`, headers: { cookie: who.A } });

async function createPublished(price: string): Promise<string> {
  const created = await app.inject({
    method: 'POST',
    url: '/organizer/events',
    headers: { ...FORM, cookie: who.A },
    payload: eventForm({ name: 'Cenario S', capacity: '10', price }),
  });
  const id = String(created.headers.location).split('/').pop() as string;
  await app.inject({ method: 'POST', url: `/organizer/events/${id}/publish`, headers: { cookie: who.A } });
  return id;
}

async function editPrice(eventId: string, price: string): Promise<void> {
  const r = await app.inject({
    method: 'POST',
    url: `/organizer/events/${eventId}`,
    headers: { ...FORM, cookie: who.A },
    payload: eventForm({ name: 'Cenario S', capacity: '10', price }),
  });
  expect(r.statusCode).toBe(303);
}

describe('F04 painel na gestão (HTTP)', () => {
  it('F04-AC09 F04-AC12 X12 cenário S por HTTP: compra real F03 (100,00), preço muda, partner 150,00 → receita 25000, não 2 × preço vigente', async () => {
    const e = await createPublished('100,00');
    const t1 = await buyWeb(app, who.P, e, card('0001')); // web, 10000, confirmado pelo worker real
    await makeJobsDue(db);
    await worker.runOnce();
    await editPrice(e, '150,00');
    const t2 = await fixtureTicket(db, {
      eventId: e,
      status: 'confirmed',
      priceCents: 15_000,
      channel: 'partner',
    });
    await fixtureTicket(db, { eventId: e, status: 'pending', priceCents: 15_000, channel: 'partner' });
    await fixtureTicket(db, { eventId: e, status: 'declined', priceCents: 15_000, channel: 'partner' });
    const code1 = (await modules.tickets.tickets.getById(t1.ticketId as string))?.code as string;
    expect((await postCheckin(app, who.A, e, code1)).statusCode).toBe(200);
    await editPrice(e, '200,00'); // preço vigente sobe depois das vendas

    const res = await page(e);
    expect(res.statusCode).toBe(200);
    expect(readMetrics(res.body)).toEqual({
      confirmed: 2,
      pending: 1,
      checkIns: 1,
      availableSeats: 7,
      refunded: 0,
      revenueCents: 25_000,
    });
    expect(res.body).toMatch(/data-metric="revenueCents" data-value="25000">R\$\s250,00</);
    const [sql] = await db.query<{ s: number }>(
      "SELECT sum(price_cents)::int AS s FROM tickets WHERE event_id = $1 AND status = 'confirmed'",
      [e],
    );
    expect(sql?.s).toBe(25_000);
    expect(t2.id).toBeTruthy();
  });

  it('F04-AC10 mesmo cenário após cancelar pela rota de F02 → 0/0/0/0/receita 0/estornados 2', async () => {
    const e = await createPublished('100,00');
    await fixtureTicket(db, {
      eventId: e,
      status: 'confirmed',
      priceCents: 10_000,
      buyerUserId: who.pId,
      checkedIn: true,
    });
    await fixtureTicket(db, { eventId: e, status: 'confirmed', priceCents: 15_000, channel: 'partner' });
    await fixtureTicket(db, { eventId: e, status: 'pending', priceCents: 15_000, channel: 'partner' });
    await fixtureTicket(db, { eventId: e, status: 'declined', priceCents: 15_000, channel: 'partner' });
    expect(readMetrics((await page(e)).body)).toMatchObject({
      confirmed: 2,
      checkIns: 1,
      revenueCents: 25_000,
    });
    await app.inject({ method: 'POST', url: `/organizer/events/${e}/cancel`, headers: { cookie: who.A } });
    expect(readMetrics((await page(e)).body)).toEqual({
      confirmed: 0,
      pending: 0,
      checkIns: 0,
      availableSeats: 0,
      refunded: 2,
      revenueCents: 0,
    });
  });

  it('o painel não aparece no detalhe público do evento', async () => {
    const e = await createPublished('100,00');
    const pub = await app.inject({ method: 'GET', url: `/events/${e}` });
    expect(pub.body).not.toContain('data-dashboard');
    expect(pub.body).not.toContain('data-checkin-form');
  });
});
