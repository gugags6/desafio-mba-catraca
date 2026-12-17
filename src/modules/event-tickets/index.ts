// F06 — Event Tickets. API pública do módulo (docs/features/F06-event-tickets/spec.md §4). Somente leitura.
import type { Db } from '../../shared/db/index.ts';
import { html } from '../../shared/http/html.ts';
import type { EventsModule } from '../events/index.ts';
import { parseStatusFilter } from './filter.ts';
import { createEventTicketsQuery, type EventTicketsQuery } from './query.ts';
import { eventTicketsSection } from './section.ts';

export type { TicketStatusFilter } from './filter.ts';
export { parseStatusFilter } from './filter.ts';
export type { EventTicketRow, EventTicketsQuery } from './query.ts';

export interface EventTicketsModule {
  query: EventTicketsQuery; // P-F06-1
  /** Registra a seção "Ingressos" na gestão de F02 (P-F06-2). Registre DEPOIS do check-in. */
  register(): void;
}

export function createEventTicketsModule(deps: { db: Db; events: EventsModule }): EventTicketsModule {
  const query = createEventTicketsQuery({ db: deps.db });
  return {
    query,
    register() {
      // A página de gestão já provou a posse (getForOwner de F02); a consulta repete o filtro de dono (R13).
      deps.events.pages.addManagementSection(async ({ event, request }) => {
        const auth = request.auth;
        if (auth?.role !== 'organizer') return html``; // defensivo: o prefixo /organizer já bloqueia
        // No re-render do POST de check-in não há query: lista completa.
        const filter = parseStatusFilter(
          (request.query as Record<string, unknown> | undefined)?.ticketStatus,
        );
        const rows = await query.listForEvent(auth.userId, event.id, filter);
        return eventTicketsSection({ eventId: event.id, filter, rows });
      });
    },
  };
}
