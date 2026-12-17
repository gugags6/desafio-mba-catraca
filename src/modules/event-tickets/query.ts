// F06 — EventTicketsQuery (P-F06-1). Somente leitura, sem transação nem lock: fotografia do momento.
// O filtro de dono é repetido na SQL (R13, defesa em profundidade), mesmo com a posse já provada por F02.
// O preço é o HISTÓRICO gravado no ingresso (R03): a consulta nunca lê o preço vigente do evento.
import type { Channel, TicketStatus } from '../../shared/contracts/tickets.ts';
import type { Db } from '../../shared/db/index.ts';
import type { TicketStatusFilter } from './filter.ts';

export interface EventTicketRow {
  id: string;
  code: string;
  status: TicketStatus;
  channel: Channel; // 'web' | 'partner'
  buyerEmail: string;
  checkedIn: boolean;
  priceCents: number; // HISTÓRICO (tickets.price_cents)
  createdAt: Date;
}

export interface EventTicketsQuery {
  listForEvent(ownerId: string, eventId: string, filter: TicketStatusFilter): Promise<EventTicketRow[]>;
}

interface Row {
  id: string;
  code: string;
  status: TicketStatus;
  channel: Channel;
  buyer_email: string;
  checked_in: boolean;
  price_cents: number;
  created_at: Date;
}

const BASE_SQL = `
SELECT t.id, t.code, t.status, t.channel, t.buyer_email, t.checked_in, t.price_cents, t.created_at
FROM tickets t
JOIN events e ON e.id = t.event_id
WHERE t.event_id = $1 AND e.owner_id = $2`;
const ORDER = ' ORDER BY t.created_at ASC, t.id ASC';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createEventTicketsQuery(deps: { db: Db }): EventTicketsQuery {
  return {
    async listForEvent(ownerId, eventId, filter) {
      // Id malformado não chega ao banco (evita erro de cast do uuid): sem linhas.
      if (!UUID_RE.test(ownerId) || !UUID_RE.test(eventId)) return [];
      const rows =
        filter === 'all'
          ? await deps.db.query<Row>(BASE_SQL + ORDER, [eventId, ownerId])
          : await deps.db.query<Row>(`${BASE_SQL} AND t.status = $3${ORDER}`, [eventId, ownerId, filter]);
      return rows.map((r) => ({
        id: r.id,
        code: r.code,
        status: r.status,
        channel: r.channel,
        buyerEmail: r.buyer_email,
        checkedIn: r.checked_in,
        priceCents: Number(r.price_cents),
        createdAt: r.created_at,
      }));
    },
  };
}
