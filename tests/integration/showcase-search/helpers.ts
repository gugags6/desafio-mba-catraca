// F07 — helpers de teste locais (plano: não ficam em tests/helpers/ para não conflitar com F06).
import type { FastifyInstance } from 'fastify';
import type { Db } from '../../../src/shared/db/index.ts';

export interface SearchFixture {
  name: string;
  venue?: string;
  startsAt: string;
  status?: 'draft' | 'published' | 'cancelled';
  capacity?: number;
  priceCents?: number;
}

/** Evento direto no banco, com início e local controlados (as datas de filtro dependem deles). */
export async function insertSearchEvent(db: Db, ownerId: string, f: SearchFixture): Promise<string> {
  const status = f.status ?? 'published';
  const [row] = await db.query<{ id: string }>(
    `INSERT INTO events (owner_id, name, venue, starts_at, capacity, price_cents, status, published_at, cancelled_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7,
             CASE WHEN $7 <> 'draft' THEN now() END, CASE WHEN $7 = 'cancelled' THEN now() END)
     RETURNING id`,
    [ownerId, f.name, f.venue ?? 'Local', f.startsAt, f.capacity ?? 5, f.priceCents ?? 10_000, status],
  );
  if (!row) throw new Error('falha ao inserir evento de busca');
  return row.id;
}

/** ids dos `<article data-event-id>` na ordem da página. */
export function articleIds(body: string): string[] {
  return [...body.matchAll(/<article data-event-id="([^"]+)"/g)].map((m) => m[1] as string);
}

/** `data-available-seats` do cartão do evento (ou undefined). */
export function seatsIn(body: string, eventId: string): number | undefined {
  const m = new RegExp(`data-event-id="${eventId}" data-available-seats="(\\d+)"`).exec(body);
  return m ? Number(m[1]) : undefined;
}

export async function search(
  app: FastifyInstance,
  params: Record<string, string> = {},
  cookie?: string,
): Promise<{ status: number; body: string; ids: string[] }> {
  const qs = new URLSearchParams(params).toString();
  const res = await app.inject({
    method: 'GET',
    url: qs ? `/search?${qs}` : '/search',
    headers: cookie ? { cookie } : {},
  });
  return { status: res.statusCode, body: res.body, ids: articleIds(res.body) };
}
