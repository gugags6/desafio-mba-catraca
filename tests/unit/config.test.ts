import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/shared/config.ts';

describe('B0 config', () => {
  it('RNF08: sem GATEWAY_DELAY_SCALE o gateway usa os tempos do brief (escala 1)', () => {
    expect(loadConfig({}).GATEWAY_DELAY_SCALE).toBe(1);
  });

  it('RNF05: o modo padrão não exige nenhuma chave real de pagamento', () => {
    const config = loadConfig({});
    expect(
      Object.keys(config).filter((k) => /stripe|payment.*(key|secret)|gateway.*(key|secret)/i.test(k)),
    ).toEqual([]);
    expect(config.WORKER_ENABLED).toBe(true);
  });

  it('valores vazios usam o padrão e valores inválidos são rejeitados', () => {
    expect(loadConfig({ PORT: '' }).PORT).toBe(3000);
    expect(() => loadConfig({ PORT: 'abc' })).toThrow(/PORT/);
    expect(() => loadConfig({ GATEWAY_DELAY_SCALE: '-1' })).toThrow(/GATEWAY_DELAY_SCALE/);
    expect(loadConfig({ WORKER_ENABLED: 'false' }).WORKER_ENABLED).toBe(false);
  });
});
