// F07 — filtro puro sobre o resultado de `listPublic()` (spec §5). Não recalcula vagas (R05 vem de F02).
import type { PublicEvent } from '../../shared/contracts/events.ts';
import { normalizeText, type SearchCriteria } from './criteria.ts';

export const SEARCH_TIME_ZONE = 'America/Sao_Paulo';

const localDateFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: SEARCH_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Data local do início em America/Sao_Paulo, no formato `AAAA-MM-DD` (A16). */
export function localDate(startsAt: Date): string {
  return localDateFmt.format(startsAt);
}

/** Filtros combinados com E lógico; preserva a ordem de entrada (a de `listPublic`). */
export function filterEvents(events: PublicEvent[], criteria: SearchCriteria): PublicEvent[] {
  const { q, from, to, onlyAvailable } = criteria;
  return events.filter((e) => {
    if (q !== '' && !normalizeText(e.name).includes(q) && !normalizeText(e.venue).includes(q)) return false;
    if (from !== null || to !== null) {
      const day = localDate(e.startsAt);
      if (from !== null && day < from) return false;
      if (to !== null && day > to) return false;
    }
    if (onlyAvailable && !(e.availableSeats > 0)) return false;
    return true;
  });
}
