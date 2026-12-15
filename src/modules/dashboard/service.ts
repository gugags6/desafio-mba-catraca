// F04 — DashboardService (P-F04-2, dashboard-and-pricing.md §2). Uma ÚNICA consulta agregada (mesmo snapshot)
// sobre `tickets`, sem filtro de canal (web + partner). Receita = Σ price_cents HISTÓRICO dos confirmed.
// Vagas pela fonte única de F02 (computeAvailableSeats). Check-in não é status: é um filtro sobre confirmed.
import type { DashboardMetrics, DashboardService } from '../../shared/contracts/checkin-dashboard.ts';
import type { ComputeAvailableSeats, EventService, EventStatus } from '../../shared/contracts/events.ts';
import type { Db } from '../../shared/db/index.ts';

interface AggregateRow {
  confirmed: number;
  pending: number;
  check_ins: number;
  occupied: number;
  revenue_cents: string; // sum(integer) → bigint
  refunded: number;
}

const METRICS_SQL = `
SELECT
  count(*) FILTER (WHERE status = 'confirmed')::int                AS confirmed,
  count(*) FILTER (WHERE status = 'pending')::int                  AS pending,
  count(*) FILTER (WHERE status = 'confirmed' AND checked_in)::int AS check_ins,
  count(*) FILTER (WHERE status IN ('pending','confirmed'))::int   AS occupied,
  COALESCE(sum(price_cents) FILTER (WHERE status = 'confirmed'), 0) AS revenue_cents,
  count(*) FILTER (WHERE status = 'refunded')::int                 AS refunded
FROM tickets
WHERE event_id = $1`;

export interface MetricsQuery {
  /** Métricas de um evento cuja posse JÁ foi provada (usado pela seção da página de gestão). */
  forEvent(event: { id: string; capacity: number; status: EventStatus }): Promise<DashboardMetrics>;
}

export function createMetricsQuery(deps: {
  db: Db;
  computeAvailableSeats: ComputeAvailableSeats;
}): MetricsQuery {
  return {
    async forEvent(event) {
      const [row] = await deps.db.query<AggregateRow>(METRICS_SQL, [event.id]);
      if (!row) throw new Error('consulta agregada sem linha');
      return {
        confirmed: row.confirmed,
        pending: row.pending,
        checkIns: row.check_ins,
        availableSeats: deps.computeAvailableSeats(event.capacity, row.occupied, event.status),
        revenueCents: Number(row.revenue_cents),
        refunded: row.refunded,
      };
    },
  };
}

export function createDashboardService(deps: {
  events: Pick<EventService, 'getForOwner'>;
  metrics: MetricsQuery;
}): DashboardService {
  return {
    async getMetrics(ctx, eventId) {
      const event = await deps.events.getForOwner(ctx, eventId); // R13: not_found para evento alheio
      return deps.metrics.forEvent(event);
    },
  };
}
