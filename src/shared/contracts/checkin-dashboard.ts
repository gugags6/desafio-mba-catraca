// Contrato F04 — Check-in & Dashboard (docs/architecture/contracts.md §6).
import type { OrganizerContext } from './identity.ts';

/** Textos FIXOS do brief (R10). Não alterar. */
export const CHECKIN_MESSAGES = {
  invalid: 'Ingresso inválido para este evento',
  cancelled: 'Evento cancelado',
  notConfirmed: 'Ingresso não confirmado',
  alreadyUsed: 'Ingresso já utilizado',
  ok: 'Entrada liberada',
} as const;

export type CheckinOutcome = keyof typeof CHECKIN_MESSAGES;

export interface CheckinResult {
  outcome: CheckinOutcome;
  message: (typeof CHECKIN_MESSAGES)[CheckinOutcome];
  ticketId?: string;
}

export interface CheckinService {
  checkIn(ctx: OrganizerContext, eventId: string, code: string): Promise<CheckinResult>;
}

export interface DashboardMetrics {
  confirmed: number;
  pending: number;
  checkIns: number;
  availableSeats: number;
  revenueCents: number;
  refunded: number;
}

export interface DashboardService {
  getMetrics(ctx: OrganizerContext, eventId: string): Promise<DashboardMetrics>;
}
