// F06 — helpers de teste próprios (o plano manda não tocar em tests/helpers/, para não conflitar com F07).
import type { TicketStatus } from '../../../src/shared/contracts/tickets.ts';
import type { Db } from '../../../src/shared/db/index.ts';

let seq = 0;

export interface F06Ticket {
  eventId: string;
  status: TicketStatus;
  channel?: 'web' | 'partner';
  /** obrigatório para channel web */
  buyerUserId?: string;
  buyerEmail?: string;
  priceCents?: number;
  checkedIn?: boolean;
  /** created_at explícito, para fixar a ordem de criação. */
  createdAt?: Date;
}

export async function partnerKeyId(db: Db): Promise<string> {
  const [k] = await db.query<{ id: string }>('SELECT id FROM partner_api_keys ORDER BY created_at LIMIT 1');
  if (k) return k.id;
  const [n] = await db.query<{ id: string }>(
    "INSERT INTO partner_api_keys (name, key_hash) VALUES ('Parceiro F06', 'hash-f06') RETURNING id",
  );
  return n?.id as string;
}

/** Ingresso direto no banco, em estado arbitrário. Devolve { id, code }. */
export async function insertF06Ticket(db: Db, t: F06Ticket): Promise<{ id: string; code: string }> {
  seq += 1;
  const code = `CAT-F6${String(seq).padStart(3, '0')}-${String(Date.now()).slice(-5)}`;
  const channel = t.channel ?? 'web';
  const partner = channel === 'partner' ? await partnerKeyId(db) : null;
  const [row] = await db.query<{ id: string }>(
    `INSERT INTO tickets (event_id, code, status, price_cents, channel, buyer_email, buyer_user_id, partner_key_id,
                          checked_in, checked_in_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CASE WHEN $9 THEN now() END, COALESCE($10, now()))
     RETURNING id`,
    [
      t.eventId,
      code,
      t.status,
      t.priceCents ?? 10_000,
      channel,
      t.buyerEmail ?? 'f06@test.local',
      channel === 'web' ? t.buyerUserId : null,
      partner,
      t.checkedIn ?? false,
      t.createdAt ?? null,
    ],
  );
  if (!row) throw new Error('falha ao criar ingresso F06');
  return { id: row.id, code };
}

/** Atributos de cada `<tr data-event-ticket …>` na ordem da página (igual ao `ticket_rows` do contrato). */
export interface PageRow {
  id: string;
  code: string;
  status: string;
  channel: string;
  checkedIn: string;
  priceCents: string;
}

const TR_RE =
  /<tr data-event-ticket data-ticket-id="([^"]*)" data-ticket-code="([^"]*)" data-ticket-status="([^"]*)" data-ticket-channel="([^"]*)" data-checked-in="([^"]*)" data-price-cents="([^"]*)">/g;

export function pageRows(body: string): PageRow[] {
  return [...body.matchAll(TR_RE)].map((m) => ({
    id: m[1] as string,
    code: m[2] as string,
    status: m[3] as string,
    channel: m[4] as string,
    checkedIn: m[5] as string,
    priceCents: m[6] as string,
  }));
}

/** `code|status|channel|checkedIn|priceCents`, como o `ticket_rows` do contrato. */
export function pageLines(body: string): string[] {
  return pageRows(body).map((r) => [r.code, r.status, r.channel, r.checkedIn, r.priceCents].join('|'));
}

/** As mesmas colunas direto do banco, em ordem de criação (o `db_rows` do contrato). */
export async function dbLines(db: Db, eventId: string, status?: TicketStatus): Promise<string[]> {
  const rows = await db.query<{ line: string }>(
    `SELECT code||'|'||status||'|'||channel||'|'||CASE WHEN checked_in THEN 'true' ELSE 'false' END||'|'||price_cents AS line
       FROM tickets WHERE event_id = $1 AND ($2::text IS NULL OR status = $2) ORDER BY created_at, id`,
    [eventId, status ?? null],
  );
  return rows.map((r) => r.line);
}

export function ticketCount(body: string): { count: number; filter: string } | null {
  const m = /data-ticket-count="(\d+)" data-ticket-filter="([a-z]*)"/.exec(body);
  return m ? { count: Number(m[1]), filter: m[2] as string } : null;
}
