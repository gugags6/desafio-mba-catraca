// F04 — rotas pela app REAL (F01 + F02 + F03 + F04): login de verdade, guardas reais, worker real via runOnce.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { checkedIn, checkinResult, fixtureTicket, postCheckin, readMetrics } from '../../helpers/checkin.ts';
import { createTestDb, resetDb } from '../../helpers/db.ts';
import {
  type Actors,
  buildF03,
  buyWeb,
  card,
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

const codeOf = async (id: string) => (await modules.tickets.tickets.getById(id))?.code as string;

describe('F04 check-in pela rota', () => {
  it('F04-AC01…AC06 as cinco respostas via HTTP: 200 + <p data-checkin-result> com a mensagem exata', async () => {
    const e = await publishedEvent(db, who.aId, 10);
    const other = await publishedEvent(db, who.aId, 10);
    const ok = await fixtureTicket(db, { eventId: e, status: 'confirmed', buyerUserId: who.pId });
    const pend = await fixtureTicket(db, { eventId: e, status: 'pending', buyerUserId: who.pId });
    const fromOther = await fixtureTicket(db, { eventId: other, status: 'confirmed', buyerUserId: who.pId });

    const cases: Array<[string, string]> = [
      ['CAT-NAOE-XIST', 'invalid | Ingresso inválido para este evento'],
      [fromOther.code, 'invalid | Ingresso inválido para este evento'],
      [pend.code, 'notConfirmed | Ingresso não confirmado'],
      [` ${ok.code.toLowerCase()}  `, 'ok | Entrada liberada'],
      [ok.code, 'alreadyUsed | Ingresso já utilizado'],
      ['', 'invalid | Ingresso inválido para este evento'],
    ];
    for (const [code, expected] of cases) {
      const res = await postCheckin(app, who.A, e, code);
      expect(res.statusCode, code).toBe(200);
      expect(checkinResult(res.body), code).toBe(expected);
      expect(res.body.match(/data-checkin-result=/g), code).toHaveLength(1);
      expect(res.body).toContain('data-dashboard'); // re-renderiza a própria página de gestão
    }
    expect(await checkedIn(db, ok.id)).toBe(true);
    expect(await checkedIn(db, fromOther.id)).toBe(false);
  });

  it('X09 painel e check-in na página de gestão de F02 (mesma URL), nessa ordem; vagas iguais às da vitrine', async () => {
    const e = await publishedEvent(db, who.aId, 10);
    await buyWeb(app, who.P, e, card('0001'));
    await fixtureTicket(db, { eventId: e, status: 'confirmed', channel: 'partner' });
    const page = await app.inject({
      method: 'GET',
      url: `/organizer/events/${e}`,
      headers: { cookie: who.A },
    });
    expect(page.statusCode).toBe(200);
    const iDash = page.body.indexOf('data-dashboard');
    const iForm = page.body.indexOf('data-checkin-form');
    expect(iDash).toBeGreaterThan(0);
    expect(iForm).toBeGreaterThan(iDash);
    expect(page.body).toContain(`action="/organizer/events/${e}/checkin"`);
    expect(page.body).not.toContain('data-checkin-result'); // só aparece após um POST
    const vitrine = await app.inject({ method: 'GET', url: `/events/${e}` });
    const seatsPublic = /data-available-seats="(\d+)"/.exec(vitrine.body)?.[1];
    expect(readMetrics(page.body)?.availableSeats).toBe(Number(seatsPublic));
    expect(seatsPublic).toBe('8');
  });

  it('X11 ingresso confirmado pelo WORKER real de F03 (0001) → "Entrada liberada"; ainda pending (0003) → "Ingresso não confirmado"', async () => {
    const e = await publishedEvent(db, who.aId, 10);
    const fast = await buyWeb(app, who.P, e, card('0001'));
    const slow = await buyWeb(app, who.P, e, card('0003'));
    await db.query(
      "UPDATE payment_jobs SET available_at = now() - interval '1 second' WHERE ticket_id = $1",
      [fast.ticketId],
    );
    await worker.runOnce();
    expect(await ticketStatus(db, fast.ticketId as string)).toBe('confirmed');
    expect(await ticketStatus(db, slow.ticketId as string)).toBe('pending');
    const a = await postCheckin(app, who.A, e, await codeOf(fast.ticketId as string));
    expect(checkinResult(a.body)).toBe('ok | Entrada liberada');
    const b = await postCheckin(app, who.A, e, await codeOf(slow.ticketId as string));
    expect(checkinResult(b.body)).toBe('notConfirmed | Ingresso não confirmado');
  });

  it('X10 depois do cancelamento por F02 (rota real) → "Evento cancelado" e painel com vagas 0', async () => {
    const e = await publishedEvent(db, who.aId, 10);
    const r = await buyWeb(app, who.P, e, card('0001'));
    await makeJobsDue(db);
    await worker.runOnce();
    const code = await codeOf(r.ticketId as string);
    expect(checkinResult((await postCheckin(app, who.A, e, code)).body)).toBe('ok | Entrada liberada');
    const cancel = await app.inject({
      method: 'POST',
      url: `/organizer/events/${e}/cancel`,
      headers: { cookie: who.A },
    });
    expect(cancel.statusCode).toBe(303);
    const res = await postCheckin(app, who.A, e, code);
    expect(res.statusCode).toBe(200);
    expect(checkinResult(res.body)).toBe('cancelled | Evento cancelado');
    expect(readMetrics(res.body)).toEqual({
      confirmed: 0,
      pending: 0,
      checkIns: 0,
      availableSeats: 0,
      refunded: 1,
      revenueCents: 0,
    });
  });

  it('F04-AC11 X08 organizador B: check-in e painel do evento de A → 404 sem dados; checked_in intacto', async () => {
    const e = await publishedEvent(db, who.aId, 10);
    const t = await fixtureTicket(db, { eventId: e, status: 'confirmed', buyerUserId: who.pId });
    const post = await postCheckin(app, who.B, e, t.code);
    expect(post.statusCode).toBe(404);
    expect(post.body).not.toMatch(/data-metric|data-checkin-result|data-checkin-form/);
    const page = await app.inject({
      method: 'GET',
      url: `/organizer/events/${e}`,
      headers: { cookie: who.B },
    });
    expect(page.statusCode).toBe(404);
    expect(page.body).not.toContain('data-metric');
    // a resposta é idêntica para código existente e inexistente (sem oráculo)
    const ghost = await postCheckin(app, who.B, e, 'CAT-NAOE-XIST');
    expect(ghost.statusCode).toBe(404);
    expect(ghost.body).toBe(post.body);
    expect(await checkedIn(db, t.id)).toBe(false);
  });

  it('X08 participante → 403; visitante → login; evento inexistente/id inválido → 404; checked_in intacto', async () => {
    const e = await publishedEvent(db, who.aId, 10);
    const t = await fixtureTicket(db, { eventId: e, status: 'confirmed', buyerUserId: who.pId });
    const p = await postCheckin(app, who.P, e, t.code);
    expect(p.statusCode).toBe(403);
    expect(p.body).not.toContain('data-checkin-result');
    const pPage = await app.inject({
      method: 'GET',
      url: `/organizer/events/${e}`,
      headers: { cookie: who.P },
    });
    expect(pPage.statusCode).toBe(403);
    const v = await postCheckin(app, null, e, t.code);
    expect(v.statusCode).toBe(303);
    expect(String(v.headers.location)).toMatch(/^\/login\?next=/);
    expect((await postCheckin(app, who.A, '00000000-0000-4000-8000-000000000000', t.code)).statusCode).toBe(
      404,
    );
    expect((await postCheckin(app, who.A, 'nao-e-uuid', t.code)).statusCode).toBe(404);
    expect(await checkedIn(db, t.id)).toBe(false);
  });
});
