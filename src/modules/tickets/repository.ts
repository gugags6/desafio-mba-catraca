// F03 — SQL explícito de tickets e payment_jobs (ADR-03). Nenhum UPDATE de status aqui: transições vivem
// em transitions.ts (T1–T5, sempre condicionais). `price_cents` só é escrito no INSERT (R03).
import type { Channel, TicketRecord, TicketStatus } from '../../shared/contracts/tickets.ts';
import type { Db, Tx } from '../../shared/db/index.ts';

interface TicketRow {
  id: string;
  event_id: string;
  code: string;
  status: TicketStatus;
  price_cents: number;
  channel: Channel;
  buyer_email: string;
  buyer_user_id: string | null;
  partner_key_id: string | null;
  checked_in: boolean;
  checked_in_at: Date | null;
  created_at: Date;
}

export const TICKET_COLUMNS =
  't.id, t.event_id, t.code, t.status, t.price_cents, t.channel, t.buyer_email, t.buyer_user_id, t.partner_key_id, t.checked_in, t.checked_in_at, t.created_at';

export function toTicket(r: TicketRow): TicketRecord {
  return {
    id: r.id,
    eventId: r.event_id,
    code: r.code,
    status: r.status,
    priceCents: r.price_cents,
    channel: r.channel,
    buyerEmail: r.buyer_email,
    buyerUserId: r.buyer_user_id,
    partnerKeyId: r.partner_key_id,
    checkedIn: r.checked_in,
    checkedInAt: r.checked_in_at,
    createdAt: r.created_at,
  };
}

export interface NewTicket {
  eventId: string;
  code: string;
  priceCents: number;
  channel: Channel;
  buyerEmail: string;
  buyerUserId: string | null;
  partnerKeyId: string | null;
}

export function createTicketsRepository(db: Db) {
  return {
    async insertTicket(tx: Tx, t: NewTicket): Promise<{ id: string; code: string }> {
      const res = await tx.query<{ id: string; code: string }>(
        `INSERT INTO tickets (event_id, code, status, price_cents, channel, buyer_email, buyer_user_id, partner_key_id)
         VALUES ($1, $2, 'pending', $3, $4, $5, $6, $7) RETURNING id, code`,
        [t.eventId, t.code, t.priceCents, t.channel, t.buyerEmail, t.buyerUserId, t.partnerKeyId],
      );
      const row = res.rows[0];
      if (!row) throw new Error('INSERT tickets sem RETURNING');
      return row;
    },

    /** Outbox: o "momento da resposta do gateway" é available_at (concurrency-and-gateway.md §2.1). */
    async insertPaymentJob(
      tx: Tx,
      job: { ticketId: string; cardLast4: string; outcome: 'approve' | 'decline'; delayMs: number },
    ): Promise<void> {
      await tx.query(
        `INSERT INTO payment_jobs (ticket_id, card_last4, outcome, available_at)
         VALUES ($1, $2, $3, now() + make_interval(secs => $4::double precision / 1000))`,
        [job.ticketId, job.cardLast4, job.outcome, job.delayMs],
      );
    },

    async getById(ticketId: string): Promise<TicketRecord | null> {
      const [row] = await db.query<TicketRow>(`SELECT ${TICKET_COLUMNS} FROM tickets t WHERE t.id = $1`, [
        ticketId,
      ]);
      return row ? toTicket(row) : null;
    },

    async listForUser(userId: string) {
      const rows = await db.query<TicketRow & { event_name: string; event_starts_at: Date }>(
        `SELECT ${TICKET_COLUMNS}, e.name AS event_name, e.starts_at AS event_starts_at
           FROM tickets t JOIN events e ON e.id = t.event_id
          WHERE t.buyer_user_id = $1
          ORDER BY t.created_at DESC, t.id`,
        [userId],
      );
      return rows.map((r) => ({ ...toTicket(r), eventName: r.event_name, eventStartsAt: r.event_starts_at }));
    },

    async findByCode(tx: Tx, code: string, forUpdate: boolean): Promise<TicketRecord | null> {
      const res = await tx.query<TicketRow>(
        `SELECT ${TICKET_COLUMNS} FROM tickets t WHERE t.code = $1${forUpdate ? ' FOR UPDATE' : ''}`,
        [code],
      );
      const row = res.rows[0];
      return row ? toTicket(row) : null;
    },
  };
}

export type TicketsRepository = ReturnType<typeof createTicketsRepository>;
