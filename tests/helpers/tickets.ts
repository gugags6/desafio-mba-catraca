// F03 — helpers de teste: app REAL (F01 + F02 + F03), login real, worker com runOnce (WORKER_ENABLED=false).
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { runSeed } from '../../db/seed/seed.ts';
import { type AppModules, buildAppWithModules } from '../../src/app.ts';
import { createPaymentWorker } from '../../src/modules/payments/index.ts';
import type { PaymentGateway, PaymentWorker, TicketStatus } from '../../src/shared/contracts/tickets.ts';
import type { Db } from '../../src/shared/db/index.ts';
import { testConfig } from './db.ts';
import { insertEvent } from './events.ts';
import { FORM, loginCookie } from './identity.ts';

export const config = testConfig();

export interface F03Ctx {
  app: FastifyInstance;
  modules: AppModules;
  worker: PaymentWorker;
}

export function buildF03(db: Db, opts: { gateway?: PaymentGateway } = {}): F03Ctx {
  const { app, modules } = buildAppWithModules({ config, db, gateway: opts.gateway });
  const worker = createPaymentWorker({
    db,
    transitions: modules.tickets.transitions,
    seats: modules.events.seats,
    pollMs: 20,
    log: { info() {}, error() {} },
  });
  return { app, modules, worker };
}

export interface Actors {
  A: string; // cookie organizador A
  B: string;
  P: string; // cookie participante seed
  aId: string;
  pId: string;
}

/** Seed + login real das 3 contas. Exige o banco limpo (resetDb) antes. */
export async function seedAndLogin(app: FastifyInstance, db: Db): Promise<Actors> {
  await runSeed(db, config);
  const ids = await db.query<{ email: string; id: string }>('SELECT email, id FROM users');
  const id = (email: string) => ids.find((u) => u.email === email)?.id ?? '';
  return {
    A: await loginCookie(app, config.SEED_ORGANIZER_A_EMAIL, config.SEED_ORGANIZER_A_PASSWORD),
    B: await loginCookie(app, config.SEED_ORGANIZER_B_EMAIL, config.SEED_ORGANIZER_B_PASSWORD),
    P: await loginCookie(app, config.SEED_PARTICIPANT_EMAIL, config.SEED_PARTICIPANT_PASSWORD),
    aId: id(config.SEED_ORGANIZER_A_EMAIL),
    pId: id(config.SEED_PARTICIPANT_EMAIL),
  };
}

export function publishedEvent(
  db: Db,
  ownerId: string,
  capacity: number,
  priceCents = 10_000,
): Promise<string> {
  return insertEvent(db, ownerId, { status: 'published', capacity, priceCents });
}

export function card(final: string): string {
  return `411111111111${final}`;
}

/** POST /events/:id/purchase → status e ticketId (do Location `highlight=`). */
export async function buyWeb(
  app: FastifyInstance,
  cookie: string | null,
  eventId: string,
  cardNumber: string,
  buyerEmail = config.SEED_PARTICIPANT_EMAIL,
): Promise<{ res: LightMyRequestResponse; status: number; ticketId: string | null }> {
  const res = await app.inject({
    method: 'POST',
    url: `/events/${eventId}/purchase`,
    headers: cookie ? { ...FORM, cookie } : FORM,
    payload: new URLSearchParams({ buyerEmail, cardNumber }).toString(),
  });
  const m = /highlight=([0-9a-f-]+)/.exec(String(res.headers.location ?? ''));
  return { res, status: res.statusCode, ticketId: m?.[1] ?? null };
}

/** Antecipa todos os jobs enfileirados (simula "o gateway já respondeu") para testes determinísticos. */
export async function makeJobsDue(db: Db): Promise<void> {
  await db.query(
    "UPDATE payment_jobs SET available_at = now() - interval '1 second' WHERE status = 'queued'",
  );
}

export async function ticketStatus(db: Db, ticketId: string): Promise<TicketStatus | undefined> {
  const [r] = await db.query<{ status: TicketStatus }>('SELECT status FROM tickets WHERE id = $1', [
    ticketId,
  ]);
  return r?.status;
}

export async function jobStatus(db: Db, ticketId: string): Promise<string | undefined> {
  const [r] = await db.query<{ status: string }>('SELECT status FROM payment_jobs WHERE ticket_id = $1', [
    ticketId,
  ]);
  return r?.status;
}

/** Invariante R11: nenhum pending/confirmed em evento cancelado. */
export async function invariantR11(db: Db): Promise<number> {
  const [r] = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM tickets t JOIN events e ON e.id = t.event_id
      WHERE e.status = 'cancelled' AND t.status IN ('pending','confirmed')`,
  );
  return r?.n ?? -1;
}

export async function occupied(db: Db, eventId: string): Promise<number> {
  const [r] = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM tickets WHERE event_id = $1 AND status IN ('pending','confirmed')`,
    [eventId],
  );
  return r?.n ?? -1;
}

let fx = 0;
/** Fixture: um ingresso web direto no banco (para testes de transição). Devolve o id. */
export async function insertTicket(
  db: Db,
  eventId: string,
  buyerUserId: string,
  status: TicketStatus,
  checkedIn = false,
): Promise<string> {
  fx += 1;
  const [row] = await db.query<{ id: string }>(
    `INSERT INTO tickets (event_id, code, status, price_cents, channel, buyer_email, buyer_user_id,
                          checked_in, checked_in_at)
     VALUES ($1, $2, $3, 10000, 'web', 'fixture@test.local', $4, $5, CASE WHEN $5 THEN now() END)
     RETURNING id`,
    [eventId, `FX3-${Date.now()}-${fx}`, status, buyerUserId, checkedIn],
  );
  if (!row) throw new Error('falha ao criar ingresso de teste');
  return row.id;
}
