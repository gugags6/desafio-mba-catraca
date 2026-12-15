import Fastify, { type FastifyInstance } from 'fastify';
import { createEventsModule } from './modules/events/index.ts';
import { createIdentityModule } from './modules/identity/index.ts';
import type { Config } from './shared/config.ts';
import type { Db } from './shared/db/index.ts';
import { registerHealthRoute } from './shared/http/health.ts';

export interface AppDeps {
  config: Config;
  db: Db;
}

/**
 * Monta a aplicação HTTP sem abrir porta (testes usam `app.inject()`).
 * Cada feature adiciona aqui UMA linha `registerXRoutes(app, deps)` (docs/architecture/README.md §3).
 */
export function buildApp({ config, db }: AppDeps): FastifyInstance {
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
  // F03: registerTicketRoutes(app, deps)
  // F04: registerCheckinRoutes(app, deps); registerDashboardRoutes(app, deps)
  // F05: registerPartnerApiRoutes(app, deps)

  return app;
}
