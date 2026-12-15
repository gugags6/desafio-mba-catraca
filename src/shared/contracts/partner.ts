// Contrato F05 — Partner API (docs/architecture/contracts.md §7 e partner-api.md). Contrato HTTP FIXO.

export interface PartnerKeyService {
  /** SHA-256 da chave → registro não revogado; null caso contrário. */
  authenticate(rawKey: string | undefined): Promise<{ partnerKeyId: string } | null>;
}

/** Corpos de erro exatos do brief. */
export const PARTNER_ERRORS = {
  unauthorized: { status: 401, body: { error: 'unauthorized' } },
  invalidRequest: { status: 422, body: { error: 'invalid_request' } },
  eventNotAvailable: { status: 404, body: { error: 'event_not_available' } },
  soldOut: { status: 409, body: { error: 'sold_out' } },
  ticketNotFound: { status: 404, body: { error: 'ticket_not_found' } },
} as const;

export interface PartnerEventDto {
  id: string;
  name: string;
  startsAt: string;
  priceCents: number;
  availableSeats: number;
}

export interface PartnerPurchaseBody {
  buyerEmail: string;
  cardNumber: string;
}

export interface PartnerPurchaseResponse {
  ticketId: string;
  code: string;
  status: 'pending';
}

export interface PartnerTicketDto {
  ticketId: string;
  code: string;
  eventId: string;
  status: 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'refunded';
  checkedIn: boolean;
}
