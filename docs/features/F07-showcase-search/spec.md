# F07 — Showcase Search · Spec

| Campo | Valor |
|---|---|
| PRD | §6 F07 (F07-AC01…AC11) · cross-feature X19 |
| Wave | 4, em paralelo com F06 (PRD §8.2) |
| Módulos | `src/modules/showcase-search/**` (posse exclusiva) · testes em `tests/{unit,integration}/showcase-search/**` · **1 linha** em `src/shared/http/html.ts` (exceção autorizada, PRD §8.2 regra 6) |
| Arquitetura | [web-routes.md §1](../../architecture/web-routes.md), [contracts.md §3](../../architecture/contracts.md) (`EventService.listPublic`, `PublicEvent`), [decisions.md](../../architecture/decisions.md) (A16, fuso) |

## 1. Objetivo e limites

O objetivo é permitir que qualquer pessoa encontre eventos da vitrine por texto, período e disponibilidade, **reaproveitando** as regras de visibilidade (R02) e de vagas (R05) que F02 já aplica em `listPublic()`.

| Inclui | Não inclui |
|---|---|
| `GET /search` público, com formulário GET e resultados | Alterar `/` ou `/events/:id` (são de F02) |
| `parseSearchCriteria` e `filterEvents`, funções puras | SQL própria, índice de texto, nova migration |
| Busca sem diferença de caixa e acento, em nome e local | Busca por preço, ordenação configurável, paginação |
| Filtro por data local (`America/Sao_Paulo`) com limites inclusivos | Filtros na API de parceiros (contrato fixo) |
| Filtro "somente com vagas" | Qualquer escrita |
| Link "Buscar" no menu | Mudar outros itens do menu |

## 2. Regras de negócio relacionadas

| Regra | Implementação |
|---|---|
| R02 | A fonte é `EventService.listPublic()`, que já devolve só `published` (cancelado é outro status). F07 **não** consulta o banco. |
| R05 | `availableSeats` vem pronto de `listPublic()` (calculado por `computeAvailableSeats` de F02). F07 só compara `availableSeats > 0`. |
| A16 | Datas de filtro são datas locais de `America/Sao_Paulo`. |

## 3. Dependências e contratos consumidos

| De | Item |
|---|---|
| F02 | `events.service.listPublic(): Promise<PublicEvent[]>` (`P-F02-1`), ordenado por `startsAt`, `id`. `PublicEvent = { id, name, venue, startsAt, priceCents, availableSeats }`. |
| B0 | `layout`, `html`, `sendPage`, `SafeHtml` de `src/shared/http/html.ts`; `request.auth` (preenchido pelo hook de F01, opcional) para o menu. |

F07 **não** importa `identity`, `tickets`, `checkin`, `dashboard`, `partner-api` nem arquivos internos de `events` (`validation.ts`, `pages.ts`).

## 4. Interfaces e dados fornecidos

```ts
// src/modules/showcase-search/index.ts
export interface SearchCriteria {
  q: string;                 // normalizado: sem acentos, minúsculo, sem espaços nas pontas ('' = sem filtro)
  from: string | null;       // 'AAAA-MM-DD' (data local), inclusivo
  to: string | null;         // 'AAAA-MM-DD' (data local), inclusivo
  onlyAvailable: boolean;    // true somente com available=1
}
export type SearchField = 'q' | 'from' | 'to';
export type ParseResult =
  | { ok: true; criteria: SearchCriteria }
  | { ok: false; errors: Partial<Record<SearchField, string>> };

export function parseSearchCriteria(query: unknown): ParseResult;                       // P-F07-1
export function filterEvents(events: PublicEvent[], criteria: SearchCriteria): PublicEvent[]; // P-F07-1

export interface ShowcaseSearchModule { register(app: FastifyInstance): void }           // P-F07-2
export function createShowcaseSearchModule(deps: { events: EventsModule }): ShowcaseSearchModule;
```

**Registro em `src/app.ts`** (única linha fora do módulo, depois de `partnerApi.register(app)`):

```ts
createShowcaseSearchModule({ events }).register(app); // F07 — GET /search
```

**Menu** (`src/shared/http/html.ts`, a única alteração fora do módulo além de `app.ts`), logo depois do link "Vitrine":

```ts
    <a href="/search">Buscar</a>
```

**Rota:**

| Método | Caminho | Acesso | Resposta |
|---|---|:-:|---|
| GET | `/search?q=&from=&to=&available=1` | 🌐 | **200** com resultados; **422** com erros por campo e sem resultados |

**Marcadores HTML (contrato com os avaliadores):**

```html
<h1 data-page="search">Buscar eventos</h1>
<form method="get" action="/search" data-search-form>
  <input name="q" value="<q original, escapado>"> <input type="date" name="from" value="…"> <input type="date" name="to" value="…">
  <label><input type="checkbox" name="available" value="1" checked> Somente com vagas</label>
  <button type="submit">Buscar</button>
</form>
<!-- 422: um por campo inválido, e nenhum <article> -->
<p data-search-error="from">Informe uma data válida (AAAA-MM-DD).</p>
<!-- 200 -->
<p data-search-count="2">2 eventos encontrados</p>
<article data-event-id="<uuid>" data-available-seats="3" data-event-price-cents="15000">
  <h2><a href="/events/<uuid>">Nome</a></h2> <p>data · local</p> <p>preço · vagas ou "Esgotado"</p>
</article>
<!-- 200 sem resultados -->
<p data-search-count="0">0 eventos encontrados</p> <p data-search-empty>Nenhum evento encontrado.</p>
```

Os atributos de `<article>` são **os mesmos da vitrine** (`data-event-id`, `data-available-seats`, `data-event-price-cents`), na mesma ordem.

**Mensagens de validação (A10, não fixadas pelo brief):**

| Campo | Situação | Mensagem |
|---|---|---|
| `from` / `to` | Fora de `AAAA-MM-DD` ou data inexistente (ex.: `2030-02-30`) | "Informe uma data válida (AAAA-MM-DD)." |
| `to` | `from` e `to` válidos com `from > to` | "A data final deve ser igual ou posterior à inicial." |
| `q` | Mais de 100 caracteres depois do `trim` | "A busca deve ter no máximo 100 caracteres." |

## 5. Decisões técnicas

| Decisão | Detalhe |
|---|---|
| Normalização de texto | `s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()`, aplicada a `q`, `name` e `venue`. Correspondência por substring (`includes`). |
| Data local do evento | `new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(startsAt)` → `AAAA-MM-DD`, comparado como string com `from`/`to`. |
| Validação de data | Regex `^\d{4}-\d{2}-\d{2}$` **e** ida-e-volta por `Date.UTC` (rejeita `2030-02-30`). |
| `available` | Somente o valor exato `1` liga o filtro. Qualquer outro valor (ou ausência) desliga, sem erro. |
| Parâmetros desconhecidos ou repetidos | Ignorados (repetido → primeiro valor; array em `q` → tratado como string do primeiro). |
| Vazio | `q=''`, `from=''`, `to=''` = sem filtro. `GET /search` sem parâmetros = vitrine completa. |
| Ordem | A de `listPublic()` (`startsAt`, `id`), preservada por `filter`. |
| Composição | Filtros combinados com E lógico. |
| Formatação | Data e preço formatados no próprio módulo com `Intl` (pt-BR, `America/Sao_Paulo`, BRL). |
| Estado de erro | 422 re-renderiza o formulário com os valores **originais** (escapados) e as mensagens. Não chama `listPublic()`. |

## 6. Casos de erro e estados de borda

| Caso | Resultado |
|---|---|
| Evento às 23:30 de D em São Paulo (02:30 UTC de D+1) | Entra em `from=D&to=D`; não entra em `from=D+1` |
| `q` = nome de evento `draft` ou `cancelled` | Nenhum resultado desse evento (R02) |
| Evento esgotado só por `pending` | Fora de `available=1` (R05) |
| Recusa do gateway libera a vaga | Evento volta a `available=1` |
| Evento cancelado depois de aparecer | Some de `/search` |
| `q` com `<script>` | Exibido escapado no `value` do input e no texto |
| `from=2030-3-1`, `from=abc`, `from=2030-02-30` | 422, `data-search-error="from"` |
| `from=2030-03-12&to=2030-03-11` | 422, `data-search-error="to"` |
| `q` com 101 caracteres | 422, `data-search-error="q"` |
| Vários campos inválidos | 422 com um marcador por campo |

## 7. Segurança e consistência

- Página pública: nenhuma informação além do que a vitrine já mostra.
- Tudo passa pelo `html` de B0. O `value` dos inputs também é escapado.
- Sem acesso ao banco no módulo: a consistência com a vitrine, a API e o painel vem de usar a mesma fonte (`listPublic` + `computeAvailableSeats` de F02).
- `q` limitado a 100 caracteres para evitar processamento desnecessário.

## 8. Rastreabilidade PRD → spec

| Critério | Onde a spec trata |
|---|---|
| F07-AC01 | §5 (vazio = vitrine completa; ordem), §4 (rota pública) |
| F07-AC02 | §2 (R02), §6 |
| F07-AC03 | §5 (normalização de texto) |
| F07-AC04 | §2 (A16), §5 (data local), §6 (23:30 de D) |
| F07-AC05 | §2 (R05), §5 (`available`), §6 (pendente e recusa) |
| F07-AC06 | §2 (R05), §7 (mesma fonte) |
| F07-AC07 | §5 (composição) |
| F07-AC08 | §4 (mensagens), §5 (validação, estado de erro), §6 |
| F07-AC09 | §6, §7 (escape) |
| F07-AC10 | §1, §3, §7 (sem banco) |
| F07-AC11 | §4 (menu) |
| X19 | §2, §3 (`listPublic`), §6 (cancelado some; esgotado; recusa) |
