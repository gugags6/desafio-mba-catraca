import Fastify, { type FastifyInstance } from 'fastify';
import { type CheckinModule, createCheckinModule } from './modules/checkin/index.ts';
import { createDashboardModule, type DashboardModule } from './modules/dashboard/index.ts';
import { createEventTicketsModule } from './modules/event-tickets/index.ts';
import { createEventsModule, type EventsModule } from './modules/events/index.ts';
import { createIdentityModule, type IdentityModule } from './modules/identity/index.ts';
import { createPartnerApiModule, type PartnerApiModule } from './modules/partner-api/index.ts';
import { createGatewaySimulator } from './modules/payments/index.ts';
import { createShowcaseSearchModule } from './modules/showcase-search/index.ts';
import { createTicketsModule, type TicketsModule } from './modules/tickets/index.ts';
import type { Config } from './shared/config.ts';
import type { PaymentGateway } from './shared/contracts/tickets.ts';
import type { Db } from './shared/db/index.ts';
import { registerHealthRoute } from './shared/http/health.ts';

export interface AppDeps {
  config: Config;
  db: Db;
  /** Padrão: simulador com GATEWAY_DELAY_SCALE da config (RNF05, RNF08). Testes podem injetar outro. */
  gateway?: PaymentGateway;
}

/** Módulos compostos por buildApp; main.ts usa-os para criar o worker de pagamento (F03). */
export interface AppModules {
  identity: IdentityModule;
  events: EventsModule;
  tickets: TicketsModule;
  dashboard: DashboardModule;
  checkin: CheckinModule;
  partnerApi: PartnerApiModule;
}

/**
 * Monta a aplicação HTTP sem abrir porta (testes usam `app.inject()`).
 * Cada feature adiciona aqui UMA linha `registerXRoutes(app, deps)` (docs/architecture/README.md §3).
 */
export function buildAppWithModules({ config, db, gateway }: AppDeps): {
  app: FastifyInstance;
  modules: AppModules;
} {
  const app = Fastify({
    logger:
      config.NODE_ENV === 'test'
        ? false
        : {
            level: config.LOG_LEVEL,
            // Nunca logar segredos nem cartão (security.md §5).
            redact: ['req.headers.cookie', 'req.headers["x-api-key"]', '*.password', '*.cardNumber'],
          },
  });

  registerHealthRoute(app, { db });
  const identity = createIdentityModule({ db, config }); // F01 — antes das rotas de F02 (usa identity.guards)
  identity.register(app);
  const events = createEventsModule({ db }); // F02 — vitrine e /organizer com as guardas REAIS de F01
  events.register(app, { guards: identity.guards });
  const tickets = createTicketsModule({
    db,
    events,
    gateway: gateway ?? createGatewaySimulator({ delayScale: config.GATEWAY_DELAY_SCALE }),
  }); // F03 — registra a cascata em events.registry e a seção de compra no detalhe
  tickets.register(app, { guards: identity.guards });
  const dashboard = createDashboardModule({ db, events }); // F04 — seção "Painel" (antes do check-in)
  dashboard.register();
  const checkin = createCheckinModule({ db, events, tickets }); // F04 — POST …/checkin + seção "Check-in"
  checkin.register(app, { guards: identity.guards });
  createEventTicketsModule({ db, events }).register(); // F06 — seção "Ingressos" na gestão
  const partnerApi = createPartnerApiModule({ db, events, tickets }); // F05 — /api/partner (X-Api-Key)
  partnerApi.register(app);
  createShowcaseSearchModule({ events }).register(app); // F07 — GET /search

  return { app, modules: { identity, events, tickets, dashboard, checkin, partnerApi } };
}

export function buildApp(deps: AppDeps): FastifyInstance {
  return buildAppWithModules(deps).app;
}
