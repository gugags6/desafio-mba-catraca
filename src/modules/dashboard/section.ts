// F04 — seção "Painel" da página de gestão (P-F04-3). Marcadores `data-metric` são contrato com os avaliadores.
import type { DashboardMetrics } from '../../shared/contracts/checkin-dashboard.ts';
import { html, type SafeHtml } from '../../shared/http/html.ts';

const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function dashboardSection(m: DashboardMetrics): SafeHtml {
  return html`<section data-dashboard-section>
  <h2>Painel</h2>
  <dl data-dashboard>
    <dt>Confirmados</dt><dd data-metric="confirmed">${m.confirmed}</dd>
    <dt>Pendentes</dt><dd data-metric="pending">${m.pending}</dd>
    <dt>Check-ins</dt><dd data-metric="checkIns">${m.checkIns}</dd>
    <dt>Vagas disponíveis</dt><dd data-metric="availableSeats">${m.availableSeats}</dd>
    <dt>Receita</dt><dd data-metric="revenueCents" data-value="${m.revenueCents}">${money.format(m.revenueCents / 100)}</dd>
    <dt>Estornados</dt><dd data-metric="refunded">${m.refunded}</dd>
  </dl>
</section>`;
}
