// F06 — EventTicketsQuery.listForEvent contra o PostgreSQL real.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createEventTicketsQuery } from '../../../src/modules/event-tickets/query.ts';
import { createUser } from '../../helpers/auth.ts';
import { createTestDb, resetDb } from '../../helpers/db.ts';
import { insertEvent } from '../../helpers/events.ts';
import { insertF06Ticket } from './helpers.ts';

const db = createTestDb();
const query = createEventTicketsQuery({ db });
let ownerA: string;
let ownerB: string;
let buyer: string;

beforeEach(async () => {
  await resetDb(db);
  ownerA = (await createUser(db, 'organizer')).userId;
  ownerB = (await createUser(db, 'organizer')).userId;
  buyer = (await createUser(db, 'participant')).userId;
});
afterAll(async () => {
  await db.close();
});

const at = (min: number) => new Date(Date.UTC(2026, 11, 17, 13, min));

describe('F06 EventTicketsQuery.listForEvent', () => {
  it('F06-AC01 devolve todos os ingressos dos dois canais, em ordem de criação, com as colunas da spec', async () => {
    const e = await insertEvent(db, ownerA, { capacity: 10 });
    // inseridos fora de ordem: a ordem vem de created_at
    const t3 = await insertF06Ticket(db, {
      eventId: e,
      status: 'pending',
      buyerUserId: buyer,
      createdAt: at(3),
    });
    const t1 = await insertF06Ticket(db, {
      eventId: e,
      status: 'confirmed',
      buyerUserId: buyer,
      buyerEmail: 'web@test.local',
      checkedIn: true,
      createdAt: at(1),
    });
    const t2 = await insertF06Ticket(db, {
      eventId: e,
      status: 'declined',
      channel: 'partner',
      buyerEmail: 'api@test.local',
      priceCents: 15_000,
      createdAt: at(2),
    });

    const rows = await query.listForEvent(ownerA, e, 'all');
    expect(rows.map((r) => r.id)).toEqual([t1.id, t2.id, t3.id]);
    expect(rows[0]).toEqual({
      id: t1.id,
      code: t1.code,
      status: 'confirmed',
      channel: 'web',
      buyerEmail: 'web@test.local',
      checkedIn: true,
      priceCents: 10_000,
      createdAt: at(1),
    });
    expect(rows[1]).toMatchObject({ channel: 'partner', status: 'declined', priceCents: 15_000 });
    expect(Object.keys(rows[0] ?? {}).sort()).toEqual(
      ['buyerEmail', 'channel', 'checkedIn', 'code', 'createdAt', 'id', 'priceCents', 'status'].sort(),
    );
  });

  it('F06-AC02 ingressos de outro evento do mesmo dono não aparecem; evento sem ingressos → lista vazia', async () => {
    const e = await insertEvent(db, ownerA);
    const other = await insertEvent(db, ownerA);
    const empty = await insertEvent(db, ownerA);
    const mine = await insertF06Ticket(db, { eventId: e, status: 'confirmed', buyerUserId: buyer });
    await insertF06Ticket(db, { eventId: other, status: 'confirmed', buyerUserId: buyer });
    await insertF06Ticket(db, { eventId: other, status: 'pending', channel: 'partner' });

    expect((await query.listForEvent(ownerA, e, 'all')).map((r) => r.id)).toEqual([mine.id]);
    expect(await query.listForEvent(ownerA, other, 'all')).toHaveLength(2);
    expect(await query.listForEvent(ownerA, empty, 'all')).toEqual([]);
  });

  it('F06-AC03 o preço é o histórico do ingresso, mesmo depois de alterar o preço do evento', async () => {
    const e = await insertEvent(db, ownerA, { priceCents: 10_000 });
    await insertF06Ticket(db, { eventId: e, status: 'confirmed', buyerUserId: buyer, priceCents: 10_000 });
    await db.query('UPDATE events SET price_cents = 30000 WHERE id = $1', [e]);
    const [row] = await query.listForEvent(ownerA, e, 'all');
    expect(row?.priceCents).toBe(10_000);
  });

  it('F06-AC04 filtro por status devolve só o status pedido', async () => {
    const e = await insertEvent(db, ownerA);
    await insertF06Ticket(db, { eventId: e, status: 'confirmed', buyerUserId: buyer });
    await insertF06Ticket(db, { eventId: e, status: 'confirmed', channel: 'partner' });
    await insertF06Ticket(db, { eventId: e, status: 'pending', buyerUserId: buyer });
    await insertF06Ticket(db, { eventId: e, status: 'declined', channel: 'partner' });

    const count = async (f: Parameters<typeof query.listForEvent>[2]) =>
      (await query.listForEvent(ownerA, e, f)).map((r) => r.status);
    expect(await count('confirmed')).toEqual(['confirmed', 'confirmed']);
    expect(await count('pending')).toEqual(['pending']);
    expect(await count('declined')).toEqual(['declined']);
    expect(await count('cancelled')).toEqual([]);
    expect(await count('refunded')).toEqual([]);
    expect(await count('all')).toHaveLength(4);
  });

  it('F06-AC07 dono errado → lista vazia (filtro de dono na SQL); ids malformados → lista vazia', async () => {
    const e = await insertEvent(db, ownerA);
    await insertF06Ticket(db, { eventId: e, status: 'confirmed', buyerUserId: buyer });
    expect(await query.listForEvent(ownerB, e, 'all')).toEqual([]);
    expect(await query.listForEvent(ownerB, e, 'confirmed')).toEqual([]);
    expect(await query.listForEvent(ownerA, 'nao-e-uuid', 'all')).toEqual([]);
    expect(await query.listForEvent('nao-e-uuid', e, 'all')).toEqual([]);
  });
});
