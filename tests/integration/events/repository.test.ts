import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createEventsModule } from '../../../src/modules/events/index.ts';
import { createUser } from '../../helpers/auth.ts';
import { createTestDb, resetDb } from '../../helpers/db.ts';
import { insertEvent, insertTickets } from '../../helpers/events.ts';

describe('F02 contagem de vagas com banco (R05)', () => {
  const db = createTestDb();
  const events = createEventsModule({ db });

  beforeEach(() => resetDb(db));
  afterAll(() => db.close());

  it('F02-AC11 só pending + confirmed ocupam vaga; declined/cancelled/refunded não', async () => {
    const org = await createUser(db, 'organizer');
    const buyer = await createUser(db, 'participant');
    const id = await insertEvent(db, org.userId, { capacity: 10 });
    await insertTickets(db, id, buyer.userId, 'pending', 2);
    await insertTickets(db, id, buyer.userId, 'confirmed', 3);
    for (const s of ['declined', 'cancelled', 'refunded'] as const)
      await insertTickets(db, id, buyer.userId, s, 1);

    expect(await events.seats.countOccupiedSeats(db, id)).toBe(5);
    expect((await events.service.getPublic(id))?.availableSeats).toBe(5);
    expect((await events.service.listPublic()).find((e) => e.id === id)?.availableSeats).toBe(5);
    expect((await events.service.getForOwner({ ...org, role: 'organizer' }, id)).availableSeats).toBe(5);
    await db.withTransaction(async (tx) => {
      expect(await events.seats.countOccupiedSeats(tx, id)).toBe(5);
    });
  });

  it('F02-AC11 evento cancelado → 0 vagas, mesmo com ocupação menor que a lotação', async () => {
    const org = await createUser(db, 'organizer');
    const id = await insertEvent(db, org.userId, { capacity: 10, status: 'cancelled' });
    expect((await events.service.getForOwner({ ...org, role: 'organizer' }, id)).availableSeats).toBe(0);
  });

  it('lockEventForUpdate / lockEventForShare devolvem o evento ou null (inexistente / não UUID)', async () => {
    const org = await createUser(db, 'organizer');
    const id = await insertEvent(db, org.userId);
    await db.withTransaction(async (tx) => {
      expect((await events.seats.lockEventForUpdate(tx, id))?.id).toBe(id);
      expect((await events.seats.lockEventForShare(tx, id))?.ownerId).toBe(org.userId);
      expect(await events.seats.lockEventForUpdate(tx, '00000000-0000-4000-8000-000000000000')).toBeNull();
      expect(await events.seats.lockEventForShare(tx, 'nao-e-uuid')).toBeNull();
    });
  });
});
