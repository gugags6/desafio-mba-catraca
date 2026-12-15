// F04 — helpers de teste: fixtures de ingresso (web e partner) e leitura do HTML de gestão.
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import type { TicketStatus } from '../../src/shared/contracts/tickets.ts';
import type { Db } from '../../src/shared/db/index.ts';
import { FORM } from './identity.ts';

let seq = 0;

export interface FixtureTicket {
  eventId: string;
  status: TicketStatus;
  priceCents?: number;
  channel?: 'web' | 'partner';
  /** obrigatório para channel web */
  buyerUserId?: string;
  checkedIn?: boolean;
  code?: string;
}

async function partnerKeyId(db: Db): Promise<string> {
  const [k] = await db.query<{ id: string }>('SELECT id FROM partner_api_keys ORDER BY created_at LIMIT 1');
  if (k) return k.id;
  const [n] = await db.query<{ id: string }>(
    "INSERT INTO partner_api_keys (name, key_hash) VALUES ('Parceiro F04', 'hash-f04') RETURNING id",
  );
  return n?.id as string;
}

/** Ingresso direto no banco (estado arbitrário). Devolve { id, code }. */
export async function fixtureTicket(db: Db, t: FixtureTicket): Promise<{ id: string; code: string }> {
  seq += 1;
  const code = t.code ?? `CAT-F4${String(seq).padStart(2, '0').slice(-2)}-${String(Date.now()).slice(-4)}`;
  const channel = t.channel ?? 'web';
  const partner = channel === 'partner' ? await partnerKeyId(db) : null;
  const [row] = await db.query<{ id: string }>(
    `INSERT INTO tickets (event_id, code, status, price_cents, channel, buyer_email, buyer_user_id, partner_key_id,
                          checked_in, checked_in_at)
     VALUES ($1, $2, $3, $4, $5, 'fixture@test.local', $6, $7, $8, CASE WHEN $8 THEN now() END)
     RETURNING id`,
    [
      t.eventId,
      code,
      t.status,
      t.priceCents ?? 10_000,
      channel,
      channel === 'web' ? t.buyerUserId : null,
      partner,
      t.checkedIn ?? false,
    ],
  );
  if (!row) throw new Error('falha ao criar ingresso');
  return { id: row.id, code };
}

export async function checkedIn(db: Db, ticketId: string): Promise<boolean | undefined> {
  const [r] = await db.query<{ checked_in: boolean }>('SELECT checked_in FROM tickets WHERE id = $1', [
    ticketId,
  ]);
  return r?.checked_in;
}

/** POST de check-in pela rota real. */
export function postCheckin(
  app: FastifyInstance,
  cookie: string | null,
  eventId: string,
  code: string,
): Promise<LightMyRequestResponse> {
  return app.inject({
    method: 'POST',
    url: `/organizer/events/${eventId}/checkin`,
    headers: cookie ? { ...FORM, cookie } : FORM,
    payload: new URLSearchParams({ code }).toString(),
  });
}

/** Extrai `outcome | mensagem` do `<p data-checkin-result>` (igual ao helper `checkin` do contrato). */
export function checkinResult(body: string): string | null {
  const m = /<p data-checkin-result="([^"]*)"[^>]*>([^<]*)<\/p>/.exec(body);
  return m ? `${m[1]} | ${m[2]}` : null;
}

/** Lê as métricas `data-metric` da página de gestão. */
export function readMetrics(body: string): Record<string, number> | null {
  if (!body.includes('data-dashboard')) return null;
  const out: Record<string, number> = {};
  for (const k of ['confirmed', 'pending', 'checkIns', 'availableSeats', 'refunded']) {
    const m = new RegExp(`data-metric="${k}"[^>]*>([^<]*)<`).exec(body);
    out[k] = Number(m?.[1]?.trim());
  }
  const rev = /data-metric="revenueCents" data-value="(\d+)"/.exec(body);
  out.revenueCents = Number(rev?.[1]);
  return out;
}
