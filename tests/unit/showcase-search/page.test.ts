import { describe, expect, it } from 'vitest';
import { showcasePage } from '../../../src/modules/events/pages.ts';
import { SEARCH_MESSAGES } from '../../../src/modules/showcase-search/criteria.ts';
import { searchPage } from '../../../src/modules/showcase-search/page.ts';
import type { PublicEvent } from '../../../src/shared/contracts/events.ts';

const empty = { q: '', from: '', to: '', available: '' };
const E: PublicEvent[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Festa <b>São João</b>',
    venue: 'Arena "Norte"',
    startsAt: new Date('2030-03-10T02:30:00.000Z'),
    priceCents: 15_000,
    availableSeats: 3,
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'Show',
    venue: 'Galpão',
    startsAt: new Date('2030-03-11T15:00:00.000Z'),
    priceCents: 8_000,
    availableSeats: 0,
  },
];
const articles = (page: string) => page.match(/<article[\s\S]*?<\/article>/g) ?? [];

describe('F07 página /search', () => {
  it('F07-AC01 marcadores e cartões idênticos aos da vitrine (mesmos atributos, mesma ordem)', () => {
    const page = searchPage({ auth: null, values: empty, results: E });
    expect(page).toContain('<h1 data-page="search">Buscar eventos</h1>');
    expect(page).toContain('<form method="get" action="/search" data-search-form>');
    expect(page).toContain('<p data-search-count="2">2 eventos encontrados</p>');
    expect(page).not.toContain('data-search-empty');
    expect(page).toContain(
      `<article data-event-id="${E[0]?.id}" data-available-seats="3" data-event-price-cents="15000">`,
    );
    expect(articles(page)).toEqual(articles(showcasePage(null, E)));
    expect(articles(page)[1]).toContain('Esgotado');
  });

  it('F07-AC01 sem resultados: contagem 0 e mensagem de vazio', () => {
    const page = searchPage({ auth: null, values: empty, results: [] });
    expect(page).toContain('<p data-search-count="0">0 eventos encontrados</p>');
    expect(page).toContain('<p data-search-empty>Nenhum evento encontrado.</p>');
    expect(articles(page)).toEqual([]);
  });

  it('F07-AC09 q com <script> é escapado no value do input e no texto', () => {
    const q = '<script>alert(1)</script>"';
    const page = searchPage({
      auth: null,
      values: { ...empty, q },
      results: [],
      errors: { q: SEARCH_MESSAGES.qTooLong },
    });
    expect(page).not.toContain('<script>');
    expect(page).toContain('value="&lt;script&gt;alert(1)&lt;/script&gt;&quot;"');
    // nomes de evento também são escapados
    expect(searchPage({ auth: null, values: empty, results: E })).toContain(
      'Festa &lt;b&gt;São João&lt;/b&gt;',
    );
  });

  it('F07-AC08 estado de erro: um marcador por campo, valores preservados e nenhuma lista', () => {
    const page = searchPage({
      auth: null,
      values: { q: 'abc', from: '2030-02-30', to: 'xyz', available: '1' },
      results: null,
      errors: { from: SEARCH_MESSAGES.invalidDate, to: SEARCH_MESSAGES.invalidDate },
    });
    expect(page).toContain(
      `<p class="field-error" data-search-error="from">${SEARCH_MESSAGES.invalidDate}</p>`,
    );
    expect(page.match(/data-search-error="/g)).toHaveLength(2);
    expect(page).toContain('name="from" value="2030-02-30"');
    expect(page).toContain('name="to" value="xyz"');
    expect(page).toContain('name="q" value="abc"');
    expect(page).toContain('value="1" checked>');
    expect(page).not.toContain('data-search-count');
    expect(articles(page)).toEqual([]);
  });

  it('F07-AC05 checkbox "Somente com vagas" desmarcado sem available=1', () => {
    const page = searchPage({ auth: null, values: { ...empty, available: 'on' }, results: [] });
    expect(page).toContain('name="available" value="1"> Somente com vagas');
  });
});
