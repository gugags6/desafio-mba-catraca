// F01 — Identity & Access. API pública do módulo (docs/features/F01-identity/spec.md §4).
import fastifyCookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import type { FastifyInstance } from 'fastify';
import type { Config } from '../../shared/config.ts';
import type { AuthGuards, AuthService } from '../../shared/contracts/identity.ts';
import type { Db } from '../../shared/db/index.ts';
import { createGuards, createSessionHook, originCheckHook } from './guards.ts';
import { createIdentityRepository } from './repository.ts';
import { registerIdentityRoutes } from './routes.ts';
import { type Clock, createAuthService, systemClock } from './service.ts';

export type { Clock } from './service.ts';

export interface IdentityModule {
  service: AuthService;
  guards: AuthGuards;
  /** Decora request.auth, registra os hooks globais (sessão, Origin) e as rotas /signup /login /logout. */
  register(app: FastifyInstance): void;
}

export function createIdentityModule(deps: { db: Db; config: Config; clock?: Clock }): IdentityModule {
  const service = createAuthService({
    repo: createIdentityRepository(deps.db),
    clock: deps.clock ?? systemClock,
  });
  const guards = createGuards();
  const secureCookie = deps.config.NODE_ENV === 'production';

  return {
    service,
    guards,
    register(app) {
      // Hooks na instância raiz: valem para TODAS as rotas, inclusive as de outros módulos (spec §5).
      // @fastify/cookie na raiz (fastify-plugin): só os decoradores parseCookie/serializeCookie.
      // hook: false — sem parse automático; quem lê o cookie de sessão é o hook abaixo.
      app.register(fastifyCookie, { hook: false });
      app.decorateRequest('auth', null);
      app.addHook('onRequest', originCheckHook);
      app.addHook('onRequest', createSessionHook(service));
      // Rotas em escopo encapsulado: o parser de formulário não vaza para outros módulos nem colide
      // com um registro feito por outra feature (ver PR: proposta de mover formbody para B0).
      app.register(async (scope) => {
        if (!scope.hasContentTypeParser('application/x-www-form-urlencoded')) await scope.register(formbody);
        registerIdentityRoutes(scope, { service, secureCookie });
      });
    },
  };
}
