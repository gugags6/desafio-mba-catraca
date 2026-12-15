import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createCheckinModule } from '../../../src/modules/checkin/index.ts';
import { createEventsModule } from '../../../src/modules/events/index.ts';
import { createGatewaySimulator } from '../../../src/modules/payments/index.ts';
import { createTicketsModule } from '../../../src/modules/tickets/index.ts';
import { CHECKIN_MESSAGES } from '../../../src/shared/contracts/checkin-dashboard.ts';
import type { OrganizerContext } from '../../../src/shared/contracts/identity.ts';
import { isDomainError } from '../../../src/shared/errors.ts';
import { createUser } from '../../helpers/auth.ts';
import { checkedIn, fixtureTicket } from '../../helpers/checkin.ts';
import { createTestDb, resetDb } from '../../helpers/db.ts';
import { insertEvent } from '../../helpers/events.ts';

const db = createTestDb();
afterAll(() => db.close());

const events = createEventsModule({ db });
const tickets = createTicketsModule({ db, events, gateway: createGatewaySimulator({ delayScale: 0.01 }) });
const { service } = createCheckinModule({ db, events, tickets });

let A: OrganizerContext;
let B: OrganizerContext;
beforeEach(async () => {
  await resetDb(db);
  const a = await createUser(db, 'organizer');
  const b = await createUser(db, 'organizer');
  A = { userId: a.userId, role: 'organizer', name: a.name, email: a.email };
  B = { userId: b.userId, role: 'organizer', name: b.name, email: b.email };
});

const ev = (owner: OrganizerContext, status: 'published' | 'cancelled' = 'published') =>
  insertEvent(db, owner.userId, { status, capacity: 10 });

describe('F04 CheckinService (banco real)', () => {
  it('F04-AC01 código inexistente (e vazio) → "Ingresso inválido para este evento"', async () => {
    const e = await ev(A);
    for (const code of ['CAT-NAOE-XIST', '', '   ', 'x'.repeat(500)]) {
      const r = await service.checkIn(A, e, code);
      expect(r).toEqual({ outcome: 'invalid', message: CHECKIN_MESSAGES.invalid });
    }
  });

  it('F04-AC02 código válido de outro evento, inclusive do mesmo organizador → invalid; nada muda', async () => {
    const e1 = await ev(A);
    const e2 = await ev(A);
    const other = await fixtureTicket(db, { eventId: e2, status: 'confirmed', buyerUserId: A.userId });
    const r = await service.checkIn(A, e1, other.code);
    expect(r.outcome).toBe('invalid');
    expect(r.message).toBe('Ingresso inválido para este evento');
    expect(r.ticketId).toBeUndefined(); // não revela o ingresso de outro evento
    expect(await checkedIn(db, other.id)).toBe(false);
  });

  it('F04-AC03 evento cancelado com ingresso dele refunded ou cancelled → "Evento cancelado"', async () => {
    const e = await ev(A, 'cancelled');
    const r1 = await fixtureTicket(db, { eventId: e, status: 'refunded', buyerUserId: A.userId });
    const r2 = await fixtureTicket(db, { eventId: e, status: 'cancelled', channel: 'partner' });
    for (const t of [r1, r2]) {
      expect(await service.checkIn(A, e, t.code)).toMatchObject({
        outcome: 'cancelled',
        message: 'Evento cancelado',
      });
    }
  });

  it('F04-AC04 pending ou declined em evento ativo → "Ingresso não confirmado"; checked_in intacto', async () => {
    const e = await ev(A);
    for (const status of ['pending', 'declined'] as const) {
      const t = await fixtureTicket(db, { eventId: e, status, buyerUserId: A.userId });
      expect(await service.checkIn(A, e, t.code)).toMatchObject({
        outcome: 'notConfirmed',
        message: 'Ingresso não confirmado',
      });
      expect(await checkedIn(db, t.id)).toBe(false);
    }
  });

  it('F04-AC06 F04-AC05 confirmed → "Entrada liberada" e checked_in = true; o segundo → "Ingresso já utilizado"', async () => {
    const e = await ev(A);
    const t = await fixtureTicket(db, { eventId: e, status: 'confirmed', buyerUserId: A.userId });
    expect(await service.checkIn(A, e, t.code)).toEqual({
      outcome: 'ok',
      message: 'Entrada liberada',
      ticketId: t.id,
    });
    const [row] = await db.query<{ checked_in: boolean; at: boolean; status: string }>(
      'SELECT checked_in, checked_in_at IS NOT NULL AS at, status FROM tickets WHERE id = $1',
      [t.id],
    );
    expect(row).toEqual({ checked_in: true, at: true, status: 'confirmed' }); // check-in não é status
    expect(await service.checkIn(A, e, t.code)).toMatchObject({
      outcome: 'alreadyUsed',
      message: 'Ingresso já utilizado',
    });
  });

  it('F04-AC06 código normalizado (minúsculas e espaços nas pontas), canal partner funciona igual', async () => {
    const e = await ev(A);
    const t = await fixtureTicket(db, {
      eventId: e,
      status: 'confirmed',
      channel: 'partner',
      code: 'CAT-PART-0002',
    });
    expect((await service.checkIn(A, e, '  cat-part-0002 ')).outcome).toBe('ok');
    expect(await checkedIn(db, t.id)).toBe(true);
  });

  it('F04-AC07 precedência com o banco: outro evento cancelado → 1; refunded já usado em evento cancelado → 2', async () => {
    const active = await ev(A);
    const cancelled = await ev(A, 'cancelled');
    const fromCancelled = await fixtureTicket(db, {
      eventId: cancelled,
      status: 'refunded',
      buyerUserId: A.userId,
    });
    expect((await service.checkIn(A, active, fromCancelled.code)).message).toBe(CHECKIN_MESSAGES.invalid);
    const usedRefunded = await fixtureTicket(db, {
      eventId: cancelled,
      status: 'refunded',
      checkedIn: true,
      buyerUserId: A.userId,
    });
    expect((await service.checkIn(A, cancelled, usedRefunded.code)).message).toBe(CHECKIN_MESSAGES.cancelled);
  });

  it('F04-AC07 cancelado pela F02 real: confirmado já usado e pendente → "Evento cancelado"', async () => {
    const e = await ev(A);
    const used = await fixtureTicket(db, { eventId: e, status: 'confirmed', buyerUserId: A.userId });
    const pend = await fixtureTicket(db, { eventId: e, status: 'pending', buyerUserId: A.userId });
    await service.checkIn(A, e, used.code);
    await events.service.cancel(A, e);
    expect((await service.checkIn(A, e, used.code)).outcome).toBe('cancelled');
    expect((await service.checkIn(A, e, pend.code)).outcome).toBe('cancelled');
  });

  it('F04-AC11 organizador B no evento de A → not_found antes de olhar o código; checked_in intacto', async () => {
    const e = await ev(A);
    const t = await fixtureTicket(db, { eventId: e, status: 'confirmed', buyerUserId: A.userId });
    for (const code of [t.code, 'CAT-NAOE-XIST']) {
      await expect(service.checkIn(B, e, code)).rejects.toSatisfy((err) => isDomainError(err, 'not_found'));
    }
    await expect(service.checkIn(A, 'nao-e-uuid', t.code)).rejects.toSatisfy((err) =>
      isDomainError(err, 'not_found'),
    );
    await expect(service.checkIn(A, '00000000-0000-4000-8000-000000000000', t.code)).rejects.toSatisfy(
      (err) => isDomainError(err, 'not_found'),
    );
    expect(await checkedIn(db, t.id)).toBe(false);
  });
});
