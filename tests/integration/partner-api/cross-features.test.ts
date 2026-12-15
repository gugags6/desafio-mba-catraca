// F05 — compras da API participam de lotação (F03), painel e check-in (F04) e cancelamento (F02 + cascata F03),
// exatamente como as da vitrine: um único caminho de compra.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { checkinResult, postCheckin, readMetrics } from '../../helpers/checkin.ts';
import { createTestDb, resetDb } from '../../helpers/db.ts';
import { buyApi, getTicket, KEY } from '../../helpers/partner.ts';
import {
  type Actors,
  buildF03,
  buyWeb,
  card,
  invariantR11,
  makeJobsDue,
  publishedEvent,
  seedAndLogin,
} from '../../helpers/tickets.ts';

const db = createTestDb();
const { app, worker } = buildF03(db);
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

const metrics = async (e: string) =>
  readMetrics(
    (await app.inject({ method: 'GET', url: `/organizer/events/${e}`, headers: { cookie: who.A } })).body,
  );

describe('F05 compras da API no resto do produto', () => {
  it('X14 lotação compartilhada (lotação 2): 1 web + 1 API → a 3ª é sold_out nos dois canais', async () => {
    const e = await publishedEvent(db, who.aId, 2);
    expect((await buyWeb(app, who.P, e, card('0003'))).status).toBe(303);
    expect((await buyApi(app, e, card('0003'))).statusCode).toBe(202);
    const api3 = await buyApi(app, e, card('0001'));
    expect(api3.statusCode).toBe(409);
    expect(api3.json()).toEqual({ error: 'sold_out' });
    const web3 = await buyWeb(app, who.P, e, card('0001'));
    expect(web3.status).toBe(409);
    expect(web3.res.body).toContain('data-purchase-error="sold_out"');
  });

  it('X14 recusa de compra da API libera vaga para a vitrine (mesma regra R05)', async () => {
    const e = await publishedEvent(db, who.aId, 1);
    const declined = (await buyApi(app, e, card('0002'))).json();
    expect((await buyWeb(app, who.P, e, card('0001'))).status).toBe(409);
    await makeJobsDue(db);
    await worker.runOnce();
    expect((await getTicket(app, declined.ticketId)).json().status).toBe('declined');
    expect((await buyWeb(app, who.P, e, card('0001'))).status).toBe(303);
  });

  it('painel (F04) conta compras da API: confirmados, pendentes, check-ins, vagas e receita pelo preço histórico', async () => {
    const e = await publishedEvent(db, who.aId, 10, 10_000);
    const a1 = (await buyApi(app, e, card('0001'))).json(); // partner 10000 → confirmed
    await buyWeb(app, who.P, e, card('0001')); // web 10000 → confirmed
    await makeJobsDue(db);
    await worker.runOnce();
    await db.query('UPDATE events SET price_cents = 20000 WHERE id = $1', [e]); // preço vigente muda
    await buyApi(app, e, card('0003')); // partner 20000 → pending
    expect(checkinResult((await postCheckin(app, who.A, e, a1.code)).body)).toBe('ok | Entrada liberada');
    expect(await metrics(e)).toEqual({
      confirmed: 2,
      pending: 1,
      checkIns: 1,
      availableSeats: 7,
      refunded: 0,
      revenueCents: 20_000, // 10000 (API) + 10000 (web); o pendente de 20000 não conta
    });
    const listed = (
      await app.inject({ method: 'GET', url: '/api/partner/events', headers: { 'x-api-key': KEY } })
    ).json();
    expect(listed.find((x: { id: string }) => x.id === e).availableSeats).toBe(7);
  });

  it('check-in (F04) com ingresso da API: as cinco mensagens de R10', async () => {
    const e = await publishedEvent(db, who.aId, 10);
    const other = await publishedEvent(db, who.aId, 10);
    const ok = (await buyApi(app, e, card('0001'))).json();
    const pend = (await buyApi(app, e, card('0003'))).json();
    const declined = (await buyApi(app, e, card('0002'))).json();
    const elsewhere = (await buyApi(app, other, card('0001'))).json();
    await db.query('UPDATE payment_jobs SET available_at = now() WHERE ticket_id <> $1', [pend.ticketId]);
    await worker.runOnce();
    const r = async (code: string) => checkinResult((await postCheckin(app, who.A, e, code)).body);
    expect(await r(elsewhere.code)).toBe('invalid | Ingresso inválido para este evento');
    expect(await r(pend.code)).toBe('notConfirmed | Ingresso não confirmado');
    expect(await r(declined.code)).toBe('notConfirmed | Ingresso não confirmado');
    expect(await r(ok.code)).toBe('ok | Entrada liberada');
    expect(await r(ok.code)).toBe('alreadyUsed | Ingresso já utilizado');
    await app.inject({ method: 'POST', url: `/organizer/events/${e}/cancel`, headers: { cookie: who.A } });
    expect(await r(ok.code)).toBe('cancelled | Evento cancelado');
  });

  it('cancelamento (F02 + cascata F03) atinge compras da API: confirmed → refunded, pending → cancelled; painel e API refletem', async () => {
    const e = await publishedEvent(db, who.aId, 10);
    const conf = (await buyApi(app, e, card('0001'))).json();
    await makeJobsDue(db);
    await worker.runOnce();
    const pend = (await buyApi(app, e, card('0003'))).json();
    const cancel = await app.inject({
      method: 'POST',
      url: `/organizer/events/${e}/cancel`,
      headers: { cookie: who.A },
    });
    expect(cancel.statusCode).toBe(303);
    expect((await getTicket(app, conf.ticketId)).json().status).toBe('refunded');
    expect((await getTicket(app, pend.ticketId)).json().status).toBe('cancelled');
    expect(await metrics(e)).toEqual({
      confirmed: 0,
      pending: 0,
      checkIns: 0,
      availableSeats: 0,
      refunded: 1,
      revenueCents: 0,
    });
    // o evento sai da listagem e novas compras pela API → 404
    const listed = (
      await app.inject({ method: 'GET', url: '/api/partner/events', headers: { 'x-api-key': KEY } })
    ).json();
    expect(listed.map((x: { id: string }) => x.id)).not.toContain(e);
    expect((await buyApi(app, e, card('0001'))).statusCode).toBe(404);
    // resposta tardia do gateway (0003) não ressuscita o ingresso
    await makeJobsDue(db);
    await worker.runOnce();
    expect((await getTicket(app, pend.ticketId)).json().status).toBe('cancelled');
    expect(await invariantR11(db)).toBe(0);
  });
});
