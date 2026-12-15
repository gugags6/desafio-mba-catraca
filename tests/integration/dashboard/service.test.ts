import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createCheckinModule } from '../../../src/modules/checkin/index.ts';
import { createDashboardModule } from '../../../src/modules/dashboard/index.ts';
import { createEventsModule } from '../../../src/modules/events/index.ts';
import { createGatewaySimulator } from '../../../src/modules/payments/index.ts';
import { createTicketsModule } from '../../../src/modules/tickets/index.ts';
import type { OrganizerContext } from '../../../src/shared/contracts/identity.ts';
import { isDomainError } from '../../../src/shared/errors.ts';
import { createUser } from '../../helpers/auth.ts';
import { fixtureTicket } from '../../helpers/checkin.ts';
import { createTestDb, resetDb } from '../../helpers/db.ts';
import { insertEvent } from '../../helpers/events.ts';

const db = createTestDb();
afterAll(() => db.close());

const events = createEventsModule({ db });
const tickets = createTicketsModule({ db, events, gateway: createGatewaySimulator({ delayScale: 0.01 }) });
const dashboard = createDashboardModule({ db, events });
const checkin = createCheckinModule({ db, events, tickets });

let A: OrganizerContext;
let B: OrganizerContext;
beforeEach(async () => {
  await resetDb(db);
  const a = await createUser(db, 'organizer');
  const b = await createUser(db, 'organizer');
  A = { userId: a.userId, role: 'organizer', name: a.name, email: a.email };
  B = { userId: b.userId, role: 'organizer', name: b.name, email: b.email };
});

/** Cenário de dashboard-and-pricing.md §2: lotação 10, preço vigente 20000. */
async function scenario() {
  const eventId = await insertEvent(db, A.userId, { status: 'published', capacity: 10, priceCents: 20_000 });
  const t1 = await fixtureTicket(db, {
    eventId,
    status: 'confirmed',
    priceCents: 10_000,
    buyerUserId: A.userId,
  });
  const t2 = await fixtureTicket(db, {
    eventId,
    status: 'confirmed',
    priceCents: 15_000,
    channel: 'partner',
  });
  const t3 = await fixtureTicket(db, {
    eventId,
    status: 'pending',
    priceCents: 15_000,
    buyerUserId: A.userId,
  });
  const t4 = await fixtureTicket(db, { eventId, status: 'declined', priceCents: 15_000, channel: 'partner' });
  expect((await checkin.service.checkIn(A, eventId, t1.code)).outcome).toBe('ok');
  return { eventId, t1, t2, t3, t4 };
}

describe('F04 DashboardService (R12)', () => {
  it('F04-AC09 cenário roteirizado → confirmados 2, pendentes 1, check-ins 1, vagas 7, receita 25000 (≠ 2 × 20000), estornados 0', async () => {
    const { eventId } = await scenario();
    const m = await dashboard.service.getMetrics(A, eventId);
    expect(m).toEqual({
      confirmed: 2,
      pending: 1,
      checkIns: 1,
      availableSeats: 7,
      revenueCents: 25_000,
      refunded: 0,
    });
    expect(m.revenueCents).not.toBe(2 * 20_000);
  });

  it('F04-AC09 confirmados inclui os com check-in; check-in não é status separado', async () => {
    const { eventId, t2 } = await scenario();
    await checkin.service.checkIn(A, eventId, t2.code);
    const m = await dashboard.service.getMetrics(A, eventId);
    expect(m.confirmed).toBe(2);
    expect(m.checkIns).toBe(2);
    expect(m.availableSeats).toBe(7); // check-in não libera nem ocupa vaga
  });

  it('F04-AC09 vagas iguais à fonte única de F02 (getForOwner/vitrine)', async () => {
    const { eventId } = await scenario();
    const m = await dashboard.service.getMetrics(A, eventId);
    expect(m.availableSeats).toBe((await events.service.getForOwner(A, eventId)).availableSeats);
    expect(m.availableSeats).toBe((await events.service.getPublic(eventId))?.availableSeats);
  });

  it('F04-AC10 após o cancelamento (F02 real + cascata F03) → 0, 0, 0, vagas 0, receita 0, estornados 2', async () => {
    const { eventId } = await scenario();
    await events.service.cancel(A, eventId);
    expect(await dashboard.service.getMetrics(A, eventId)).toEqual({
      confirmed: 0,
      pending: 0,
      checkIns: 0, // o refunded que tinha check-in não conta
      availableSeats: 0,
      revenueCents: 0, // refunded não é receita
      refunded: 2,
    });
  });

  it('F04-AC12 X12 alterar o preço do evento depois das vendas não muda a receita (preço histórico)', async () => {
    const { eventId } = await scenario();
    const before = await dashboard.service.getMetrics(A, eventId);
    await db.query('UPDATE events SET price_cents = 99900 WHERE id = $1', [eventId]);
    const after = await dashboard.service.getMetrics(A, eventId);
    expect(after.revenueCents).toBe(before.revenueCents);
    expect(after.revenueCents).toBe(25_000);
  });

  it('X12 receita = Σ priceCents dos confirmed, ambos os canais; refunded/pending/declined/cancelled não contam', async () => {
    const eventId = await insertEvent(db, A.userId, { status: 'published', capacity: 20, priceCents: 5_000 });
    const rows: Array<[string, number, 'web' | 'partner']> = [
      ['confirmed', 1_234, 'web'],
      ['confirmed', 4_321, 'partner'],
      ['confirmed', 10_000, 'partner'],
      ['refunded', 77_777, 'web'],
      ['pending', 88_888, 'partner'],
      ['declined', 99_999, 'web'],
      ['cancelled', 11_111, 'partner'],
    ];
    for (const [status, priceCents, channel] of rows) {
      await fixtureTicket(db, {
        eventId,
        status: status as never,
        priceCents,
        channel,
        buyerUserId: channel === 'web' ? A.userId : undefined,
      });
    }
    const [sql] = await db.query<{ s: number }>(
      "SELECT sum(price_cents)::int AS s FROM tickets WHERE event_id = $1 AND status = 'confirmed'",
      [eventId],
    );
    const m = await dashboard.service.getMetrics(A, eventId);
    expect(m.revenueCents).toBe(15_555);
    expect(m.revenueCents).toBe(sql?.s);
    expect(m).toMatchObject({ confirmed: 3, pending: 1, refunded: 1, availableSeats: 16 });
  });

  it('evento sem ingressos → tudo zero e vagas = lotação', async () => {
    const eventId = await insertEvent(db, A.userId, { status: 'published', capacity: 8 });
    expect(await dashboard.service.getMetrics(A, eventId)).toEqual({
      confirmed: 0,
      pending: 0,
      checkIns: 0,
      availableSeats: 8,
      revenueCents: 0,
      refunded: 0,
    });
  });

  it('F04-AC11 organizador B não lê o painel do evento de A (not_found)', async () => {
    const { eventId } = await scenario();
    await expect(dashboard.service.getMetrics(B, eventId)).rejects.toSatisfy((e) =>
      isDomainError(e, 'not_found'),
    );
  });
});
