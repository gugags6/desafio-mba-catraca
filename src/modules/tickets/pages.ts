// F03 — seção de compra no detalhe do evento e página "Meus ingressos" (HTML via `html`, com escape).
import type { PublicEvent } from '../../shared/contracts/events.ts';
import type { AuthContext } from '../../shared/contracts/identity.ts';
import type { TicketRecord, TicketStatus } from '../../shared/contracts/tickets.ts';
import { html, layout, type SafeHtml } from '../../shared/http/html.ts';

export const PURCHASE_ACCEPTED_MESSAGE = 'Compra recebida! Pagamento em processamento.';

const STATUS_LABEL: Record<TicketStatus, string> = {
  pending: 'Pagamento em processamento',
  confirmed: 'Confirmado',
  declined: 'Pagamento recusado',
  cancelled: 'Cancelado (evento cancelado)',
  refunded: 'Estornado (evento cancelado)',
};

const dateFmt = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});
const moneyFmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

/** Seção pública registrada em events.pages.addPublicDetailSection. */
export function purchaseSection(
  event: PublicEvent,
  auth: AuthContext | null,
  values: { buyerEmail?: string } = {},
): SafeHtml {
  if (!auth) {
    return html`<section data-purchase="login">
  <a href="/login?next=${encodeURIComponent(`/events/${event.id}`)}">Entre para comprar</a>
</section>`;
  }
  if (auth.role !== 'participant') {
    return html`<section data-purchase="organizer"><p>Organizadores não compram ingressos.</p></section>`;
  }
  if (event.availableSeats <= 0) {
    return html`<section data-purchase="sold-out"><p>Ingressos esgotados.</p></section>`;
  }
  return html`<section data-purchase="form">
  <h2>Comprar 1 ingresso · ${moneyFmt.format(event.priceCents / 100)}</h2>
  <form method="post" action="/events/${event.id}/purchase" novalidate autocomplete="off">
    <label>E-mail do comprador <input name="buyerEmail" type="email" value="${values.buyerEmail ?? auth.email}" required></label>
    <label>Número do cartão (16 dígitos) <input name="cardNumber" inputmode="numeric" maxlength="16" required></label>
    <button type="submit">Comprar</button>
  </form>
</section>`;
}

/** Aviso de erro de compra (422/409), com o código do erro para os testes. */
export function purchaseError(code: 'validation_failed' | 'sold_out', messages: string[]): SafeHtml {
  return html`<div class="purchase-error">${messages.map(
    (m) => html`<p data-purchase-error="${code}">${m}</p>`,
  )}</div>`;
}

type ListedTicket = TicketRecord & { eventName: string; eventStartsAt: Date };

export function myTicketsPage(auth: AuthContext, tickets: ListedTicket[], highlight: string | null): string {
  const highlighted = highlight ? tickets.find((t) => t.id === highlight) : undefined;
  const rows = tickets.map(
    (
      t,
    ) => html`<tr data-ticket-id="${t.id}" data-ticket-code="${t.code}" data-ticket-status="${t.status}" data-checked-in="${t.checkedIn}"${
      t.id === highlighted?.id ? html` data-highlight` : null
    }>
  <td>${t.eventName}</td>
  <td>${dateFmt.format(t.eventStartsAt)}</td>
  <td><code>${t.code}</code></td>
  <td>${STATUS_LABEL[t.status]}</td>
  <td>${moneyFmt.format(t.priceCents / 100)}</td>
  <td>${t.checkedIn ? 'Entrada registrada' : '—'}</td>
</tr>`,
  );
  return layout({
    title: 'Meus ingressos',
    auth,
    body: html`<h1 data-page="my-tickets">Meus ingressos</h1>
${highlighted ? html`<p data-purchase-accepted>${PURCHASE_ACCEPTED_MESSAGE}</p>` : null}
${
  tickets.length
    ? html`<table>
  <thead><tr><th>Evento</th><th>Data</th><th>Código</th><th>Status</th><th>Preço</th><th>Check-in</th></tr></thead>
  <tbody>${rows}</tbody>
</table>`
    : html`<p data-empty>Você ainda não comprou ingressos.</p>`
}`,
  });
}
