// F05 — Partner API. API pública do módulo (docs/features/F05-partner-api/spec.md §4).
// Sem regra de domínio própria: eventos vêm de F02 (listPublic), compra e consulta de F03.
import type { FastifyInstance } from 'fastify';
import type { PartnerKeyService } from '../../shared/contracts/partner.ts';
import type { Db } from '../../shared/db/index.ts';
import type { EventsModule } from '../events/index.ts';
import type { TicketsModule } from '../tickets/index.ts';
import { createPartnerKeyService } from './keys.ts';
import { partnerApiPlugin } from './routes.ts';

export { toEventDto, toPurchaseResponse, toTicketDto } from './dto.ts';

export interface PartnerApiModule {
  keys: PartnerKeyService;
  /** Plugin encapsulado com prefix '/api/partner' (P-F05-1). */
  register(app: FastifyInstance): void;
}

export function createPartnerApiModule(deps: {
  db: Db;
  events: EventsModule;
  tickets: TicketsModule;
}): PartnerApiModule {
  const keys = createPartnerKeyService(deps.db);
  return {
    keys,
    register(app) {
      app.register(
        partnerApiPlugin({
          keys,
          events: deps.events.service,
          purchase: deps.tickets.purchase,
          tickets: deps.tickets.tickets,
        }),
        { prefix: '/api/partner' },
      );
    },
  };
}
