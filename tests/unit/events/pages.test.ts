import { describe, expect, it } from 'vitest';
import { managementPage, publicDetailPage, showcasePage } from '../../../src/modules/events/pages.ts';
import type { AuthContext } from '../../../src/shared/contracts/identity.ts';
import { html } from '../../../src/shared/http/html.ts';

const org: AuthContext = { userId: 'u1', role: 'organizer', name: 'Org', email: 'o@x.com' };
const base = {
  id: '11111111-1111-4111-8111-111111111111',
  name: '<script>alert(1)</script> & Cia',
  venue: 'Teatro "Central"',
  startsAt: new Date('2027-03-10T23:00:00.000Z'),
  priceCents: 15050,
};

describe('F02 páginas', () => {
  it('vitrine: data-event-id seguido de data-available-seats, nome escapado, data em SP e preço em BRL', () => {
    const page = showcasePage(null, [{ ...base, availableSeats: 7 }]);
    expect(page).toMatch(/data-event-id="11111111-1111-4111-8111-111111111111" data-available-seats="7"/);
    expect(page).not.toContain('<script>alert(1)</script>');
    expect(page).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; Cia');
    expect(page).toContain('Teatro &quot;Central&quot;');
    expect(page).toContain('10/03/2027, 20:00'); // 23:00Z = 20:00 em São Paulo
    expect(page).toMatch(/R\$\s150,50/);
  });

  it('vitrine vazia mostra aviso', () => {
    expect(showcasePage(null, [])).toContain('data-empty');
  });

  it('detalhe público: atributos, aviso e seções registradas', () => {
    const page = publicDetailPage(
      null,
      { ...base, availableSeats: 0 },
      [html`<div data-x>seção</div>`],
      html`<p>aviso</p>`,
    );
    expect(page).toContain('data-available-seats="0"');
    expect(page).toContain('<div data-x>seção</div>');
    expect(page).toContain('<p>aviso</p>');
  });

  it('gestão: data-event-status, vagas, preço e lotação; ações por status', () => {
    const ev = {
      ...base,
      ownerId: 'u1',
      capacity: 10,
      status: 'draft' as const,
      publishedAt: null,
      cancelledAt: null,
      availableSeats: 10,
    };
    const draft = managementPage(org, ev, []);
    expect(draft).toMatch(/data-event-status="draft"/);
    expect(draft).toContain('data-available-seats="10"');
    expect(draft).toContain('data-event-price-cents="15050"');
    expect(draft).toContain('data-capacity="10"');
    expect(draft).toContain('/publish');
    expect(draft).toContain('/cancel');
    expect(draft.match(/data-event-status=/g)).toHaveLength(1);
    const cancelled = managementPage(org, { ...ev, status: 'cancelled', availableSeats: 0 }, []);
    expect(cancelled).not.toContain('/publish');
    expect(cancelled).not.toContain('/cancel"');
    expect(cancelled).not.toContain('/edit');
  });
});
