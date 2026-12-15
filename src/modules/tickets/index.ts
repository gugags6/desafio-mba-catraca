// F03 — Purchase & Ticket Lifecycle. API pública do módulo (docs/features/F03-purchases/spec.md §4).
import type { FastifyInstance } from 'fastify';
import type { AuthGuards } from '../../shared/contracts/identity.ts';
import type {
  PaymentGateway,
  PurchaseService,
  TicketService,
  TicketTransitions,
} from '../../shared/contracts/tickets.ts';
import { uuidSchema } from '../../shared/contracts/validation.ts';
import type { Db } from '../../shared/db/index.ts';
import type { EventsModule } from '../events/index.ts';
import { purchaseSection } from './pages.ts';
import { createPurchaseService } from './purchase.ts';
import { createTicketsRepository } from './repository.ts';
import { registerTicketRoutes } from './routes.ts';
import { transitions } from './transitions.ts';

export { CODE_REGEX, generateTicketCode } from './code.ts';
export { PURCHASE_MESSAGES } from './purchase.ts';

export interface TicketsModule {
  purchase: PurchaseService; // P-F03-1
  tickets: TicketService; // P-F03-2
  transitions: TicketTransitions; // P-F03-3 (cancelEventTickets já registrado em events.registry)
  register(app: FastifyInstance, deps: { guards: AuthGuards }): void;
}

export function createTicketsModule(deps: {
  db: Db;
  events: EventsModule;
  gateway: PaymentGateway;
  /** Só para testes (colisão de código). */
  newCode?: () => string;
}): TicketsModule {
  const { db, events, gateway } = deps;
  const repo = createTicketsRepository(db);
  const purchase = createPurchaseService({
    db,
    repo,
    seats: events.seats,
    computeAvailableSeats: events.computeAvailableSeats,
    gateway,
    newCode: deps.newCode,
  });
  const tickets: TicketService = {
    getById: (ticketId) =>
      uuidSchema.safeParse(ticketId).success ? repo.getById(ticketId) : Promise.resolve(null),
    listForParticipant: (ctx) => repo.listForUser(ctx.userId),
    findByCode: (tx, code, opts) => repo.findByCode(tx, code, opts.forUpdate),
  };

  // P-F03-4: cascata do cancelamento DENTRO da tx do cancelamento (R11). Erro aqui ⇒ ROLLBACK total.
  events.registry.onEventCancelled(async (tx, event) => {
    await transitions.cancelEventTickets(tx, event.id);
  });
  // Formulário de compra no detalhe público do evento (P-F02-4). No re-render de erro, mantém o e-mail digitado.
  events.pages.addPublicDetailSection(({ event, request }) =>
    purchaseSection(event, request.auth, {
      buyerEmail:
        request.method === 'POST' &&
        typeof (request.body as Record<string, unknown> | undefined)?.buyerEmail === 'string'
          ? ((request.body as Record<string, unknown>).buyerEmail as string)
          : undefined,
    }),
  );

  return {
    purchase,
    tickets,
    transitions,
    register(app, { guards }) {
      registerTicketRoutes(app, { purchase, tickets, pages: events.pages, guards });
    },
  };
}
