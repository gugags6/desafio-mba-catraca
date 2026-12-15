// F02 — redução de lotação concorrente com "compras" (preparação para X05). A compra é SIMULADA aqui com o
// mesmo protocolo contratado para F03 (lockEventForUpdate → countOccupiedSeats → INSERT), pois F03 não existe.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createEventsModule } from '../../src/modules/events/index.ts';
import type { OrganizerContext } from '../../src/shared/contracts/identity.ts';
import { createDb } from '../../src/shared/db/index.ts';
import { isDomainError } from '../../src/shared/errors.ts';
import { createUser } from '../helpers/auth.ts';
import { resetDb, testConfig } from '../helpers/db.ts';

const db = createDb(testConfig().DATABASE_URL, { max: 25 });
const events = createEventsModule({ db });

beforeEach(() => resetDb(db));
afterAll(() => db.close());

async function simulatedPurchase(eventId: string, buyerId: string, n: number): Promise<boolean> {
  return db.withTransaction(async (tx) => {
    const ev = await events.seats.lockEventForUpdate(tx, eventId);
    if (ev?.status !== 'published') return false;
    const occupied = await events.seats.countOccupiedSeats(tx, eventId);
    if (events.computeAvailableSeats(ev.capacity, occupied, ev.status) <= 0) return false;
    await tx.query(
      `INSERT INTO tickets (event_id, code, status, price_cents, channel, buyer_email, buyer_user_id)
       VALUES ($1, $2, 'pending', $3, 'web', 'c@test.local', $4)`,
      [eventId, `CC-${eventId.slice(0, 8)}-${n}`, ev.priceCents, buyerId],
    );
    return true;
  });
}

describe('F02 lotação sob concorrência', () => {
  for (const round of [1, 2]) {
    it(`20 compras simultâneas + reduções de lotação: nunca occupied > capacity (rodada ${round})`, async () => {
      const a = await createUser(db, 'organizer');
      const ctx: OrganizerContext = { userId: a.userId, role: 'organizer', name: a.name, email: a.email };
      const buyer = await createUser(db, 'participant');
      const ev = await events.service.create(ctx, {
        name: 'Corrida',
        venue: 'Arena',
        startsAt: new Date(Date.now() + 30 * 864e5),
        capacity: 15,
        priceCents: 5_000,
      });
      await events.service.publish(ctx, ev.id);

      const reduce = (capacity: number) =>
        events.service
          .update(ctx, ev.id, {
            name: 'Corrida',
            venue: 'Arena',
            startsAt: ev.startsAt,
            capacity,
            priceCents: 5_000,
          })
          .then(
            () => 'ok' as const,
            (e: unknown) => {
              if (isDomainError(e, 'capacity_below_occupied')) return 'below' as const;
              throw e;
            },
          );

      const tasks: Array<Promise<unknown>> = [];
      for (let i = 0; i < 20; i++) {
        tasks.push(simulatedPurchase(ev.id, buyer.userId, i));
        if (i % 5 === 2) tasks.push(reduce([12, 9, 6, 4][Math.floor(i / 5)] ?? 4));
      }
      const results = await Promise.all(tasks);

      const [row] = await db.query<{ capacity: number; occupied: number }>(
        `SELECT e.capacity, (SELECT count(*) FROM tickets t WHERE t.event_id = e.id AND t.status IN ('pending','confirmed'))::int AS occupied
           FROM events e WHERE e.id = $1`,
        [ev.id],
      );
      expect(row && row.occupied <= row.capacity).toBe(true);
      const accepted = results.filter((r) => r === true).length;
      expect(accepted).toBe(row?.occupied);
      expect(accepted).toBeGreaterThan(0);
    });
  }
});
