// F06 — parseStatusFilter (função pura) e rótulos.
import { describe, expect, it } from 'vitest';
import {
  CHANNEL_LABEL,
  parseStatusFilter,
  STATUS_LABEL,
  TICKET_STATUSES,
} from '../../../src/modules/event-tickets/filter.ts';

describe('F06 parseStatusFilter', () => {
  it('F06-AC04 aceita cada um dos 5 status', () => {
    for (const s of ['pending', 'confirmed', 'declined', 'cancelled', 'refunded']) {
      expect(parseStatusFilter(s)).toBe(s);
    }
  });

  it('F06-AC04 ausente, vazio, all, inválido, maiúsculas e array → all', () => {
    for (const v of [undefined, null, '', 'all', 'xyz', 'CONFIRMED', ' confirmed', 1, {}, ['confirmed']]) {
      expect(parseStatusFilter(v)).toBe('all');
    }
    expect(parseStatusFilter(['confirmed', 'pending'])).toBe('all');
  });

  it('rótulos cobrem todos os status e canais', () => {
    expect(TICKET_STATUSES).toHaveLength(5);
    expect(STATUS_LABEL).toEqual({
      pending: 'Pendente',
      confirmed: 'Confirmado',
      declined: 'Recusado',
      cancelled: 'Cancelado',
      refunded: 'Estornado',
    });
    expect(CHANNEL_LABEL).toEqual({ web: 'Vitrine', partner: 'Parceiro' });
  });
});
