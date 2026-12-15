// F02 — SQL explícito (ADR-03). Filtro de dono SEMPRE na própria consulta (security.md §1, camada 3).
// F02 lê `tickets` (contagem de R05) e NUNCA escreve nela.
import type { EventInput, EventRecord, EventStatus } from '../../shared/contracts/events.ts';
import type { Db, Tx } from '../../shared/db/index.ts';
import { computeAvailableSeats } from './seats.ts';

export type Runner = Db | Tx;

interface EventRow {
  id: string;
  owner_id: string;
  name: string;
  venue: string;
  starts_at: Date;
  capacity: number;
  price_cents: number;
  status: EventStatus;
  published_at: Date | null;
  cancelled_at: Date | null;
}
interface EventRowWithOccupied extends EventRow {
  occupied: number;
}

const COLUMNS =
  'e.id, e.owner_id, e.name, e.venue, e.starts_at, e.capacity, e.price_cents, e.status, e.published_at, e.cancelled_at';
/** Vagas ocupadas (R05): somente pending + confirmed. Usa o índice (event_id, status). */
const OCCUPIED = `(SELECT count(*) FROM tickets t WHERE t.event_id = e.id AND t.status IN ('pending','confirmed'))::int AS occupied`;

/** Db.query devolve linhas; um Tx (PoolClient) devolve QueryResult. */
async function run<R>(runner: Runner, sql: string, params: unknown[] = []): Promise<R[]> {
  if ('withTransaction' in runner) return runner.query(sql, params) as Promise<R[]>;
  const res = await runner.query(sql, params);
  return res.rows as R[];
}

export function toRecord(row: EventRow): EventRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    venue: row.venue,
    startsAt: row.starts_at,
    capacity: row.capacity,
    priceCents: row.price_cents,
    status: row.status,
    publishedAt: row.published_at,
    cancelledAt: row.cancelled_at,
  };
}

function withSeats(row: EventRowWithOccupied): EventRecord & { availableSeats: number } {
  return { ...toRecord(row), availableSeats: computeAvailableSeats(row.capacity, row.occupied, row.status) };
}

export function createEventsRepository(db: Db) {
  return {
    async insert(ownerId: string, input: EventInput): Promise<EventRecord> {
      const [row] = await run<EventRow>(
        db,
        `INSERT INTO events AS e (owner_id, name, venue, starts_at, capacity, price_cents)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${COLUMNS}`,
        [ownerId, input.name, input.venue, input.startsAt, input.capacity, input.priceCents],
      );
      if (!row) throw new Error('INSERT events sem RETURNING');
      return toRecord(row);
    },

    /** Evento do dono, com vagas. `null` para inexistente OU alheio (indistinguíveis, R13). */
    async findForOwnerWithSeats(runner: Runner, ownerId: string, eventId: string) {
      const [row] = await run<EventRowWithOccupied>(
        runner,
        `SELECT ${COLUMNS}, ${OCCUPIED} FROM events e WHERE e.id = $1 AND e.owner_id = $2`,
        [eventId, ownerId],
      );
      return row ? withSeats(row) : null;
    },

    /** Bloqueia o evento do dono (FOR UPDATE). `null` para inexistente OU alheio. */
    async lockForOwner(tx: Tx, ownerId: string, eventId: string): Promise<EventRecord | null> {
      const [row] = await run<EventRow>(
        tx,
        `SELECT ${COLUMNS} FROM events e WHERE e.id = $1 AND e.owner_id = $2 FOR UPDATE`,
        [eventId, ownerId],
      );
      return row ? toRecord(row) : null;
    },

    async lock(tx: Tx, eventId: string, mode: 'UPDATE' | 'SHARE'): Promise<EventRecord | null> {
      const [row] = await run<EventRow>(tx, `SELECT ${COLUMNS} FROM events e WHERE e.id = $1 FOR ${mode}`, [
        eventId,
      ]);
      return row ? toRecord(row) : null;
    },

    async countOccupiedSeats(runner: Runner, eventId: string): Promise<number> {
      const [row] = await run<{ n: number }>(
        runner,
        `SELECT count(*)::int AS n FROM tickets WHERE event_id = $1 AND status IN ('pending','confirmed')`,
        [eventId],
      );
      return row?.n ?? 0;
    },

    async update(tx: Tx, eventId: string, input: EventInput): Promise<EventRecord> {
      const [row] = await run<EventRow>(
        tx,
        `UPDATE events AS e SET name = $2, venue = $3, starts_at = $4, capacity = $5, price_cents = $6, updated_at = now()
          WHERE e.id = $1 AND e.status <> 'cancelled' RETURNING ${COLUMNS}`,
        [eventId, input.name, input.venue, input.startsAt, input.capacity, input.priceCents],
      );
      if (!row) throw new Error('UPDATE events não afetou linha (lock perdido?)');
      return toRecord(row);
    },

    /** Transição condicional (estado de origem no WHERE). */
    async publish(tx: Tx, eventId: string): Promise<EventRecord | null> {
      const [row] = await run<EventRow>(
        tx,
        `UPDATE events AS e SET status = 'published', published_at = now(), updated_at = now()
          WHERE e.id = $1 AND e.status = 'draft' RETURNING ${COLUMNS}`,
        [eventId],
      );
      return row ? toRecord(row) : null;
    },

    async cancel(tx: Tx, eventId: string): Promise<EventRecord | null> {
      const [row] = await run<EventRow>(
        tx,
        `UPDATE events AS e SET status = 'cancelled', cancelled_at = now(), updated_at = now()
          WHERE e.id = $1 AND e.status IN ('draft','published') RETURNING ${COLUMNS}`,
        [eventId],
      );
      return row ? toRecord(row) : null;
    },

    async listForOwner(ownerId: string) {
      const rows = await run<EventRowWithOccupied>(
        db,
        `SELECT ${COLUMNS}, ${OCCUPIED} FROM events e WHERE e.owner_id = $1 ORDER BY e.starts_at ASC, e.id`,
        [ownerId],
      );
      return rows.map(withSeats);
    },

    /** R02: visível = status 'published' (cancelado é outro status). */
    async listPublic() {
      const rows = await run<EventRowWithOccupied>(
        db,
        `SELECT ${COLUMNS}, ${OCCUPIED} FROM events e WHERE e.status = 'published' ORDER BY e.starts_at ASC, e.id`,
      );
      return rows.map(withSeats);
    },

    async getPublic(eventId: string) {
      const [row] = await run<EventRowWithOccupied>(
        db,
        `SELECT ${COLUMNS}, ${OCCUPIED} FROM events e WHERE e.id = $1 AND e.status = 'published'`,
        [eventId],
      );
      return row ? withSeats(row) : null;
    },
  };
}

export type EventsRepository = ReturnType<typeof createEventsRepository>;
