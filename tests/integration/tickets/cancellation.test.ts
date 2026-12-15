import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createEventsModule } from '../../../src/modules/events/index.ts';
import { createGatewaySimulator } from '../../../src/modules/payments/index.ts';
import { createTicketsModule } from '../../../src/modules/tickets/index.ts';
import type { OrganizerContext } from '../../../src/shared/contracts/identity.ts';
import { createUser } from '../../helpers/auth.ts';
import { createTestDb, resetDb } from '../../helpers/db.ts';
import { insertEvent } from '../../helpers/events.ts';
import { insertTicket, invariantR11, ticketStatus } from '../../helpers/tickets.ts';

const db = createTestDb();
afterAll(() => db.close());

let owner: OrganizerContext;
beforeEach(async () => {
  await resetDb(db);
  const u = await createUser(db, 'organizer');
  owner = { userId: u.userId, role: 'organizer', name: u.name, email: u.email };
});

function build() {
  const events = createEventsModule({ db });
  const tickets = createTicketsModule({ db, events, gateway: createGatewaySimulator({ delayScale: 0.01 }) });
  return { events, tickets };
}

async function eventWithAllStatuses() {
  const eventId = await insertEvent(db, owner.userId, { status: 'published', capacity: 10 });
  const ids = {
    confirmed: await insertTicket(db, eventId, owner.userId, 'confirmed'),
    pending: await insertTicket(db, eventId, owner.userId, 'pending'),
    declined: await insertTicket(db, eventId, owner.userId, 'declined'),
  };
  return { eventId, ids };
}

describe('F03 cascata do cancelamento (P-F03-4)', () => {
  it('F03-AC12 X07 EventService.cancel aciona F03: confirmed → refunded, pending → cancelled, declined intacto, imediatamente', async () => {
    const { events } = build();
    const { eventId, ids } = await eventWithAllStatuses();
    const t0 = performance.now();
    const ev = await events.service.cancel(owner, eventId);
    expect(performance.now() - t0).toBeLessThan(10_000);
    expect(ev.status).toBe('cancelled');
    expect(await ticketStatus(db, ids.confirmed)).toBe('refunded');
    expect(await ticketStatus(db, ids.pending)).toBe('cancelled');
    expect(await ticketStatus(db, ids.declined)).toBe('declined');
    expect(await invariantR11(db)).toBe(0);
  });

  it('F03-AC12 a cascata acontece na MESMA transação do cancelamento (mesmo status_changed_at = now() da tx)', async () => {
    const { events } = build();
    const { eventId } = await eventWithAllStatuses();
    await events.service.cancel(owner, eventId);
    const rows = await db.query<{ same: boolean }>(
      `SELECT t.status_changed_at = e.cancelled_at AS same FROM tickets t JOIN events e ON e.id = t.event_id
        WHERE t.event_id = $1 AND t.status IN ('refunded','cancelled')`,
      [eventId],
    );
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.same)).toBe(true);
  });

  it('X07 se um handler da cascata falhar, o evento NÃO é cancelado e os ingressos ficam intactos (ROLLBACK)', async () => {
    const { events } = build(); // registra o handler real de F03
    events.registry.onEventCancelled(async () => {
      throw new Error('falha simulada depois da cascata de F03');
    });
    const { eventId, ids } = await eventWithAllStatuses();
    await expect(events.service.cancel(owner, eventId)).rejects.toThrow(/falha simulada/);
    const [ev] = await db.query<{ status: string }>('SELECT status FROM events WHERE id = $1', [eventId]);
    expect(ev?.status).toBe('published');
    expect(await ticketStatus(db, ids.confirmed)).toBe('confirmed');
    expect(await ticketStatus(db, ids.pending)).toBe('pending');
  });

  it('F03-AC12 cancelar um evento não afeta ingressos de outros eventos', async () => {
    const { events } = build();
    const a = await eventWithAllStatuses();
    const b = await eventWithAllStatuses();
    await events.service.cancel(owner, a.eventId);
    expect(await ticketStatus(db, b.ids.confirmed)).toBe('confirmed');
    expect(await ticketStatus(db, b.ids.pending)).toBe('pending');
  });
});
