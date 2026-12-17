import { describe, expect, it } from 'vitest';
import {
  isValidDate,
  normalizeText,
  parseSearchCriteria,
  SEARCH_MESSAGES,
} from '../../../src/modules/showcase-search/criteria.ts';

describe('F07 parseSearchCriteria', () => {
  it('F07-AC01 sem parâmetros = sem filtro', () => {
    expect(parseSearchCriteria({})).toEqual({
      ok: true,
      criteria: { q: '', from: null, to: null, onlyAvailable: false },
    });
    expect(parseSearchCriteria(undefined)).toEqual(parseSearchCriteria({}));
  });

  it('F07-AC03 vazios não filtram e q é normalizado (acentos, caixa, espaços nas pontas)', () => {
    expect(parseSearchCriteria({ q: '   ', from: '', to: '' })).toEqual({
      ok: true,
      criteria: { q: '', from: null, to: null, onlyAvailable: false },
    });
    const r = parseSearchCriteria({ q: '  São JOÃO Ç ' });
    expect(r.ok && r.criteria.q).toBe('sao joao c');
    expect(normalizeText('Galpão Zéfiro')).toBe('galpao zefiro');
  });

  it('F07-AC05 available liga o filtro somente com o valor exato 1', () => {
    const on = (v: unknown) => {
      const r = parseSearchCriteria({ available: v });
      return r.ok && r.criteria.onlyAvailable;
    };
    expect(on('1')).toBe(true);
    for (const v of ['0', 'true', 'on', '', ' 1', undefined]) expect(on(v)).toBe(false);
  });

  it('F07-AC08 data fora do formato ou inexistente → erro no campo', () => {
    for (const bad of ['2030-3-1', 'abc', '2030-02-30', '2030-13-01', '20300301', '2030-03-01T00:00']) {
      expect(parseSearchCriteria({ from: bad })).toEqual({
        ok: false,
        errors: { from: SEARCH_MESSAGES.invalidDate },
      });
      expect(parseSearchCriteria({ to: bad })).toEqual({
        ok: false,
        errors: { to: SEARCH_MESSAGES.invalidDate },
      });
    }
    expect(isValidDate('2028-02-29')).toBe(true);
    expect(isValidDate('2030-02-29')).toBe(false);
  });

  it('F07-AC08 from depois de to → erro em to; from = to é válido (inclusivo)', () => {
    expect(parseSearchCriteria({ from: '2030-03-12', to: '2030-03-11' })).toEqual({
      ok: false,
      errors: { to: SEARCH_MESSAGES.toBeforeFrom },
    });
    const same = parseSearchCriteria({ from: '2030-03-11', to: '2030-03-11' });
    expect(same.ok && same.criteria).toMatchObject({ from: '2030-03-11', to: '2030-03-11' });
  });

  it('F07-AC08 q com mais de 100 caracteres após o trim → erro; 100 é aceito', () => {
    expect(parseSearchCriteria({ q: 'a'.repeat(101) })).toEqual({
      ok: false,
      errors: { q: SEARCH_MESSAGES.qTooLong },
    });
    expect(parseSearchCriteria({ q: `  ${'a'.repeat(100)}  ` }).ok).toBe(true);
  });

  it('F07-AC08 vários campos inválidos → um erro por campo', () => {
    const r = parseSearchCriteria({ q: 'x'.repeat(101), from: 'abc', to: 'xyz' });
    expect(r).toEqual({
      ok: false,
      errors: {
        q: SEARCH_MESSAGES.qTooLong,
        from: SEARCH_MESSAGES.invalidDate,
        to: SEARCH_MESSAGES.invalidDate,
      },
    });
  });

  it('F07-AC01 parâmetros repetidos → primeiro valor; desconhecidos e não-string ignorados', () => {
    const r = parseSearchCriteria({ q: ['Show', 'outro'], from: ['2030-01-01', 'abc'], foo: 'bar', to: 5 });
    expect(r).toEqual({
      ok: true,
      criteria: { q: 'show', from: '2030-01-01', to: null, onlyAvailable: false },
    });
  });
});
