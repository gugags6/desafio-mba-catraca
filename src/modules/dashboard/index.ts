// F04 — Painel do evento. API pública do módulo (docs/features/F04-checkin-dashboard/spec.md §4).
import type { DashboardService } from '../../shared/contracts/checkin-dashboard.ts';
import type { Db } from '../../shared/db/index.ts';
import type { EventsModule } from '../events/index.ts';
import { dashboardSection } from './section.ts';
import { createDashboardService, createMetricsQuery } from './service.ts';

export interface DashboardModule {
  service: DashboardService; // P-F04-2
  /** Registra a seção "Painel" na página de gestão de F02 (registre ANTES do check-in). */
  register(): void;
}

export function createDashboardModule(deps: { db: Db; events: EventsModule }): DashboardModule {
  const metrics = createMetricsQuery({
    db: deps.db,
    computeAvailableSeats: deps.events.computeAvailableSeats,
  });
  const service = createDashboardService({ events: deps.events.service, metrics });
  return {
    service,
    register() {
      // A página de gestão já provou a posse (getForOwner de F02): a seção só agrega os ingressos.
      deps.events.pages.addManagementSection(async ({ event }) =>
        dashboardSection(await metrics.forEvent(event)),
      );
    },
  };
}
