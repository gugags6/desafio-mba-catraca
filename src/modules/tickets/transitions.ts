// F03 — as ÚNICAS transições de status (P-F03-3, states.md §3–4). Cada uma é um UPDATE condicional com o
// estado de origem no WHERE; `rowCount` diz se aconteceu. Não existe atribuição genérica de status.
import type { TicketTransitions } from '../../shared/contracts/tickets.ts';

export const transitions: TicketTransitions = {
  /** T1 (approve) / T2 (decline). Só altera ticket `pending`; T1 exige evento não cancelado. */
  async applyGatewayResult(tx, ticketId, outcome) {
    const res =
      outcome === 'approve'
        ? await tx.query(
            `UPDATE tickets t SET status = 'confirmed', status_changed_at = now()
              WHERE t.id = $1 AND t.status = 'pending'
                AND EXISTS (SELECT 1 FROM events e WHERE e.id = t.event_id AND e.status <> 'cancelled')`,
            [ticketId],
          )
        : await tx.query(
            `UPDATE tickets SET status = 'declined', status_changed_at = now()
              WHERE id = $1 AND status = 'pending'`,
            [ticketId],
          );
    return res.rowCount === 1;
  },

  /** T3/T4 — cascata do cancelamento, na tx do cancelamento (evento bloqueado FOR UPDATE). */
  async cancelEventTickets(tx, eventId) {
    const res = await tx.query<{ status: 'refunded' | 'cancelled' }>(
      `UPDATE tickets SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END,
                          status_changed_at = now()
        WHERE event_id = $1 AND status IN ('pending','confirmed')
        RETURNING status`,
      [eventId],
    );
    let refunded = 0;
    let cancelled = 0;
    for (const r of res.rows) {
      if (r.status === 'refunded') refunded += 1;
      else cancelled += 1;
    }
    return { refunded, cancelled };
  },

  /** T5 — check-in (F04), com o ticket bloqueado FOR UPDATE pelo chamador. */
  async markCheckedIn(tx, ticketId) {
    const res = await tx.query(
      `UPDATE tickets SET checked_in = true, checked_in_at = now()
        WHERE id = $1 AND status = 'confirmed' AND checked_in = false`,
      [ticketId],
    );
    return res.rowCount === 1;
  },
};
