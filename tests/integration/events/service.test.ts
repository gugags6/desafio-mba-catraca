import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createEventsModule } from '../../../src/modules/events/index.ts';
import type { EventInput } from '../../../src/shared/contracts/events.ts';
import type { OrganizerContext } from '../../../src/shared/contracts/identity.ts';
import { isDomainError } from '../../../src/shared/errors.ts';
import { createUser } from '../../helpers/auth.ts';
import { createTestDb, resetDb } from '../../helpers/db.ts';
import { insertTickets } from '../../helpers/events.ts';

const db = createTestDb();
let now = new Date('2027-01-01T12:00:00.000Z');
const clock = { now: () => now };

function input(overrides: Partial<EventInput> = {}): EventInput {
  return {
    name: 'Show',
    venue: 'Teatro',
    startsAt: new Date(now.getTime() + 30 * 864e5),
    capacity: 10,
    priceCents: 10_000,
    ...overrides,
  };
}
async function organizer(): Promise<OrganizerContext> {
  const u = await createUser(db, 'organizer');
  return { userId: u.userId, role: 'organizer', name: u.name, email: u.email };
}
async function errorOf(p: Promise<unknown>): Promise<unknown> {
  return p.then(
    () => null,
    (e: unknown) => e,
  );
}

beforeEach(async () => {
  await resetDb(db);
  now = new Date('2027-01-01T12:00:00.000Z');
});
afterAll(() => db.close());

describe('F02 EventService', () => {
  it('F02-AC01 create grava draft com ownerId do organizador e não aparece na vitrine', async () => {
    const events = createEventsModule({ db, clock });
    const a = await organizer();
    const ev = await events.service.create(a, input());
    expect(ev).toMatchObject({ status: 'draft', ownerId: a.userId, priceCents: 10_000, capacity: 10 });
    expect(await events.service.listPublic()).toEqual([]);
    expect(await events.service.getPublic(ev.id)).toBeNull();
  });

  it('F02-AC02 create rejeita no domínio (validation_failed) e não grava', async () => {
    const events = createEventsModule({ db, clock });
    const a = await organizer();
    for (const bad of [
      input({ name: ' ' }),
      input({ venue: '' }),
      input({ startsAt: now }),
      input({ startsAt: new Date(now.getTime() - 1) }),
      input({ startsAt: new Date(Number.NaN) }),
      input({ capacity: 1.5 }),
      input({ capacity: 0 }),
      input({ priceCents: 0 }),
      input({ priceCents: -100 }),
    ]) {
      expect(isDomainError(await errorOf(events.service.create(a, bad)), 'validation_failed')).toBe(true);
    }
    const [c] = await db.query<{ n: string }>('SELECT count(*) AS n FROM events');
    expect(c?.n).toBe('0');
  });

  it('F02-AC03 update com startsAt no passado → validation_failed; update válido persiste', async () => {
    const events = createEventsModule({ db, clock });
    const a = await organizer();
    const ev = await events.service.create(a, input());
    const err = await errorOf(
      events.service.update(a, ev.id, input({ startsAt: new Date(now.getTime() - 60_000) })),
    );
    expect(isDomainError(err, 'validation_failed')).toBe(true);
    if (isDomainError(err)) expect(err.fields?.startsAt).toBe('A data de início deve estar no futuro.');
    const updated = await events.service.update(
      a,
      ev.id,
      input({ name: 'Novo', capacity: 12, priceCents: 17_550 }),
    );
    expect(updated).toMatchObject({ name: 'Novo', capacity: 12, priceCents: 17_550, status: 'draft' });
  });

  it('F02-AC03 R01 vale em TODA edição, inclusive de evento publicado cujo início já passou (A06)', async () => {
    const events = createEventsModule({ db, clock });
    const a = await organizer();
    const ev = await events.service.create(a, input({ startsAt: new Date(now.getTime() + 3600_000) }));
    await events.service.publish(a, ev.id);
    now = new Date(now.getTime() + 2 * 3600_000); // o evento já começou
    expect((await events.service.getPublic(ev.id))?.id).toBe(ev.id); // continua visível (A06)
    const err = await errorOf(events.service.update(a, ev.id, input({ startsAt: ev.startsAt })));
    expect(isDomainError(err, 'validation_failed')).toBe(true);
  });

  it('F02-AC05 cancelar é irreversível: publicar, editar e cancelar de novo → invalid_event_state', async () => {
    const events = createEventsModule({ db, clock });
    const a = await organizer();
    const ev = await events.service.create(a, input());
    await events.service.publish(a, ev.id);
    const c = await events.service.cancel(a, ev.id);
    expect(c.status).toBe('cancelled');
    expect(c.cancelledAt).toBeInstanceOf(Date);
    expect(await events.service.listPublic()).toEqual([]);
    for (const op of [
      () => events.service.publish(a, ev.id),
      () => events.service.update(a, ev.id, input()),
      () => events.service.cancel(a, ev.id),
    ]) {
      expect(isDomainError(await errorOf(op()), 'invalid_event_state')).toBe(true);
    }
    expect((await events.service.getForOwner(a, ev.id)).status).toBe('cancelled');
  });

  it('F02-AC05 cancelar draft é permitido (D04); publicar duas vezes → invalid_event_state', async () => {
    const events = createEventsModule({ db, clock });
    const a = await organizer();
    const d = await events.service.create(a, input());
    expect((await events.service.cancel(a, d.id)).status).toBe('cancelled');
    const p = await events.service.create(a, input());
    await events.service.publish(a, p.id);
    expect(isDomainError(await errorOf(events.service.publish(a, p.id)), 'invalid_event_state')).toBe(true);
  });

  it('F02-AC06 com 2 pending + 1 confirmed (+1 declined): lotação 2 → capacity_below_occupied; 3 → aceito', async () => {
    const events = createEventsModule({ db, clock });
    const a = await organizer();
    const buyer = await createUser(db, 'participant');
    const ev = await events.service.create(a, input());
    await events.service.publish(a, ev.id);
    await insertTickets(db, ev.id, buyer.userId, 'pending', 2);
    await insertTickets(db, ev.id, buyer.userId, 'confirmed', 1);
    await insertTickets(db, ev.id, buyer.userId, 'declined', 1);
    const err = await errorOf(events.service.update(a, ev.id, input({ capacity: 2 })));
    expect(isDomainError(err, 'capacity_below_occupied')).toBe(true);
    if (isDomainError(err))
      expect(err.fields?.capacity).toBe('A lotação não pode ser menor que as vagas já ocupadas (3).');
    expect((await events.service.update(a, ev.id, input({ capacity: 3 }))).capacity).toBe(3);
    expect((await events.service.getForOwner(a, ev.id)).availableSeats).toBe(0);
  });

  it('F02-AC07 mudar o preço do evento não altera priceCents de nenhum ingresso existente', async () => {
    const events = createEventsModule({ db, clock });
    const a = await organizer();
    const buyer = await createUser(db, 'participant');
    const ev = await events.service.create(a, input({ priceCents: 10_000 }));
    await events.service.publish(a, ev.id);
    await insertTickets(db, ev.id, buyer.userId, 'confirmed', 2, 10_000);
    await insertTickets(db, ev.id, buyer.userId, 'pending', 1, 12_000);
    const before = await db.query('SELECT id, price_cents FROM tickets ORDER BY id');
    await events.service.update(a, ev.id, input({ priceCents: 99_999 }));
    expect(await db.query('SELECT id, price_cents FROM tickets ORDER BY id')).toEqual(before);
    expect((await events.service.getForOwner(a, ev.id)).priceCents).toBe(99_999);
  });

  it('F02-AC08 listForOwner traz somente eventos do próprio organizador', async () => {
    const events = createEventsModule({ db, clock });
    const a = await organizer();
    const b = await organizer();
    const ea = await events.service.create(a, input({ name: 'De A' }));
    const eb = await events.service.create(b, input({ name: 'De B' }));
    expect((await events.service.listForOwner(a)).map((e) => e.id)).toEqual([ea.id]);
    expect((await events.service.listForOwner(b)).map((e) => e.id)).toEqual([eb.id]);
  });

  it('F02-AC10 operações de B no evento de A → not_found idêntico a inexistente; banco intacto', async () => {
    const events = createEventsModule({ db, clock });
    const a = await organizer();
    const b = await organizer();
    const ev = await events.service.create(a, input());
    const snapshot = await db.query('SELECT * FROM events');
    for (const id of [ev.id, '00000000-0000-4000-8000-000000000000', 'nao-e-uuid']) {
      for (const op of [
        () => events.service.getForOwner(b, id),
        () => events.service.update(b, id, input({ name: 'Hack' })),
        () => events.service.publish(b, id),
        () => events.service.cancel(b, id),
      ]) {
        const err = await errorOf(op());
        expect(isDomainError(err, 'not_found')).toBe(true);
        if (isDomainError(err)) expect(err.message).toBe('Evento não encontrado.');
      }
    }
    expect(await db.query('SELECT * FROM events')).toEqual(snapshot);
  });

  it('F02-AC12 handler de onEventCancelled que lança erro desfaz tudo: evento continua published', async () => {
    const events = createEventsModule({ db, clock });
    const a = await organizer();
    const ev = await events.service.create(a, input());
    await events.service.publish(a, ev.id);
    let sawCancelledInsideTx = false;
    events.registry.onEventCancelled(async (tx, event) => {
      const r = await tx.query<{ status: string }>('SELECT status FROM events WHERE id = $1', [event.id]);
      sawCancelledInsideTx = r.rows[0]?.status === 'cancelled' && event.status === 'cancelled';
      throw new Error('falha simulada no handler');
    });
    await expect(events.service.cancel(a, ev.id)).rejects.toThrow('falha simulada no handler');
    expect(sawCancelledInsideTx).toBe(true); // o handler rodou DEPOIS do UPDATE, na mesma tx
    const after = await events.service.getForOwner(a, ev.id);
    expect(after.status).toBe('published');
    expect(after.cancelledAt).toBeNull();
    expect((await events.service.getPublic(ev.id))?.id).toBe(ev.id);
  });

  it('F02-AC12 handlers rodam em ordem de registro na mesma tx; escritas deles são confirmadas com o cancelamento', async () => {
    const events = createEventsModule({ db, clock });
    const a = await organizer();
    const buyer = await createUser(db, 'participant');
    const ev = await events.service.create(a, input());
    await events.service.publish(a, ev.id);
    await insertTickets(db, ev.id, buyer.userId, 'pending', 1);
    const order: string[] = [];
    // Simula a cascata de F03 (apenas no teste: F02 nunca escreve em tickets).
    events.registry.onEventCancelled(async (tx, event) => {
      order.push('h1');
      await tx.query(`UPDATE tickets SET status = 'cancelled' WHERE event_id = $1 AND status = 'pending'`, [
        event.id,
      ]);
    });
    events.registry.onEventCancelled(async () => {
      order.push('h2');
    });
    await events.service.cancel(a, ev.id);
    expect(order).toEqual(['h1', 'h2']);
    const [t] = await db.query<{ status: string }>('SELECT status FROM tickets WHERE event_id = $1', [ev.id]);
    expect(t?.status).toBe('cancelled');
  });
});
