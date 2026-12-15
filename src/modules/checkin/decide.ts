// F04 — decisão de R10 em função pura. A ORDEM dos `if`s é a regra (concurrency-and-gateway.md §4):
// vence sempre a condição de menor número (F04-AC07). Os textos vêm só de CHECKIN_MESSAGES.
import { CHECKIN_MESSAGES, type CheckinOutcome } from '../../shared/contracts/checkin-dashboard.ts';
import type { EventStatus } from '../../shared/contracts/events.ts';
import type { TicketStatus } from '../../shared/contracts/tickets.ts';

export interface TicketFacts {
  eventId: string;
  status: TicketStatus;
  checkedIn: boolean;
}

/** Resultado de R10 ANTES da escrita: `ok` significa "pode registrar a entrada" (T5). */
export function decide(
  ticket: TicketFacts | null,
  eventId: string,
  eventStatus: EventStatus,
): CheckinOutcome {
  if (!ticket || ticket.eventId !== eventId) return 'invalid'; // 1
  if (eventStatus === 'cancelled') return 'cancelled'; // 2
  if (ticket.status !== 'confirmed') return 'notConfirmed'; // 3
  if (ticket.checkedIn) return 'alreadyUsed'; // 4
  return 'ok'; // 5
}

export function messageFor(outcome: CheckinOutcome): (typeof CHECKIN_MESSAGES)[CheckinOutcome] {
  return CHECKIN_MESSAGES[outcome];
}

/** A11: espaços nas pontas e minúsculas não importam. */
export function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase();
}
