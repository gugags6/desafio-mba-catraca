// F06 — seção "Ingressos" da página de gestão (P-F06-2). Os marcadores `data-*` são contrato com os avaliadores:
// a ORDEM dos atributos de `<tr data-event-ticket …>` é fixa (spec §4). Todo valor passa pelo `html` (escape).
import { html, type SafeHtml } from '../../shared/http/html.ts';
import { CHANNEL_LABEL, STATUS_LABEL, TICKET_STATUSES, type TicketStatusFilter } from './filter.ts';
import type { EventTicketRow } from './query.ts';

const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dateTime = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', // A16
  dateStyle: 'short',
  timeStyle: 'short',
});

export function formatPriceCents(cents: number): string {
  return money.format(cents / 100);
}

export function formatPurchasedAt(date: Date): string {
  return dateTime.format(date);
}

function filterForm(eventId: string, filter: TicketStatusFilter): SafeHtml {
  const options = [
    html`<option value="all"${filter === 'all' ? html` selected` : null}>Todos</option>`,
    ...TICKET_STATUSES.map(
      (s) => html`<option value="${s}"${filter === s ? html` selected` : null}>${STATUS_LABEL[s]}</option>`,
    ),
  ];
  return html`<form method="get" action="/organizer/events/${eventId}" data-ticket-filter-form>
    <label>Status <select name="ticketStatus">${options}</select></label>
    <button type="submit">Filtrar</button>
  </form>`;
}

function row(t: EventTicketRow): SafeHtml {
  return html`<tr data-event-ticket data-ticket-id="${t.id}" data-ticket-code="${t.code}" data-ticket-status="${t.status}" data-ticket-channel="${t.channel}" data-checked-in="${t.checkedIn ? 'true' : 'false'}" data-price-cents="${t.priceCents}">
        <td>${t.code}</td><td>${CHANNEL_LABEL[t.channel]}</td><td>${t.buyerEmail}</td><td>${STATUS_LABEL[t.status]}</td><td>${t.checkedIn ? 'Sim' : 'Não'}</td><td>${formatPriceCents(t.priceCents)}</td><td>${formatPurchasedAt(t.createdAt)}</td>
      </tr>`;
}

export function eventTicketsSection(input: {
  eventId: string;
  filter: TicketStatusFilter;
  rows: EventTicketRow[];
}): SafeHtml {
  const { eventId, filter, rows } = input;
  const n = rows.length;
  const list = n
    ? html`<table data-event-tickets>
    <thead><tr><th>Código</th><th>Canal</th><th>Comprador</th><th>Status</th><th>Check-in</th><th>Preço pago</th><th>Comprado em</th></tr></thead>
    <tbody>
      ${rows.map(row)}
    </tbody>
  </table>`
    : html`<p data-event-tickets-empty>Nenhum ingresso.</p>`;
  return html`<section data-event-tickets-section>
  <h2>Ingressos</h2>
  ${filterForm(eventId, filter)}
  <p data-ticket-count="${n}" data-ticket-filter="${filter}">${n} ${n === 1 ? 'ingresso' : 'ingressos'}</p>
  ${list}
</section>`;
}
