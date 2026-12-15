// F02 — Event Management. API pública do módulo (docs/features/F02-events/spec.md §4).
import type { FastifyInstance } from 'fastify';
import type {
  ComputeAvailableSeats,
  EventCancellationRegistry,
  EventPages,
  EventService,
  SeatQueries,
} from '../../shared/contracts/events.ts';
import type { AuthGuards } from '../../shared/contracts/identity.ts';
import type { Db } from '../../shared/db/index.ts';
import { createEventPages } from './pages.ts';
import { createCancellationRegistry } from './registry.ts';
import { createEventsRepository } from './repository.ts';
import { registerEventRoutes } from './routes.ts';
import { computeAvailableSeats } from './seats.ts';
import { type Clock, createEventService, createSeatQueries, systemClock } from './service.ts';

export type { Clock } from './service.ts';
export { computeAvailableSeats };

export interface EventsModule {
  service: EventService; // P-F02-1
  seats: SeatQueries; // P-F02-2
  computeAvailableSeats: ComputeAvailableSeats; // P-F02-2
  registry: EventCancellationRegistry; // P-F02-3
  pages: EventPages; // P-F02-4
  /** Rotas da vitrine (`/`, `/events/:id`) e da área do organizador (`/organizer/**`). */
  register(app: FastifyInstance, deps: { guards: AuthGuards }): void;
}

export function createEventsModule(deps: { db: Db; clock?: Clock }): EventsModule {
  const repo = createEventsRepository(deps.db);
  const registry = createCancellationRegistry();
  const service = createEventService({ db: deps.db, repo, registry, clock: deps.clock ?? systemClock });
  const pages = createEventPages(service);
  return {
    service,
    seats: createSeatQueries(repo),
    computeAvailableSeats,
    registry,
    pages,
    register(app, { guards }) {
      registerEventRoutes(app, { service, pages, guards });
    },
  };
}
