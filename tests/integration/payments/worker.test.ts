import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createEventsModule } from '../../../src/modules/events/index.ts';
import { createGatewaySimulator, createPaymentWorker } from '../../../src/modules/payments/index.ts';
import { createTicketsModule } from '../../../src/modules/tickets/index.ts';
import type { OrganizerContext, ParticipantContext } from '../../../src/shared/contracts/identity.ts';
import type { TicketTransitions } from '../../../src/shared/contracts/tickets.ts';
import { isDomainError } from '../../../src/shared/errors.ts';
import { createUser } from '../../helpers/auth.ts';
import { createTestDb, resetDb } from '../../helpers/db.ts';
import { insertEvent } from '../../helpers/events.ts';
import { card, jobStatus, makeJobsDue, occupied, ticketStatus } from '../../helpers/tickets.ts';

const db = createTestDb();
afterAll(() => db.close());

const silent = { info() {}, error() {} };

function build(delayScale = 0.01) {
  const events = createEventsModule({ db });
  const tickets = createTicketsModule({ db, events, gateway: createGatewaySimulator({ delayScale }) });
  const worker = createPaymentWorker({
    db,
    transitions: tickets.transitions,
    seats: events.seats,
    pollMs: 10,
    log: silent,
  });
  return { events, tickets, worker };
}

let owner: OrganizerContext;
let buyer: ParticipantContext;
beforeEach(async () => {
  await resetDb(db);
  const o = await createUser(db, 'organizer');
  owner = { userId: o.userId, role: 'organizer', name: o.name, email: o.email };
  const p = await createUser(db, 'participant');
  buyer = { userId: p.userId, role: 'participant', name: p.name, email: p.email };
});

type Built = ReturnType<typeof build>;
function buy(t: Built['tickets'], eventId: string, final: string) {
  return t.purchase.purchase({
    channel: 'web',
    eventId,
    buyer,
    buyerEmail: 'w@test.local',
    cardNumber: card(final),
  });
}

async function until(cond: () => Promise<boolean>, timeoutMs: number): Promise<number> {
  const t0 = performance.now();
  while (!(await cond())) {
    if (performance.now() - t0 > timeoutMs) throw new Error(`timeout após ${timeoutMs} ms`);
    await new Promise((r) => setTimeout(r, 10));
  }
  return performance.now() - t0;
}

describe('F03 PaymentWorker', () => {
  it('F03-AC07 status final por final de cartão: 0001/0003 → confirmed; 0002/0004/9999 → declined; jobs done', async () => {
    const { tickets, worker } = build();
    const eventId = await insertEvent(db, owner.userId, { capacity: 10 });
    const expected = {
      '0001': 'confirmed',
      '0002': 'declined',
      '0003': 'confirmed',
      '0004': 'declined',
      '9999': 'declined',
    };
    const ids: Record<string, string> = {};
    for (const final of Object.keys(expected)) ids[final] = (await buy(tickets, eventId, final)).ticketId;
    await makeJobsDue(db);
    await worker.runOnce();
    for (const [final, status] of Object.entries(expected)) {
      expect(await ticketStatus(db, ids[final] as string), final).toBe(status);
      expect(await jobStatus(db, ids[final] as string), final).toBe('done');
    }
  });

  it('F03-AC07 tempo entre compra e mudança de status respeita a faixa escalada (start() real, sem antecipar jobs)', async () => {
    const { tickets, worker } = build(0.01); // 0001 → 20–50 ms; 0003 → 300–400 ms
    const eventId = await insertEvent(db, owner.userId, { capacity: 10 });
    worker.start();
    try {
      const fast = await buy(tickets, eventId, '0001');
      const slow = await buy(tickets, eventId, '0003');
      const tFast = await until(async () => (await ticketStatus(db, fast.ticketId)) !== 'pending', 5000);
      expect(await ticketStatus(db, fast.ticketId)).toBe('confirmed');
      expect(await ticketStatus(db, slow.ticketId)).toBe('pending'); // lento ainda não respondeu
      await until(async () => (await ticketStatus(db, slow.ticketId)) !== 'pending', 5000);
      const [d] = await db.query<{ ms: number }>(
        `SELECT extract(epoch FROM (t.status_changed_at - t.created_at)) * 1000 AS ms
           FROM tickets t WHERE t.id = $1`,
        [slow.ticketId],
      );
      expect(Number(d?.ms)).toBeGreaterThanOrEqual(300);
      expect(tFast).toBeLessThan(2000);
    } finally {
      await worker.stop();
    }
  });

  it('F03-AC08 recusa libera vaga: lotação 1, final 0002 → declined; nova compra é aceita', async () => {
    const { tickets, worker } = build();
    const eventId = await insertEvent(db, owner.userId, { capacity: 1 });
    const first = await buy(tickets, eventId, '0002');
    await expect(buy(tickets, eventId, '0001')).rejects.toSatisfy((e) => isDomainError(e, 'sold_out'));
    await makeJobsDue(db);
    await worker.runOnce();
    expect(await ticketStatus(db, first.ticketId)).toBe('declined');
    expect(await occupied(db, eventId)).toBe(0);
    const second = await buy(tickets, eventId, '0001');
    expect(second.status).toBe('pending');
    expect(await occupied(db, eventId)).toBe(1);
  });

  for (const final of ['0003', '0004'] as const) {
    it(`F03-AC13 resposta tardia (${final}): evento cancelado antes do gateway → ingresso continua cancelled e job discarded, sem erro`, async () => {
      const { tickets, events, worker } = build();
      const eventId = await insertEvent(db, owner.userId, { capacity: 5 });
      const r = await buy(tickets, eventId, final);
      await events.service.cancel(owner, eventId);
      expect(await ticketStatus(db, r.ticketId)).toBe('cancelled');
      await makeJobsDue(db); // "o gateway responde"
      const res = await worker.runOnce();
      expect(res).toEqual({ done: 0, discarded: 1 });
      expect(await ticketStatus(db, r.ticketId)).toBe('cancelled');
      expect(await jobStatus(db, r.ticketId)).toBe('discarded');
      const [j] = await db.query<{ last_error: string | null; processed_at: Date | null }>(
        'SELECT last_error, processed_at FROM payment_jobs WHERE ticket_id = $1',
        [r.ticketId],
      );
      expect(j?.last_error).toBeNull();
      expect(j?.processed_at).not.toBeNull();
    });
  }

  it('F03-AC13 resposta tardia não altera refunded: confirmado → evento cancelado → reentrega do job aprovando é descartada', async () => {
    const { tickets, events, worker } = build();
    const eventId = await insertEvent(db, owner.userId, { capacity: 5 });
    const r = await buy(tickets, eventId, '0001');
    await makeJobsDue(db);
    await worker.runOnce();
    await events.service.cancel(owner, eventId);
    expect(await ticketStatus(db, r.ticketId)).toBe('refunded');
    // reentrega do gateway: o mesmo job volta à fila (ticket_id é UNIQUE em payment_jobs)
    await db.query(
      "UPDATE payment_jobs SET status = 'queued', processed_at = NULL, available_at = now() WHERE ticket_id = $1",
      [r.ticketId],
    );
    expect(await worker.runOnce()).toEqual({ done: 0, discarded: 1 });
    expect(await ticketStatus(db, r.ticketId)).toBe('refunded');
  });

  it('F03-AC15 outbox: job persistido sobrevive ao "reinício" e um worker novo o processa', async () => {
    const first = build();
    const eventId = await insertEvent(db, owner.userId, { capacity: 5 });
    const r = await buy(first.tickets, eventId, '0001');
    first.worker.start();
    await first.worker.stop(); // aplicação cai antes do job vencer
    expect(await ticketStatus(db, r.ticketId)).toBe('pending');
    expect(await jobStatus(db, r.ticketId)).toBe('queued');
    await makeJobsDue(db); // tempo passou durante a queda
    const restarted = build(); // novos módulos e novo worker, mesmo banco
    restarted.worker.start();
    try {
      await until(async () => (await ticketStatus(db, r.ticketId)) !== 'pending', 5000);
    } finally {
      await restarted.worker.stop();
    }
    expect(await ticketStatus(db, r.ticketId)).toBe('confirmed');
    expect(await jobStatus(db, r.ticketId)).toBe('done');
  });

  it('erro inesperado no job: ROLLBACK, attempts+1, last_error e nova tentativa em ~5 s; depois processa', async () => {
    const { tickets, events } = build();
    const eventId = await insertEvent(db, owner.userId, { capacity: 5 });
    const r = await buy(tickets, eventId, '0001');
    let fail = true;
    const flaky: TicketTransitions = {
      ...tickets.transitions,
      async applyGatewayResult(tx, id, outcome) {
        const changed = await tickets.transitions.applyGatewayResult(tx, id, outcome);
        if (fail) throw new Error('falha transitória');
        return changed;
      },
    };
    const worker = createPaymentWorker({
      db,
      transitions: flaky,
      seats: events.seats,
      pollMs: 10,
      log: silent,
    });
    await makeJobsDue(db);
    expect(await worker.runOnce()).toEqual({ done: 0, discarded: 0 });
    expect(await ticketStatus(db, r.ticketId)).toBe('pending'); // a transição foi desfeita
    const [j] = await db.query<{ status: string; attempts: number; last_error: string; wait: number }>(
      `SELECT status, attempts, last_error, extract(epoch FROM (available_at - now())) AS wait
         FROM payment_jobs WHERE ticket_id = $1`,
      [r.ticketId],
    );
    expect(j).toMatchObject({ status: 'queued', attempts: 1, last_error: 'falha transitória' });
    expect(Number(j?.wait)).toBeGreaterThan(3);
    fail = false;
    expect(await worker.runOnce()).toEqual({ done: 0, discarded: 0 }); // ainda não venceu
    await makeJobsDue(db);
    expect(await worker.runOnce()).toEqual({ done: 1, discarded: 0 });
    expect(await ticketStatus(db, r.ticketId)).toBe('confirmed');
  });

  it('dois workers em paralelo nunca processam o mesmo job (SKIP LOCKED)', async () => {
    const a = build();
    const b = build();
    const eventId = await insertEvent(db, owner.userId, { capacity: 40 });
    for (let i = 0; i < 30; i++) await buy(a.tickets, eventId, i % 2 ? '0001' : '0002');
    await makeJobsDue(db);
    const [ra, rb] = await Promise.all([a.worker.runOnce(100), b.worker.runOnce(100)]);
    expect(ra.done + rb.done).toBe(30);
    expect(ra.discarded + rb.discarded).toBe(0);
    const [c] = await db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM payment_jobs WHERE attempts <> 1',
    );
    expect(c?.n).toBe(0);
  });
});
