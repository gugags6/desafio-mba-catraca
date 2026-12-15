import { describe, expect, it } from 'vitest';
import {
  parseCapacity,
  parseEventForm,
  parsePriceCents,
  parseStartsAt,
  toLocalInput,
  toPriceInput,
  validateEventInput,
} from '../../../src/modules/events/validation.ts';

const NOW = new Date('2027-01-01T12:00:00.000Z');
const valid = {
  name: 'Show',
  venue: 'Teatro',
  startsAt: '2027-03-10T23:00:00.000Z',
  capacity: '10',
  price: '150,00',
};

function fieldsOf(body: Record<string, string>): string[] {
  const r = parseEventForm(body);
  if (r.ok) {
    return Object.keys(validateEventInput(r.input, NOW));
  }
  return Object.keys(r.fields);
}

describe('F02 validação do formulário (R01)', () => {
  it('F02-AC02 nome vazio (ou só espaços) é rejeitado', () => {
    expect(fieldsOf({ ...valid, name: '' })).toEqual(['name']);
    expect(fieldsOf({ ...valid, name: '   ' })).toEqual(['name']);
  });
  it('F02-AC02 local vazio é rejeitado', () => {
    expect(fieldsOf({ ...valid, venue: '' })).toEqual(['venue']);
  });
  it('F02-AC02 startsAt ausente ou inválido é rejeitado', () => {
    for (const startsAt of ['', 'amanhã', '2027-02-30T10:00', '2027-13-01T10:00', '2027-03-10T25:00']) {
      expect(fieldsOf({ ...valid, startsAt }), startsAt).toEqual(['startsAt']);
    }
  });
  it('F02-AC02 startsAt no passado é rejeitado', () => {
    expect(fieldsOf({ ...valid, startsAt: '2026-12-31T12:00:00.000Z' })).toEqual(['startsAt']);
  });
  it('F02-AC02 startsAt igual a agora é rejeitado (exige > now)', () => {
    expect(fieldsOf({ ...valid, startsAt: NOW.toISOString() })).toEqual(['startsAt']);
    expect(fieldsOf({ ...valid, startsAt: new Date(NOW.getTime() + 1000).toISOString() })).toEqual([]);
  });
  it('F02-AC02 lotação não inteira é rejeitada', () => {
    for (const capacity of ['1.5', '1,5', 'abc', '', '1e3', ' 1 0']) {
      expect(fieldsOf({ ...valid, capacity }), capacity).toEqual(['capacity']);
    }
  });
  it('F02-AC02 lotação < 1 é rejeitada', () => {
    expect(fieldsOf({ ...valid, capacity: '0' })).toEqual(['capacity']);
    expect(fieldsOf({ ...valid, capacity: '-1' })).toEqual(['capacity']);
  });
  it('F02-AC02 preço ≤ 0 é rejeitado', () => {
    for (const price of ['0', '0,00', '0.00', '-1', '-5', '', '1.999', 'R$ 10']) {
      expect(fieldsOf({ ...valid, price }), price).toEqual(['price']);
    }
  });
  it('corpo ausente: todos os campos com erro', () => {
    expect(fieldsOf({}).sort()).toEqual(['capacity', 'name', 'price', 'startsAt', 'venue']);
  });
});

describe('F02 conversões', () => {
  it('preço em reais → centavos', () => {
    expect(parsePriceCents('150,00')).toBe(15000);
    expect(parsePriceCents('150.5')).toBe(15050);
    expect(parsePriceCents('150')).toBe(15000);
    expect(parsePriceCents('0,01')).toBe(1);
    expect(parsePriceCents('175.50')).toBe(17550);
    expect(parsePriceCents('10000000')).toBe(1_000_000_000);
    expect(parsePriceCents('10000000,01')).toBeNull();
  });
  it('lotação: inteiro 1..100000', () => {
    expect(parseCapacity('1')).toBe(1);
    expect(parseCapacity('100000')).toBe(100000);
    expect(parseCapacity('100001')).toBeNull();
  });
  it('startsAt: ISO com Z/offset e datetime-local em America/Sao_Paulo (−03:00)', () => {
    expect(parseStartsAt('2027-03-10T23:00:00.000Z')?.toISOString()).toBe('2027-03-10T23:00:00.000Z');
    expect(parseStartsAt('2027-03-10T20:00:00-03:00')?.toISOString()).toBe('2027-03-10T23:00:00.000Z');
    expect(parseStartsAt('2027-03-10T20:00')?.toISOString()).toBe('2027-03-10T23:00:00.000Z');
    expect(parseStartsAt('2027-03-10T20:00:30')?.toISOString()).toBe('2027-03-10T23:00:30.000Z');
    expect(parseStartsAt(' 2027-03-10T20:00 ')?.toISOString()).toBe('2027-03-10T23:00:00.000Z');
  });
  it('valores do formulário de edição fazem o caminho inverso', () => {
    const d = new Date('2027-03-10T23:00:00.000Z');
    expect(toLocalInput(d)).toBe('2027-03-10T20:00');
    expect(parseStartsAt(toLocalInput(d))?.getTime()).toBe(d.getTime());
    expect(toPriceInput(17550)).toBe('175,50');
    expect(parsePriceCents(toPriceInput(17550))).toBe(17550);
  });
  it('nome e local: limites e trim', () => {
    const r = parseEventForm({ ...valid, name: '  Show  ', venue: ' Teatro ' });
    expect(r.ok && [r.input.name, r.input.venue]).toEqual(['Show', 'Teatro']);
    expect(fieldsOf({ ...valid, name: 'x'.repeat(121) })).toEqual(['name']);
    expect(fieldsOf({ ...valid, venue: 'x'.repeat(201) })).toEqual(['venue']);
  });
});
