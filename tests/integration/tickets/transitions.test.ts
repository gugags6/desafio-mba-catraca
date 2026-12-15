import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { transitions } from '../../../src/modules/tickets/transitions.ts';
import type { TicketStatus } from '../../../src/shared/contracts/tickets.ts';
import { createUser } from '../../helpers/auth.ts';
import { createTestDb, resetDb } from '../../helpers/db.ts';
import { insertEvent } from '../../helpers/events.ts';
import { insertTicket, ticketStatus } from '../../helpers/tickets.ts';

const db = createTestDb();
afterAll(() => db.close());

let ownerId: string;
beforeEach(async () => {
  await resetDb(db);
  ownerId = (await createUser(db, 'organizer')).userId;
});

async function ticketIn(status: TicketStatus, eventStatus: 'published' | 'cancelled' = 'published') {
  const eventId = await insertEvent(db, ownerId, { status: eventStatus, capacity: 10 });
  const id = await insertTicket(db, eventId, ownerId, status);
  return { eventId, id };
}

describe('F03 transições condicionais (states.md §4)', () => {
  it('F03-AC16 T1/T2 só saem de pending: declined/refunded/cancelled/confirmed → confirmed|declined é recusado e o status fica intacto', async () => {
    for (const from of ['declined', 'refunded', 'cancelled', 'confirmed'] as const) {
      for (const outcome of ['approve', 'decline'] as const) {
        const { id } = await ticketIn(from);
        const changed = await db.withTransaction((tx) => transitions.applyGatewayResult(tx, id, outcome));
        expect(changed, `${from} --${outcome}-->`).toBe(false);
        expect(await ticketStatus(db, id)).toBe(from);
      }
    }
  });

  it('F03-AC16 T1 aprova pending → confirmed; T2 recusa pending → declined', async () => {
    const a = await ticketIn('pending');
    const d = await ticketIn('pending');
    expect(await db.withTransaction((tx) => transitions.applyGatewayResult(tx, a.id, 'approve'))).toBe(true);
    expect(await db.withTransaction((tx) => transitions.applyGatewayResult(tx, d.id, 'decline'))).toBe(true);
    expect(await ticketStatus(db, a.id)).toBe('confirmed');
    expect(await ticketStatus(db, d.id)).toBe('declined');
  });

  it('F03-AC16 T1 nunca confirma ingresso de evento cancelado (mesmo se ainda pending)', async () => {
    const { id } = await ticketIn('pending', 'cancelled');
    expect(await db.withTransaction((tx) => transitions.applyGatewayResult(tx, id, 'approve'))).toBe(false);
    expect(await ticketStatus(db, id)).toBe('pending');
  });

  it('F03-AC16 T3/T4 cascata: confirmed → refunded, pending → cancelled; declined/cancelled/refunded intactos', async () => {
    const eventId = await insertEvent(db, ownerId, { status: 'published', capacity: 10 });
    const ids: string[] = [];
    for (const st of ['confirmed', 'pending', 'declined', 'cancelled', 'refunded'] as const) {
      ids.push(await insertTicket(db, eventId, ownerId, st));
    }
    const r = await db.withTransaction((tx) => transitions.cancelEventTickets(tx, eventId));
    expect(r).toEqual({ refunded: 1, cancelled: 1 });
    const after = await Promise.all(ids.map((id) => ticketStatus(db, id)));
    expect(after).toEqual(['refunded', 'cancelled', 'declined', 'cancelled', 'refunded']);
  });

  it('F03-AC16 T5 check-in só em confirmed e só uma vez', async () => {
    for (const from of ['pending', 'declined', 'cancelled', 'refunded'] as const) {
      const { id } = await ticketIn(from);
      expect(await db.withTransaction((tx) => transitions.markCheckedIn(tx, id))).toBe(false);
    }
    const { id } = await ticketIn('confirmed');
    expect(await db.withTransaction((tx) => transitions.markCheckedIn(tx, id))).toBe(true);
    expect(await db.withTransaction((tx) => transitions.markCheckedIn(tx, id))).toBe(false);
  });

  it('F03-AC16 o banco recusa status fora do domínio (CHECK)', async () => {
    const { id } = await ticketIn('pending');
    await expect(db.query("UPDATE tickets SET status = 'paid' WHERE id = $1", [id])).rejects.toThrow();
  });
});
