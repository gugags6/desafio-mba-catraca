import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, resetDb } from '../../helpers/db.ts';
import { buyApi, getTicket } from '../../helpers/partner.ts';
import {
  type Actors,
  buildF03,
  buyWeb,
  card,
  makeJobsDue,
  publishedEvent,
  seedAndLogin,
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

const A = () => ({ userId: who.aId, role: 'organizer' as const, name: 'A', email: 'a@x' });

describe('F05 GET /api/partner/tickets/{ticketId}', () => {
  it('F05-AC09 ingresso do canal partner: exatamente ticketId, code, eventId, status, checkedIn', async () => {
    const e = await publishedEvent(db, who.aId, 5);
    const bought = (await buyApi(app, e, card('0003'))).json();
    const res = await getTicket(app, bought.ticketId);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/json; charset=utf-8');
    const body = res.json();
    expect(Object.keys(body)).toEqual(['ticketId', 'code', 'eventId', 'status', 'checkedIn']);
    expect(body).toEqual({
      ticketId: bought.ticketId,
      code: bought.code,
      eventId: e,
      status: 'pending',
      checkedIn: false,
    });
    expect(res.body).not.toContain('api@example.com'); // sem dados do comprador
  });

  it('F05-AC09 X15 ingresso comprado pela VITRINE é consultável; status reflete o gateway (worker real) e o cancelamento', async () => {
    const e = await publishedEvent(db, who.aId, 5);
    const ok = await buyWeb(app, who.P, e, card('0001'));
    const no = await buyWeb(app, who.P, e, card('0002'));
    const slow = await buyWeb(app, who.P, e, card('0003'));
    const st = async (id: string | null) => (await getTicket(app, id as string)).json().status;
    expect([await st(ok.ticketId), await st(no.ticketId), await st(slow.ticketId)]).toEqual([
      'pending',
      'pending',
      'pending',
    ]);
    await db.query(
      "UPDATE payment_jobs SET available_at = now() - interval '1 second' WHERE ticket_id = ANY($1)",
      [[ok.ticketId, no.ticketId]],
    );
    await worker.runOnce();
    expect([await st(ok.ticketId), await st(no.ticketId), await st(slow.ticketId)]).toEqual([
      'confirmed',
      'declined',
      'pending',
    ]);
    const web = (await getTicket(app, ok.ticketId as string)).json();
    expect(web.code).toBe((await modules.tickets.tickets.getById(ok.ticketId as string))?.code);
    await modules.events.service.cancel(A(), e);
    expect([await st(ok.ticketId), await st(no.ticketId), await st(slow.ticketId)]).toEqual([
      'refunded',
      'declined',
      'cancelled',
    ]);
    // resposta tardia do 0003 não muda o que a API mostra
    await makeJobsDue(db);
    await worker.runOnce();
    expect(await st(slow.ticketId)).toBe('cancelled');
  });

  it('F05-AC09 checkedIn reflete o check-in de F04 (boolean)', async () => {
    const e = await publishedEvent(db, who.aId, 5);
    const bought = (await buyApi(app, e, card('0001'))).json();
    await makeJobsDue(db);
    await worker.runOnce();
    expect((await getTicket(app, bought.ticketId)).json().checkedIn).toBe(false);
    const r = await modules.checkin.service.checkIn(A(), e, bought.code);
    expect(r.outcome).toBe('ok');
    expect((await getTicket(app, bought.ticketId)).json()).toMatchObject({
      status: 'confirmed',
      checkedIn: true,
    });
  });

  it('F05-AC10 inexistente (UUID válido) ou malformado → 404 {"error":"ticket_not_found"}', async () => {
    for (const id of ['00000000-0000-4000-8000-000000000000', 'nao-e-uuid', '123', 'CAT-AAAA-BBBB']) {
      const res = await getTicket(app, id);
      expect(res.statusCode, id).toBe(404);
      expect(res.body).toBe('{"error":"ticket_not_found"}');
    }
  });
});
