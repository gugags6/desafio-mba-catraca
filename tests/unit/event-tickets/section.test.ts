// F06 — renderização da seção "Ingressos": marcadores, ordem dos atributos, escape e estado vazio.
import { describe, expect, it } from 'vitest';
import type { EventTicketRow } from '../../../src/modules/event-tickets/query.ts';
import { eventTicketsSection } from '../../../src/modules/event-tickets/section.ts';

const EVENT = '11111111-1111-4111-8111-111111111111';

function row(over: Partial<EventTicketRow> = {}): EventTicketRow {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    code: 'CAT-ABCD-0001',
    status: 'confirmed',
    channel: 'web',
    buyerEmail: 'participante@catraca.local',
    checkedIn: true,
    priceCents: 10_000,
    createdAt: new Date('2026-12-17T13:00:00Z'), // 10:00 em São Paulo
    ...over,
  };
}

const render = (
  rows: EventTicketRow[],
  filter: Parameters<typeof eventTicketsSection>[0]['filter'] = 'all',
) => eventTicketsSection({ eventId: EVENT, filter, rows }).value;

describe('F06 seção "Ingressos"', () => {
  it('F06-AC01 marcadores e atributos de <tr> na ordem fixa do contrato, com os valores formatados', () => {
    const out = render([row()]);
    expect(out).toContain('<section data-event-tickets-section>');
    expect(out).toContain('<h2>Ingressos</h2>');
    expect(out).toContain(
      '<tr data-event-ticket data-ticket-id="22222222-2222-4222-8222-222222222222" data-ticket-code="CAT-ABCD-0001" data-ticket-status="confirmed" data-ticket-channel="web" data-checked-in="true" data-price-cents="10000">',
    );
    expect(out).toMatch(
      /<td>CAT-ABCD-0001<\/td><td>Vitrine<\/td><td>participante@catraca\.local<\/td><td>Confirmado<\/td><td>Sim<\/td><td>R\$\s100,00<\/td><td>17\/12\/2026,? 10:00<\/td>/,
    );
    expect(out).toContain('<p data-ticket-count="1" data-ticket-filter="all">1 ingresso</p>');
    expect(out).toContain('<table data-event-tickets>');
    for (const h of ['Código', 'Canal', 'Comprador', 'Status', 'Check-in', 'Preço pago', 'Comprado em']) {
      expect(out).toContain(`<th>${h}</th>`);
    }
  });

  it('F06-AC01 canal partner, status e check-in falso usam literais do banco e rótulos da spec', () => {
    const out = render([
      row({ channel: 'partner', status: 'declined', checkedIn: false, priceCents: 15_000 }),
    ]);
    expect(out).toContain(
      'data-ticket-status="declined" data-ticket-channel="partner" data-checked-in="false" data-price-cents="15000"',
    );
    expect(out).toMatch(/<td>Parceiro<\/td>.*<td>Recusado<\/td><td>Não<\/td><td>R\$\s150,00<\/td>/s);
  });

  it('F06-AC04 formulário GET na própria URL da gestão, com o filtro atual selecionado e contagem = linhas', () => {
    const out = render(
      [row(), row({ id: '33333333-3333-4333-8333-333333333333', code: 'CAT-2' })],
      'confirmed',
    );
    expect(out).toContain(`<form method="get" action="/organizer/events/${EVENT}" data-ticket-filter-form>`);
    expect(out).toContain('<select name="ticketStatus">');
    expect(out).toContain('<option value="confirmed" selected>Confirmado</option>');
    expect(out).toContain('<option value="all">Todos</option>');
    for (const s of ['pending', 'declined', 'cancelled', 'refunded']) expect(out).toContain(`value="${s}"`);
    expect(out).toContain('<p data-ticket-count="2" data-ticket-filter="confirmed">2 ingressos</p>');
    expect(out.match(/<tr data-event-ticket /g)).toHaveLength(2);
  });

  it('estado vazio: contagem 0, marcador data-event-tickets-empty e nenhuma tabela', () => {
    const out = render([], 'refunded');
    expect(out).toContain('<p data-ticket-count="0" data-ticket-filter="refunded">0 ingressos</p>');
    expect(out).toContain('<p data-event-tickets-empty>Nenhum ingresso.</p>');
    expect(out).not.toContain('<table');
    expect(out).not.toContain('data-event-ticket ');
  });

  it('F06-AC08 valores vindos do banco são escapados (buyer_email e código com HTML)', () => {
    const out = render([row({ buyerEmail: '<script>alert(1)</script>@x.com', code: 'CAT-"><b>' })]);
    expect(out).not.toContain('<script>alert');
    expect(out).toContain('&lt;script&gt;alert(1)&lt;/script&gt;@x.com');
    expect(out).toContain('data-ticket-code="CAT-&quot;&gt;&lt;b&gt;"');
    expect(out).not.toContain('<b>');
  });

  it('F06-AC09 a seção não tem campos de cartão, buyer_user_id nem chave de parceiro', () => {
    const extra = {
      ...row(),
      cardLast4: '0001',
      buyerUserId: '44444444-4444-4444-8444-444444444444',
      partnerKeyId: '55555555-5555-4555-8555-555555555555',
    };
    const out = render([extra]);
    expect(out).not.toMatch(/card_?last_?4|cardLast4|cart[aã]o|buyer_user_id|partner_key_id/i);
    expect(out).not.toContain('44444444-4444-4444-8444-444444444444');
    expect(out).not.toContain('55555555-5555-4555-8555-555555555555');
  });
});
