// F07 — Showcase Search. API pública do módulo (docs/features/F07-showcase-search/spec.md §4).
// Somente leitura: a fonte é `EventService.listPublic()` de F02 (R02 e R05 já aplicados). Sem acesso ao banco.
import type { FastifyInstance } from 'fastify';
import type { EventsModule } from '../events/index.ts';
import { registerSearchRoutes } from './routes.ts';

export type { ParseResult, SearchCriteria, SearchField } from './criteria.ts';
export { parseSearchCriteria } from './criteria.ts'; // P-F07-1
export { filterEvents } from './filter.ts'; // P-F07-1

export interface ShowcaseSearchModule {
  /** Registra `GET /search` (P-F07-2). */
  register(app: FastifyInstance): void;
}

export function createShowcaseSearchModule(deps: { events: EventsModule }): ShowcaseSearchModule {
  return {
    register(app) {
      registerSearchRoutes(app, { service: deps.events.service });
    },
  };
}
