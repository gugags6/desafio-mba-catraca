import { describe, expect, it } from 'vitest';
import { decide, normalizeCode } from '../../../src/modules/checkin/index.ts';
import { CHECKIN_MESSAGES } from '../../../src/shared/contracts/checkin-dashboard.ts';
import type { EventStatus } from '../../../src/shared/contracts/events.ts';
import type { TicketStatus } from '../../../src/shared/contracts/tickets.ts';

const EV = 'ev-1';
const OTHER = 'ev-2';
const t = (status: TicketStatus, checkedIn = false, eventId = EV) => ({ eventId, status, checkedIn });

describe('F04 decide (R10, ordem fixa)', () => {
  it('textos de R10 idênticos ao brief, byte a byte', () => {
    expect(CHECKIN_MESSAGES).toEqual({
      invalid: 'Ingresso inválido para este evento',
      cancelled: 'Evento cancelado',
      notConfirmed: 'Ingresso não confirmado',
      alreadyUsed: 'Ingresso já utilizado',
      ok: 'Entrada liberada',
    });
    expect(Buffer.from(CHECKIN_MESSAGES.notConfirmed).toString('hex')).toBe(
      Buffer.from('Ingresso não confirmado', 'utf8').toString('hex'),
    );
  });

  it('F04-AC01 código inexistente → invalid', () => {
    expect(decide(null, EV, 'published')).toBe('invalid');
    expect(decide(null, EV, 'cancelled')).toBe('invalid');
  });

  it('F04-AC02 código de outro evento → invalid, qualquer que seja o status', () => {
    for (const s of ['confirmed', 'pending', 'declined', 'cancelled', 'refunded'] as const) {
      expect(decide(t(s, false, OTHER), EV, 'published')).toBe('invalid');
    }
  });

  it('F04-AC03 evento cancelado com ingresso dele (refunded ou cancelled) → cancelled', () => {
    expect(decide(t('refunded'), EV, 'cancelled')).toBe('cancelled');
    expect(decide(t('cancelled'), EV, 'cancelled')).toBe('cancelled');
    expect(decide(t('declined'), EV, 'cancelled')).toBe('cancelled');
  });

  it('F04-AC04 pending ou declined em evento ativo → notConfirmed', () => {
    expect(decide(t('pending'), EV, 'published')).toBe('notConfirmed');
    expect(decide(t('declined'), EV, 'published')).toBe('notConfirmed');
  });

  it('F04-AC05 confirmed já com check-in → alreadyUsed', () => {
    expect(decide(t('confirmed', true), EV, 'published')).toBe('alreadyUsed');
  });

  it('F04-AC06 confirmed sem check-in em evento ativo → ok', () => {
    expect(decide(t('confirmed'), EV, 'published')).toBe('ok');
  });

  it('F04-AC07 precedência: tabela completa de combinações, vence a condição de menor ordem', () => {
    const statuses: TicketStatus[] = ['pending', 'confirmed', 'declined', 'cancelled', 'refunded'];
    const eventStatuses: EventStatus[] = ['published', 'cancelled'];
    let n = 0;
    for (const sameEvent of [true, false]) {
      for (const evStatus of eventStatuses) {
        for (const status of statuses) {
          for (const ci of [false, true]) {
            const expected = !sameEvent
              ? 'invalid'
              : evStatus === 'cancelled'
                ? 'cancelled'
                : status !== 'confirmed'
                  ? 'notConfirmed'
                  : ci
                    ? 'alreadyUsed'
                    : 'ok';
            expect(
              decide(t(status, ci, sameEvent ? EV : OTHER), EV, evStatus),
              `${sameEvent}/${evStatus}/${status}/${ci}`,
            ).toBe(expected);
            n += 1;
          }
        }
      }
    }
    expect(n).toBe(40);
    // exemplos citados no PRD
    expect(decide(t('refunded', false, OTHER), EV, 'published')).toBe('invalid'); // outro evento cancelado → 1
    expect(decide(t('refunded', true), EV, 'cancelled')).toBe('cancelled'); // 2 vence 4
    expect(decide(t('pending', true), EV, 'published')).toBe('notConfirmed'); // 3 vence 4
  });

  it('A11 normalização do código: trim + maiúsculas', () => {
    expect(normalizeCode('  cat-ab12-cd34 ')).toBe('CAT-AB12-CD34');
    expect(normalizeCode('')).toBe('');
  });
});
