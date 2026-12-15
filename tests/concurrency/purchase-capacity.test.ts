// F03-AC06 (R07): 30 compras DISPARADAS SIMULTANEAMENTE por HTTP real (servidor em porta efêmera + fetch)
// contra o PostgreSQL real, em evento de lotação 5 → exatamente 5 aceitas e 25 sold_out. Rodadas com eventos novos.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../src/shared/db/index.ts';
import { createTestDb, resetDb } from '../helpers/db.ts';
import { eventForm } from '../helpers/events.ts';
import { FORM } from '../helpers/identity.ts';
import { type Actors, buildF03, card, publishedEvent, seedAndLogin } from '../helpers/tickets.ts';

const db = createTestDb();
const { app } = buildF03(db);
let who: Actors;
let base = '';

const N = 30;
const CAPACITY = 5;

beforeAll(async () => {
  await app.ready();
  await resetDb(db);
  who = await seedAndLogin(app, db);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  if (!addr || typeof addr === 'string') throw new Error('sem endereço');
  base = `http://127.0.0.1:${addr.port}`;
});
afterAll(async () => {
  await app.close();
  await db.close();
});

/** Dispara as N compras de uma vez: todos os fetch são criados antes de qualquer await. */
async function burst(eventId: string): Promise<number[]> {
  const body = new URLSearchParams({ buyerEmail: 'carga@test.local', cardNumber: card('0003') }).toString();
  const requests = Array.from({ length: N }, () =>
    fetch(`${base}/events/${eventId}/purchase`, {
      method: 'POST',
      redirect: 'manual',
      headers: { ...FORM, cookie: who.P, origin: base },
      body,
    }).then(async (r) => {
      await r.arrayBuffer();
      return r.status;
    }),
  );
  return Promise.all(requests);
}

async function occupiedSeats(eventId: string): Promise<{ occupied: number; total: number }> {
  const [r] = await db.query<{ occupied: number; total: number }>(
    `SELECT count(*) FILTER (WHERE status IN ('pending','confirmed'))::int AS occupied, count(*)::int AS total
       FROM tickets WHERE event_id = $1`,
    [eventId],
  );
  return r ?? { occupied: -1, total: -1 };
}

describe('F03-AC06 concorrência R07 por HTTP real', () => {
  for (const round of [1, 2, 3]) {
    it(`F03-AC06 rodada ${round}: ${N} compras simultâneas, lotação ${CAPACITY} → 5 aceitas e 25 sold_out (evento novo)`, async () => {
      const eventId = await publishedEvent(db, who.aId, CAPACITY);
      const statuses = await burst(eventId);
      const accepted = statuses.filter((s) => s === 303).length;
      const soldOut = statuses.filter((s) => s === 409).length;
      console.info(
        `[F03-AC06] rodada ${round}: aceitas=${accepted} sold_out=${soldOut} outros=${N - accepted - soldOut}`,
      );
      expect({ accepted, soldOut }).toEqual({ accepted: CAPACITY, soldOut: N - CAPACITY });
      expect(await occupiedSeats(eventId)).toEqual({ occupied: CAPACITY, total: CAPACITY });
      const [jobs] = await db.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM payment_jobs j JOIN tickets t ON t.id = j.ticket_id WHERE t.event_id = $1',
        [eventId],
      );
      expect(jobs?.n).toBe(CAPACITY);
    });
  }

  it('X05 após a carga, a vitrine mostra 0 vagas e F02 recusa reduzir a lotação abaixo dos ingressos reais de F03', async () => {
    const eventId = await publishedEvent(db, who.aId, CAPACITY);
    await burst(eventId);
    const detail = await fetch(`${base}/events/${eventId}`).then((r) => r.text());
    expect(detail).toMatch(/data-available-seats="0"/);
    expect(detail).toContain('data-purchase="login"'); // visitante
    const reduce = await fetch(`${base}/organizer/events/${eventId}`, {
      method: 'POST',
      redirect: 'manual',
      headers: { ...FORM, cookie: who.A, origin: base },
      body: eventForm({ capacity: String(CAPACITY - 1) }),
    });
    expect(reduce.status).toBe(422);
    const [ev] = await db.query<{ capacity: number }>('SELECT capacity FROM events WHERE id = $1', [eventId]);
    expect(ev?.capacity).toBe(CAPACITY);
  });
});

/**
 * Sentinela (testing-strategy.md §2): a MESMA carga contra uma compra ingênua, sem lock, definida só aqui.
 * Se ela não vender além da lotação, a carga perdeu poder de detecção e o teste acima não prova nada.
 */
async function naivePurchase(dbx: Db, eventId: string, userId: string, i: number): Promise<boolean> {
  return dbx.withTransaction(async (tx) => {
    const [ev] = (
      await tx.query<{ capacity: number }>('SELECT capacity FROM events WHERE id = $1', [eventId])
    ).rows;
    const [c] = (
      await tx.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM tickets WHERE event_id = $1 AND status IN ('pending','confirmed')",
        [eventId],
      )
    ).rows;
    await tx.query('SELECT pg_sleep(0.02)'); // janela entre ler e gravar, como numa requisição real
    if ((c?.n ?? 0) >= (ev?.capacity ?? 0)) return false;
    await tx.query(
      `INSERT INTO tickets (event_id, code, status, price_cents, channel, buyer_email, buyer_user_id)
       VALUES ($1, $2, 'pending', 100, 'web', 'naive@test.local', $3)`,
      [eventId, `NAIVE-${Date.now()}-${i}`, userId],
    );
    return true;
  });
}

describe('F03-AC06 sentinela', () => {
  it('F03-AC06 sentinela: a mesma carga contra uma compra SEM lock vende além da lotação (o teste detecta overselling)', async () => {
    const eventId = await publishedEvent(db, who.aId, CAPACITY);
    const results = await Promise.all(
      Array.from({ length: N }, (_, i) => naivePurchase(db, eventId, who.pId, i)),
    );
    const accepted = results.filter(Boolean).length;
    console.info(`[F03-AC06 sentinela] compra ingênua aceitou ${accepted} de ${N} com lotação ${CAPACITY}`);
    expect(accepted).toBeGreaterThan(CAPACITY);
  });
});
