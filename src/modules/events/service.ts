// F02 — EventService (P-F02-1) e SeatQueries (P-F02-2). Estados: states.md §1.
import type { EventService, PublicEvent, SeatQueries } from '../../shared/contracts/events.ts';
import type { OrganizerContext } from '../../shared/contracts/identity.ts';
import { uuidSchema } from '../../shared/contracts/validation.ts';
import type { Db } from '../../shared/db/index.ts';
import { DomainError } from '../../shared/errors.ts';
import type { CancellationRegistry } from './registry.ts';
import type { EventsRepository } from './repository.ts';
import { capacityBelowOccupiedMessage, EVENT_MESSAGES, validateEventInput } from './validation.ts';

/** Relógio injetável (contracts.md §1). Tipo local até B0 publicar `shared/clock` (ver PR). */
export interface Clock {
  now(): Date;
}
export const systemClock: Clock = { now: () => new Date() };

const NOT_FOUND = 'Evento não encontrado.';

function notFound(): DomainError {
  return new DomainError('not_found', NOT_FOUND);
}

/** `:id` não UUID → not_found ANTES da SQL (evita o 22P02 do Postgres → 500). */
function assertUuid(eventId: string): void {
  if (!uuidSchema.safeParse(eventId).success) throw notFound();
}

function toPublic(e: {
  id: string;
  name: string;
  venue: string;
  startsAt: Date;
  priceCents: number;
  availableSeats: number;
}): PublicEvent {
  return {
    id: e.id,
    name: e.name,
    venue: e.venue,
    startsAt: e.startsAt,
    priceCents: e.priceCents,
    availableSeats: e.availableSeats,
  };
}

export function createSeatQueries(repo: EventsRepository): SeatQueries {
  return {
    countOccupiedSeats: (runner, eventId) => repo.countOccupiedSeats(runner, eventId),
    lockEventForUpdate: (tx, eventId) =>
      uuidSchema.safeParse(eventId).success ? repo.lock(tx, eventId, 'UPDATE') : Promise.resolve(null),
    lockEventForShare: (tx, eventId) =>
      uuidSchema.safeParse(eventId).success ? repo.lock(tx, eventId, 'SHARE') : Promise.resolve(null),
  };
}

export function createEventService(deps: {
  db: Db;
  repo: EventsRepository;
  registry: CancellationRegistry;
  clock: Clock;
}): EventService {
  const { db, repo, registry, clock } = deps;

  function assertValid(input: Parameters<EventService['create']>[1]): void {
    const fields = validateEventInput(input, clock.now());
    if (Object.keys(fields).length > 0) {
      throw new DomainError('validation_failed', 'Dados do evento inválidos.', fields);
    }
  }

  return {
    async create(ctx: OrganizerContext, input) {
      assertValid(input);
      return repo.insert(ctx.userId, { ...input, name: input.name.trim(), venue: input.venue.trim() });
    },

    async update(ctx, eventId, input) {
      assertUuid(eventId);
      return db.withTransaction(async (tx) => {
        const current = await repo.lockForOwner(tx, ctx.userId, eventId);
        if (!current) throw notFound();
        if (current.status === 'cancelled')
          throw new DomainError('invalid_event_state', EVENT_MESSAGES.cancelled);
        assertValid(input);
        const occupied = await repo.countOccupiedSeats(tx, eventId);
        if (input.capacity < occupied) {
          const message = capacityBelowOccupiedMessage(occupied);
          throw new DomainError('capacity_below_occupied', message, { capacity: message });
        }
        // Só events.price_cents muda: tickets.price_cents é histórico (R03, F02-AC07).
        return repo.update(tx, eventId, { ...input, name: input.name.trim(), venue: input.venue.trim() });
      });
    },

    async publish(ctx, eventId) {
      assertUuid(eventId);
      return db.withTransaction(async (tx) => {
        const current = await repo.lockForOwner(tx, ctx.userId, eventId);
        if (!current) throw notFound();
        if (current.status === 'cancelled')
          throw new DomainError('invalid_event_state', EVENT_MESSAGES.cancelled);
        const published = current.status === 'draft' ? await repo.publish(tx, eventId) : null;
        if (!published) throw new DomainError('invalid_event_state', EVENT_MESSAGES.notDraft);
        return published;
      });
    },

    async cancel(ctx, eventId) {
      assertUuid(eventId);
      return db.withTransaction(async (tx) => {
        const current = await repo.lockForOwner(tx, ctx.userId, eventId);
        if (!current) throw notFound();
        const cancelled = await repo.cancel(tx, eventId);
        if (!cancelled) throw new DomainError('invalid_event_state', EVENT_MESSAGES.cancelled);
        // Cascata de ingressos (F03) na MESMA tx: exceção ⇒ ROLLBACK total (R11, F02-AC12).
        await registry.runHandlers(tx, cancelled);
        return cancelled;
      });
    },

    async getForOwner(ctx, eventId) {
      assertUuid(eventId);
      const event = await repo.findForOwnerWithSeats(db, ctx.userId, eventId);
      if (!event) throw notFound();
      return event;
    },

    async listForOwner(ctx) {
      return repo.listForOwner(ctx.userId);
    },

    async listPublic() {
      return (await repo.listPublic()).map(toPublic);
    },

    async getPublic(eventId) {
      if (!uuidSchema.safeParse(eventId).success) return null;
      const event = await repo.getPublic(eventId);
      return event ? toPublic(event) : null;
    },
  };
}
