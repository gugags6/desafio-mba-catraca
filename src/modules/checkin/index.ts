// F04 — Check-in. API pública do módulo (docs/features/F04-checkin-dashboard/spec.md §4).
import type { FastifyInstance } from 'fastify';
import type { CheckinService } from '../../shared/contracts/checkin-dashboard.ts';
import type { AuthGuards } from '../../shared/contracts/identity.ts';
import type { Db } from '../../shared/db/index.ts';
import type { EventsModule } from '../events/index.ts';
import type { TicketsModule } from '../tickets/index.ts';
import { checkinSection, registerCheckinRoutes } from './routes.ts';
import { createCheckinService } from './service.ts';

export { decide, normalizeCode } from './decide.ts';

export interface CheckinModule {
  service: CheckinService; // P-F04-1
  /** POST /organizer/events/:id/checkin + seção "Check-in" na gestão (registre DEPOIS do painel). */
  register(app: FastifyInstance, deps: { guards: AuthGuards }): void;
}

export function createCheckinModule(deps: {
  db: Db;
  events: EventsModule;
  tickets: TicketsModule;
}): CheckinModule {
  const service = createCheckinService({
    db: deps.db,
    tickets: deps.tickets.tickets,
    transitions: deps.tickets.transitions,
  });
  return {
    service,
    register(app, { guards }) {
      deps.events.pages.addManagementSection(checkinSection);
      registerCheckinRoutes(app, { service, pages: deps.events.pages, guards });
    },
  };
}
