// F06 — filtro por status (`?ticketStatus=`) e rótulos de exibição (docs/features/F06-event-tickets/spec.md §4).
import type { Channel, TicketStatus } from '../../shared/contracts/tickets.ts';

export type TicketStatusFilter = TicketStatus | 'all';

export const TICKET_STATUSES: readonly TicketStatus[] = [
  'pending',
  'confirmed',
  'declined',
  'cancelled',
  'refunded',
];

export const STATUS_LABEL: Record<TicketStatus, string> = {
  pending: 'Pendente',
  confirmed: 'Confirmado',
  declined: 'Recusado',
  cancelled: 'Cancelado',
  refunded: 'Estornado',
};

export const CHANNEL_LABEL: Record<Channel, string> = {
  web: 'Vitrine',
  partner: 'Parceiro',
};

/** Devolve o status se for um dos 5 literais; `'all'` em qualquer outro caso (ausente, vazio, inválido, array). */
export function parseStatusFilter(value: unknown): TicketStatusFilter {
  return typeof value === 'string' && (TICKET_STATUSES as readonly string[]).includes(value)
    ? (value as TicketStatus)
    : 'all';
}
