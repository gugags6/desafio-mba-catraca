// F03 — gateway simulado (PRD F03, concurrency-and-gateway.md §2.1). Decisão pura: resultado pelo final do
// cartão e atraso uniforme na faixa × GATEWAY_DELAY_SCALE. Não guarda o cartão: devolve só os 4 últimos dígitos.
import type { PaymentGateway } from '../../shared/contracts/tickets.ts';

export type Outcome = 'approve' | 'decline';

interface Rule {
  outcome: Outcome;
  minMs: number;
  maxMs: number;
}

const FAST = { minMs: 2_000, maxMs: 5_000 } as const;
const SLOW = { minMs: 30_000, maxMs: 40_000 } as const;

/** Tabela do brief. Qualquer outro final: recusa em 2–5 s. */
export const GATEWAY_RULES: Readonly<Record<string, Rule>> = {
  '0001': { outcome: 'approve', ...FAST },
  '0002': { outcome: 'decline', ...FAST },
  '0003': { outcome: 'approve', ...SLOW },
  '0004': { outcome: 'decline', ...SLOW },
};
export const DEFAULT_RULE: Rule = { outcome: 'decline', ...FAST };

export function ruleFor(cardNumber: string): Rule {
  return GATEWAY_RULES[cardNumber.slice(-4)] ?? DEFAULT_RULE;
}

export function createGatewaySimulator(opts: { delayScale: number; random?: () => number }): PaymentGateway {
  const random = opts.random ?? Math.random;
  if (!(opts.delayScale >= 0)) throw new Error('delayScale deve ser >= 0');
  return {
    schedule(cardNumber) {
      const rule = ruleFor(cardNumber);
      const base = rule.minMs + random() * (rule.maxMs - rule.minMs);
      return {
        outcome: rule.outcome,
        delayMs: Math.round(base * opts.delayScale),
        cardLast4: cardNumber.slice(-4),
      };
    },
  };
}
