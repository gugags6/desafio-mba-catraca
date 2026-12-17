import { describe, expect, it } from 'vitest';
import type { SearchCriteria } from '../../../src/modules/showcase-search/criteria.ts';
import { filterEvents, localDate } from '../../../src/modules/showcase-search/filter.ts';
import type { PublicEvent } from '../../../src/shared/contracts/events.ts';

function ev(id: string, over: Partial<PublicEvent> = {}): PublicEvent {
  return {
    id,
    name: `Evento ${id}`,
    venue: 'Local',
    startsAt: new Date('2030-03-11T15:00:00.000Z'),
    priceCents: 10_000,
    availableSeats: 5,
    ...over,
  };
}
const none: SearchCriteria = { q: '', from: null, to: null, onlyAvailable: false };
const c = (over: Partial<SearchCriteria>): SearchCriteria => ({ ...none, ...over });
const ids = (list: PublicEvent[]) => list.map((e) => e.id);

// E1 começa às 02:30 UTC de 10/03 = 23:30 de 09/03 em São Paulo.
const E1 = ev('e1', {
  name: 'Festa São João',
  venue: 'Arena Norte',
  startsAt: new Date('2030-03-10T02:30:00.000Z'),
  availableSeats: 0,
});
const E2 = ev('e2', { name: 'Show', venue: 'Galpão Zéfiro', startsAt: new Date('2030-03-11T15:00:00.000Z') });
const E3 = ev('e3', { name: 'Feira', venue: 'Praça', startsAt: new Date('2030-03-12T03:00:00.000Z') });
const ALL = [E1, E2, E3];

describe('F07 filterEvents', () => {
  it('F07-AC01 critérios vazios devolvem todos, na mesma ordem', () => {
    expect(ids(filterEvents(ALL, none))).toEqual(['e1', 'e2', 'e3']);
    expect(ids(filterEvents([E3, E1, E2], none))).toEqual(['e3', 'e1', 'e2']);
  });

  it('F07-AC03 texto ignora acentos e caixa, no nome ou no local', () => {
    expect(ids(filterEvents(ALL, c({ q: 'sao joao' })))).toEqual(['e1']);
    expect(ids(filterEvents(ALL, c({ q: 'galpao zefiro' })))).toEqual(['e2']);
    expect(ids(filterEvents(ALL, c({ q: 'norte' })))).toEqual(['e1']);
    expect(ids(filterEvents(ALL, c({ q: 'inexistente' })))).toEqual([]);
  });

  it('F07-AC04 evento às 23:30 locais entra em to=D e não em from=D+1', () => {
    expect(localDate(E1.startsAt)).toBe('2030-03-09');
    expect(ids(filterEvents([E1], c({ from: '2030-03-09', to: '2030-03-09' })))).toEqual(['e1']);
    expect(ids(filterEvents([E1], c({ to: '2030-03-09' })))).toEqual(['e1']);
    expect(ids(filterEvents([E1], c({ from: '2030-03-10' })))).toEqual([]);
  });

  it('F07-AC04 limites inclusivos e meia-noite local', () => {
    // 03:00 UTC de 12/03 = 00:00 de 12/03 em São Paulo (UTC-3).
    expect(localDate(E3.startsAt)).toBe('2030-03-12');
    expect(ids(filterEvents(ALL, c({ from: '2030-03-11', to: '2030-03-12' })))).toEqual(['e2', 'e3']);
    expect(ids(filterEvents(ALL, c({ from: '2030-03-10', to: '2030-03-10' })))).toEqual([]);
    expect(ids(filterEvents(ALL, c({ to: '2030-03-11' })))).toEqual(['e1', 'e2']);
  });

  it('F07-AC05 onlyAvailable exclui availableSeats 0 e mantém os demais', () => {
    expect(ids(filterEvents(ALL, c({ onlyAvailable: true })))).toEqual(['e2', 'e3']);
    expect(ids(filterEvents(ALL, c({ onlyAvailable: false })))).toEqual(['e1', 'e2', 'e3']);
  });

  it('F07-AC07 filtros combinados se somam (E lógico)', () => {
    expect(ids(filterEvents(ALL, c({ to: '2030-03-11', onlyAvailable: true })))).toEqual(['e2']);
    expect(ids(filterEvents(ALL, c({ q: 'sao joao', to: '2030-03-10' })))).toEqual(['e1']);
    expect(ids(filterEvents(ALL, c({ q: 'sao joao', onlyAvailable: true })))).toEqual([]);
    expect(ids(filterEvents(ALL, c({ q: 'show', from: '2030-03-12' })))).toEqual([]);
  });

  it('F07-AC06 não altera os objetos de listPublic (availableSeats preservado)', () => {
    const out = filterEvents(ALL, none);
    expect(out[1]).toBe(E2);
    expect(out.map((e) => e.availableSeats)).toEqual([0, 5, 5]);
  });
});
