// F02 — helpers de teste. Autenticação via B0 (tests/helpers/auth.ts: installFakeAuth + fakeGuards), como
// manda o plano da Wave 1: nenhuma outra simulação de F01.
import Fastify, { type FastifyInstance } from 'fastify';
import { createEventsModule, type EventsModule } from '../../src/modules/events/index.ts';
import type { TicketStatus } from '../../src/shared/contracts/tickets.ts';
import type { Db } from '../../src/shared/db/index.ts';
import { fakeGuards, installFakeAuth } from './auth.ts';

export const FORM = { 'content-type': 'application/x-www-form-urlencoded' } as const;
export const NONE = '00000000-0000-4000-8000-000000000000';

export function isoInDays(days: number): string {
  return new Date(Date.now() + days * 864e5).toISOString();
}

export function eventForm(overrides: Record<string, string> = {}): string {
  return new URLSearchParams({
    name: 'Show de Teste',
    venue: 'Teatro Central',
    startsAt: isoInDays(30),
    capacity: '10',
    price: '100,00',
    ...overrides,
  }).toString();
}

/** App com o módulo de eventos + autenticação FAKE de B0. `beforeRegister` permite instrumentar (onRoute). */
export function buildEventsTestApp(
  db: Db,
  opts: { clock?: { now(): Date }; beforeRegister?: (app: FastifyInstance) => void } = {},
): { app: FastifyInstance; events: EventsModule } {
  const app = Fastify();
  installFakeAuth(app, db);
  opts.beforeRegister?.(app);
  const events = createEventsModule({ db, clock: opts.clock });
  events.register(app, { guards: fakeGuards });
  return { app, events };
}

let seq = 0;
/** Fixture de ingressos (F03 ainda não existe na Wave 1). Canal web, comprador = `buyerUserId`. */
export async function insertTickets(
  db: Db,
  eventId: string,
  buyerUserId: string,
  status: TicketStatus,
  qty: number,
  priceCents = 10_000,
): Promise<void> {
  for (let i = 0; i < qty; i++) {
    seq += 1;
    await db.query(
      `INSERT INTO tickets (event_id, code, status, price_cents, channel, buyer_email, buyer_user_id)
       VALUES ($1, $2, $3, $4, 'web', 'fixture@test.local', $5)`,
      [eventId, `FX-${Date.now()}-${seq}`, status, priceCents, buyerUserId],
    );
  }
}

/** Cria um evento direto no banco (para testes que não exercitam a criação). */
export async function insertEvent(
  db: Db,
  ownerId: string,
  opts: {
    status?: 'draft' | 'published' | 'cancelled';
    capacity?: number;
    priceCents?: number;
    name?: string;
  } = {},
): Promise<string> {
  const status = opts.status ?? 'published';
  const [row] = await db.query<{ id: string }>(
    `INSERT INTO events (owner_id, name, venue, starts_at, capacity, price_cents, status, published_at, cancelled_at)
     VALUES ($1, $2, 'Local', now() + interval '30 days', $3, $4, $5,
             CASE WHEN $5 <> 'draft' THEN now() END, CASE WHEN $5 = 'cancelled' THEN now() END)
     RETURNING id`,
    [ownerId, opts.name ?? 'Evento Fixture', opts.capacity ?? 10, opts.priceCents ?? 10_000, status],
  );
  if (!row) throw new Error('falha ao inserir evento');
  return row.id;
}
