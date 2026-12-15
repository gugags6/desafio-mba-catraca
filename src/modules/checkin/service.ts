// F04 — CheckinService (P-F04-1). Uma transação:
//   evento do DONO `FOR SHARE` (0 linhas → not_found, antes de olhar o código: sem oráculo entre organizadores)
//   → ingresso pelo código `FOR UPDATE` (serializa check-ins do mesmo código) → decide (R10) → T5 de F03.
// Ordem de locks events → tickets, igual à compra, ao worker e ao cancelamento.
import type { CheckinResult, CheckinService } from '../../shared/contracts/checkin-dashboard.ts';
import type { EventStatus } from '../../shared/contracts/events.ts';
import type { TicketService, TicketTransitions } from '../../shared/contracts/tickets.ts';
import { uuidSchema } from '../../shared/contracts/validation.ts';
import type { Db } from '../../shared/db/index.ts';
import { DomainError } from '../../shared/errors.ts';
import { decide, messageFor, normalizeCode } from './decide.ts';

/** Códigos válidos têm 13 caracteres; qualquer coisa muito maior nem vai ao banco. */
const MAX_CODE_LENGTH = 64;

export function createCheckinService(deps: {
  db: Db;
  tickets: Pick<TicketService, 'findByCode'>;
  transitions: Pick<TicketTransitions, 'markCheckedIn'>;
}): CheckinService {
  const { db, tickets, transitions } = deps;
  return {
    async checkIn(ctx, eventId, rawCode) {
      if (!uuidSchema.safeParse(eventId).success)
        throw new DomainError('not_found', 'Evento não encontrado.');
      const code = normalizeCode(rawCode ?? '');
      return db.withTransaction(async (tx): Promise<CheckinResult> => {
        const ev = await tx.query<{ status: EventStatus }>(
          'SELECT status FROM events WHERE id = $1 AND owner_id = $2 FOR SHARE',
          [eventId, ctx.userId],
        );
        const event = ev.rows[0];
        if (!event) throw new DomainError('not_found', 'Evento não encontrado.');

        const ticket =
          code && code.length <= MAX_CODE_LENGTH
            ? await tickets.findByCode(tx, code, { forUpdate: true })
            : null;
        let outcome = decide(ticket, eventId, event.status);
        if (outcome === 'ok' && ticket) {
          // T5 condicional. `false` só numa corrida inesperada: tratado como já utilizado (states.md §4).
          const changed = await transitions.markCheckedIn(tx, ticket.id);
          if (!changed) outcome = 'alreadyUsed';
        }
        const result: CheckinResult = { outcome, message: messageFor(outcome) };
        if (ticket && outcome !== 'invalid') result.ticketId = ticket.id;
        return result;
      });
    },
  };
}
