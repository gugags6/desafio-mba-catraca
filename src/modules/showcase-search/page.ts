// F07 — página `/search` (spec §4). Tudo passa pelo `html` de B0, inclusive o `value` dos inputs (F07-AC09).
import type { PublicEvent } from '../../shared/contracts/events.ts';
import type { AuthContext } from '../../shared/contracts/identity.ts';
import { html, layout, type SafeHtml } from '../../shared/http/html.ts';
import type { RawSearchValues, SearchField } from './criteria.ts';
import { SEARCH_TIME_ZONE } from './filter.ts';

const dateFmt = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: SEARCH_TIME_ZONE,
});
const moneyFmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export type SearchErrors = Partial<Record<SearchField, string>>;

export interface SearchPageInput {
  auth: AuthContext | null;
  values: RawSearchValues;
  /** null no estado de erro (422): nenhuma lista é exibida. */
  results: PublicEvent[] | null;
  errors?: SearchErrors;
}

function fieldError(field: SearchField, errors: SearchErrors): SafeHtml | null {
  const message = errors[field];
  return message ? html`<p class="field-error" data-search-error="${field}">${message}</p>` : null;
}

function searchForm(values: RawSearchValues, errors: SearchErrors): SafeHtml {
  return html`<form method="get" action="/search" data-search-form>
  <label>Nome ou local <input name="q" value="${values.q}"></label>
  ${fieldError('q', errors)}
  <label>De <input type="date" name="from" value="${values.from}"></label>
  ${fieldError('from', errors)}
  <label>Até <input type="date" name="to" value="${values.to}"></label>
  ${fieldError('to', errors)}
  <label><input type="checkbox" name="available" value="1"${values.available === '1' ? html` checked` : null}> Somente com vagas</label>
  <button type="submit">Buscar</button>
</form>`;
}

/** Mesmo markup de cartão da vitrine: atributos `data-event-id`, `data-available-seats`, `data-event-price-cents`. */
function eventCard(e: PublicEvent): SafeHtml {
  return html`<article data-event-id="${e.id}" data-available-seats="${e.availableSeats}" data-event-price-cents="${e.priceCents}">
  <h2><a href="/events/${e.id}">${e.name}</a></h2>
  <p>${dateFmt.format(e.startsAt)} · ${e.venue}</p>
  <p>${moneyFmt.format(e.priceCents / 100)} · ${e.availableSeats > 0 ? html`${e.availableSeats} vagas` : 'Esgotado'}</p>
</article>`;
}

function resultList(results: PublicEvent[]): SafeHtml {
  const n = results.length;
  const label = n === 1 ? '1 evento encontrado' : `${n} eventos encontrados`;
  return html`<p data-search-count="${n}">${label}</p>
${n > 0 ? results.map(eventCard) : html`<p data-search-empty>Nenhum evento encontrado.</p>`}`;
}

export function searchPage({ auth, values, results, errors = {} }: SearchPageInput): string {
  return layout({
    title: 'Buscar eventos',
    auth,
    body: html`<h1 data-page="search">Buscar eventos</h1>
${searchForm(values, errors)}
${results === null ? null : resultList(results)}`,
  });
}
