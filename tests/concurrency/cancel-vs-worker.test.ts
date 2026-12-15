// F03-AC14 (R11): cancelamento do evento × aplicação do resultado do gateway, em paralelo, repetidas vezes.
// Invariante: nenhum ingresso termina pending/confirmed em evento cancelled; nenhum job fica preso.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OrganizerContext, ParticipantContext } from '../../src/shared/contracts/identity.ts';
import { createUser } from '../helpers/auth.ts';
import { createTestDb, resetDb } from '../helpers/db.ts';
import { insertEvent } from '../helpers/events.ts';
import { buildF03, card, invariantR11, makeJobsDue } from '../helpers/tickets.ts';

const db = createTestDb();
const { app, modules, worker } = buildF03(db);
let owner: OrganizerContext;
let buyer: ParticipantContext;

const REPETITIONS = 20;
const PER_EVENT = 4;
const JITTER: Array<[number, number]> = [
  [0, 0],
  [0, 2],
  [2, 0],
  [0, 8],
  [8, 0],
  [15, 0],
  [25, 0],
  [40, 0],
  [80, 0],
  [0, 15],
];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
  await resetDb(db);
  const o = await createUser(db, 'organizer');
  owner = { userId: o.userId, role: 'organizer', name: o.name, email: o.email };
  const p = await createUser(db, 'participant');
  buyer = { userId: p.userId, role: 'participant', name: p.name, email: p.email };
});
afterAll(async () => {
  await app.close();
  await db.close();
});

describe('F03-AC14 corrida cancelamento × worker', () => {
  it(`F03-AC14 ${REPETITIONS} repetições de Promise.all([cancel, runOnce]) → invariante R11 = 0 em todas`, async () => {
    const tally = { refunded: 0, cancelled: 0, done: 0, discarded: 0 };
    for (let rep = 1; rep <= REPETITIONS; rep++) {
      const eventId = await insertEvent(db, owner.userId, { status: 'published', capacity: 10 });
      for (let i = 0; i < PER_EVENT; i++) {
        // aprovações e uma recusa: a corrida cobre T1, T2 e T3/T4
        await modules.tickets.purchase.purchase({
          channel: 'web',
          eventId,
          buyer,
          buyerEmail: 'corrida@test.local',
          cardNumber: card(i === 0 ? '0002' : '0001'),
        });
      }
      await makeJobsDue(db);
      // Atrasos variados (0–80 ms) em cada lado: cobre cancelamento primeiro, worker primeiro e o
      // entrelaçamento em que um espera o lock do outro (FOR SHARE × FOR UPDATE no evento).
      const [cancelDelay, workerDelay] = JITTER[rep % JITTER.length] as [number, number];
      const [, ran] = await Promise.all([
        sleep(cancelDelay).then(() => modules.events.service.cancel(owner, eventId)),
        sleep(workerDelay).then(() => worker.runOnce(PER_EVENT)),
      ]);
      // jobs que o worker não pegou na corrida respondem "tarde"
      const late = await worker.runOnce(PER_EVENT);

      expect(await invariantR11(db), `repetição ${rep}`).toBe(0);
      const rows = await db.query<{ status: string; job: string }>(
        `SELECT t.status, j.status AS job FROM tickets t JOIN payment_jobs j ON j.ticket_id = t.id WHERE t.event_id = $1`,
        [eventId],
      );
      expect(rows).toHaveLength(PER_EVENT);
      for (const r of rows) {
        expect(['refunded', 'cancelled', 'declined'], `repetição ${rep}`).toContain(r.status);
        expect(['done', 'discarded'], `repetição ${rep}`).toContain(r.job);
      }
      tally.refunded += rows.filter((r) => r.status === 'refunded').length;
      tally.cancelled += rows.filter((r) => r.status === 'cancelled').length;
      tally.done += ran.done + late.done;
      tally.discarded += ran.discarded + late.discarded;
    }
    console.info(`[F03-AC14] ${REPETITIONS} repetições: ${JSON.stringify(tally)}`);
    expect(tally.done + tally.discarded).toBe(REPETITIONS * PER_EVENT);
    // as duas ordens aconteceram: o worker venceu (refunded) e o cancelamento venceu (discarded)
    expect(tally.refunded).toBeGreaterThan(0);
    expect(tally.discarded).toBeGreaterThan(0);
  });
});
