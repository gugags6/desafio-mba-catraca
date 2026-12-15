// F05 — DTOs da API de parceiros montados campo a campo (whitelist). Nomes e formatos são contrato FIXO
// (partner-api.md): nada de spread de registros do domínio, para nunca vazar e-mail, preço pago ou canal.
import type { PublicEvent } from '../../shared/contracts/events.ts';
import type {
  PartnerEventDto,
  PartnerPurchaseResponse,
  PartnerTicketDto,
} from '../../shared/contracts/partner.ts';
import type { PurchaseResult, TicketRecord } from '../../shared/contracts/tickets.ts';

export function toEventDto(e: PublicEvent): PartnerEventDto {
  return {
    id: e.id,
    name: e.name,
    startsAt: e.startsAt.toISOString(),
    priceCents: e.priceCents,
    availableSeats: e.availableSeats,
  };
}

export function toPurchaseResponse(r: PurchaseResult): PartnerPurchaseResponse {
  return { ticketId: r.ticketId, code: r.code, status: 'pending' };
}

export function toTicketDto(t: TicketRecord): PartnerTicketDto {
  return {
    ticketId: t.id,
    code: t.code,
    eventId: t.eventId,
    status: t.status,
    checkedIn: t.checkedIn === true,
  };
}
