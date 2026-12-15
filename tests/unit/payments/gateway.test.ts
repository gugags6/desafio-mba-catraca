import { describe, expect, it } from 'vitest';
import { createGatewaySimulator } from '../../../src/modules/payments/index.ts';

const cases = [
  ['4111111111110001', 'approve', 2000, 5000],
  ['4111111111110002', 'decline', 2000, 5000],
  ['4111111111110003', 'approve', 30000, 40000],
  ['4111111111110004', 'decline', 30000, 40000],
  ['4111111111119999', 'decline', 2000, 5000],
  ['4111111111110000', 'decline', 2000, 5000],
  ['4111111111111001', 'decline', 2000, 5000], // só os 4 últimos dígitos contam
] as const;

describe('F03 gateway simulado', () => {
  for (const [cardNumber, outcome, min, max] of cases) {
    it(`F03-AC07 final ${cardNumber.slice(-4)} → ${outcome} em [${min}, ${max}] ms (escala 1, modo padrão)`, () => {
      const lo = createGatewaySimulator({ delayScale: 1, random: () => 0 }).schedule(cardNumber);
      const hi = createGatewaySimulator({ delayScale: 1, random: () => 0.999999 }).schedule(cardNumber);
      expect(lo).toEqual({ outcome, delayMs: min, cardLast4: cardNumber.slice(-4) });
      expect(hi.outcome).toBe(outcome);
      expect(hi.delayMs).toBeGreaterThanOrEqual(min);
      expect(hi.delayMs).toBeLessThanOrEqual(max);
      for (let i = 0; i < 200; i++) {
        const d = createGatewaySimulator({ delayScale: 1 }).schedule(cardNumber).delayMs;
        expect(d).toBeGreaterThanOrEqual(min);
        expect(d).toBeLessThanOrEqual(max);
      }
    });
  }

  it('F03-AC07 escala reduzida só por configuração explícita (0.01 → 20–50 ms / 300–400 ms)', () => {
    const g = createGatewaySimulator({ delayScale: 0.01, random: () => 0.5 });
    expect(g.schedule('4111111111110001').delayMs).toBe(35);
    expect(g.schedule('4111111111110003').delayMs).toBe(350);
  });

  it('o simulador não devolve o número do cartão, só os 4 últimos dígitos', () => {
    const r = createGatewaySimulator({ delayScale: 1 }).schedule('4111111111110001');
    expect(JSON.stringify(r)).not.toContain('411111111111');
  });

  it('escala negativa ou NaN é recusada', () => {
    expect(() => createGatewaySimulator({ delayScale: -1 })).toThrow();
    expect(() => createGatewaySimulator({ delayScale: Number.NaN })).toThrow();
  });
});
