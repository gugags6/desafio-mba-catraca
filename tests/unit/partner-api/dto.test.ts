import { describe, expect, it } from 'vitest';
import { toEventDto, toPurchaseResponse, toTicketDto } from '../../../src/modules/partner-api/index.ts';
import { PARTNER_ERRORS } from '../../../src/shared/contracts/partner.ts';
import type { TicketRecord } from '../../../src/shared/contracts/tickets.ts';

describe('F05 DTOs (whitelist exata do contrato)', () => {
  it('F05-AC02 evento: exatamente id, name, startsAt (ISO UTC), priceCents, availableSeats', () => {
    const dto = toEventDto({
      id: 'e1',
      name: 'Show',
      venue: 'NÃO EXPOR',
      startsAt: new Date('2027-03-10T23:00:00Z'),
      priceCents: 15000,
      availableSeats: 42,
      ...({ ownerId: 'NÃO EXPOR', capacity: 50 } as object),
    });
    expect(Object.keys(dto)).toEqual(['id', 'name', 'startsAt', 'priceCents', 'availableSeats']);
    expect(dto.startsAt).toBe('2027-03-10T23:00:00.000Z');
  });

  it('F05-AC04 compra: exatamente ticketId, code, status = "pending"', () => {
    const dto = toPurchaseResponse({ ticketId: 't1', code: 'CAT-AAAA-BBBB', status: 'pending' });
    expect(dto).toEqual({ ticketId: 't1', code: 'CAT-AAAA-BBBB', status: 'pending' });
    expect(Object.keys(dto)).toEqual(['ticketId', 'code', 'status']);
  });

  it('F05-AC09 ingresso: exatamente ticketId, code, eventId, status, checkedIn (boolean); sem e-mail, preço ou canal', () => {
    const t: TicketRecord = {
      id: 't1',
      eventId: 'e1',
      code: 'CAT-AAAA-BBBB',
      status: 'confirmed',
      priceCents: 10000,
      channel: 'web',
      buyerEmail: 'privado@example.com',
      buyerUserId: 'u1',
      partnerKeyId: null,
      checkedIn: true,
      checkedInAt: new Date(),
      createdAt: new Date(),
    };
    const dto = toTicketDto(t);
    expect(Object.keys(dto)).toEqual(['ticketId', 'code', 'eventId', 'status', 'checkedIn']);
    expect(dto).toEqual({
      ticketId: 't1',
      code: 'CAT-AAAA-BBBB',
      eventId: 'e1',
      status: 'confirmed',
      checkedIn: true,
    });
    expect(JSON.stringify(dto)).not.toContain('privado@example.com');
  });

  it('corpos de erro: só a chave "error", com status e códigos exatos do brief', () => {
    expect(PARTNER_ERRORS).toEqual({
      unauthorized: { status: 401, body: { error: 'unauthorized' } },
      invalidRequest: { status: 422, body: { error: 'invalid_request' } },
      eventNotAvailable: { status: 404, body: { error: 'event_not_available' } },
      soldOut: { status: 409, body: { error: 'sold_out' } },
      ticketNotFound: { status: 404, body: { error: 'ticket_not_found' } },
    });
    for (const e of Object.values(PARTNER_ERRORS)) expect(Object.keys(e.body)).toEqual(['error']);
  });
});
