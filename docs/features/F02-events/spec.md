# F02 — Event Management · Spec

| Campo | Valor |
|---|---|
| PRD | §6 F02 (F02-AC01…AC12) · cross-feature X01, X02, X04, X05, X07, X09, X10, X13 |
| Wave | 1, em paralelo com F01 (consome o **contrato** de F01, não a implementação) |
| Módulo | `src/modules/events/**` (posse exclusiva) |
| Arquitetura | [contracts.md §3](../../architecture/contracts.md), [states.md §1](../../architecture/states.md), [web-routes.md](../../architecture/web-routes.md), [security.md §1](../../architecture/security.md), [concurrency-and-gateway.md §1.5 e §3.1](../../architecture/concurrency-and-gateway.md) |

## 1. Objetivo e limites

O objetivo é permitir que o organizador crie e conduza o ciclo de vida dos **seus** eventos, e mostrar ao público, na vitrine, só os eventos publicados e não cancelados.

| Inclui | Não inclui |
|---|---|
| Criar (nasce `draft`), editar, publicar e cancelar evento (irreversível) | Compra, ingressos, "Meus ingressos" (F03) |
| Listagem do organizador (só eventos próprios) | Cascata dos ingressos no cancelamento. F03 registra o handler; F02 só o executa. |
| Página de gestão com URL própria e áreas de extensão (P-F02-4) | Painel e check-in (F04, via `addManagementSection`) |
| Vitrine pública: `/` e `/events/:id` | Formulário de compra (F03, via `addPublicDetailSection`) |
| `computeAvailableSeats` e `SeatQueries` (fonte única de R05) | Excluir evento, despublicar (A05), regra de evento já iniciado (A06) |
| Registro `onEventCancelled` e execução transacional dos handlers | API de parceiros (F05 consome `listPublic` e `computeAvailableSeats`) |

## 2. Regras de negócio relacionadas

| Regra | Implementação em F02 |
|---|---|
| R01 | Obrigatórios: `name`, `venue`, `startsAt`, `capacity` (inteiro ≥ 1), `price` (> 0). `startsAt > clock.now()` na criação e em **toda** edição. |
| R02 | Nasce `draft`. `listPublic` e `getPublic` retornam só `status = 'published'`. `draft` e `cancelled` → 404 na vitrine. |
| R03 | Edição com `capacity < ocupadas` → `capacity_below_occupied`, sob `FOR UPDATE`. A edição altera `events.price_cents` e **nunca** `tickets.price_cents`. |
| R04 | `GET /organizer/events/:id` é a página de gestão do evento. |
| R05 | `computeAvailableSeats(capacity, occupied, status)` = `status === 'cancelled' ? 0 : max(0, capacity − occupied)`, com `occupied` = `pending + confirmed`. |
| R11 | `cancelled` é terminal. Nenhuma operação sai dele. A cascata (F03) roda dentro da transação do cancelamento. |
| R13 | Toda consulta de gestão usa `WHERE id = $1 AND owner_id = $2`. Evento alheio → `not_found` → 404 genérico. |

## 3. Dependências e contratos consumidos

| De | Item | Observação |
|---|---|---|
| F01 (contrato) | `AuthGuards.requireRole('organizer')`, `request.auth: AuthContext \| null`, `OrganizerContext` | Na Wave 1, os testes usam `tests/helpers/auth.ts` (`installFakeAuth`, `fakeGuards`, `createUser`). Após o merge, as guardas reais são usadas (X01, X02). |
| B0 | Tabelas `events` e `tickets` (leitura de `tickets` para R03 e R05), `Db.withTransaction` (`READ COMMITTED`) | — |
| B0 | `html`, `layout`, `notFoundPage`, `sendPage`, `DomainError` | — |
| B0 | Tipos `EventService`, `SeatQueries`, `EventCancellationRegistry`, `EventPages`, `EventRecord`, `PublicEvent`, `EventInput` | `src/shared/contracts/events.ts` |

## 4. Interfaces e dados fornecidos

```ts
// src/modules/events/index.ts
export function createEventsModule(deps: { db: Db; clock?: Clock }): {
  service: EventService;                    // P-F02-1
  seats: SeatQueries;                       // P-F02-2
  computeAvailableSeats: ComputeAvailableSeats; // P-F02-2 (função pura, também exportada no topo do módulo)
  registry: EventCancellationRegistry;      // P-F02-3
  pages: EventPages;                        // P-F02-4
  register(app: FastifyInstance, deps: { guards: AuthGuards }): void; // rotas da vitrine e de /organizer
};
export { computeAvailableSeats };
```

**Rotas** (web-routes.md):

| Rota | Acesso | Sucesso | Erros |
|---|---|---|---|
| GET `/` | público | 200. Cada evento em `<article data-event-id="…" data-available-seats="N">` com nome, data, local, preço e vagas | — |
| GET `/events/:id` | público | 200, `data-event-id`, `data-available-seats`, seções públicas registradas | 404 genérico (inexistente, `draft`, `cancelled`, id não UUID) |
| GET `/organizer/events` | organizador | 200, lista própria `data-event-id`, `data-event-status` | — |
| GET `/organizer/events/new` | organizador | 200, formulário | — |
| POST `/organizer/events` | organizador | `303 /organizer/events/:id` | 422 + `data-field-error="<campo>"` |
| GET `/organizer/events/:id` | organizador dono | 200. Gestão com `data-event-status`, `data-available-seats`, `data-event-price-cents`, `data-capacity` e as seções de gestão | 404 genérico |
| GET `/organizer/events/:id/edit` | dono | 200 (formulário preenchido) | 404 · 409 se cancelado |
| POST `/organizer/events/:id` | dono | `303 /organizer/events/:id` | 422 (validação ou `capacity_below_occupied`, campo `capacity`) · 404 · 409 se cancelado |
| POST `/organizer/events/:id/publish` | dono | `303` para a gestão | 404 · 409 se não for `draft` |
| POST `/organizer/events/:id/cancel` | dono | `303` para a gestão | 404 · 409 se já cancelado |

**Campos do formulário** (`application/x-www-form-urlencoded`):

| Campo | Formato aceito | Conversão |
|---|---|---|
| `name`, `venue` | Texto com trim, 1–120 e 1–200 caracteres | — |
| `startsAt` | ISO 8601 com `Z` ou offset (`2027-03-10T23:00:00.000Z`), **ou** `datetime-local` `YYYY-MM-DDTHH:MM`, interpretado em `America/Sao_Paulo` (−03:00) | `Date` |
| `capacity` | Inteiro decimal `^[0-9]+$`, 1–100000 | `number` |
| `price` | Reais `^[0-9]+([.,][0-9]{1,2})?$`, ex.: `150`, `150.5`, `150,00` | `priceCents` inteiro > 0, até 10⁹ |

**Exibição:** data em `pt-BR`, fuso `America/Sao_Paulo`. Preço com `Intl.NumberFormat('pt-BR', {style:'currency', currency:'BRL'})`.

## 5. Decisões técnicas

| Decisão | Detalhe |
|---|---|
| Escopo `/organizer` com hook | `app.register(scope => { scope.addHook('preHandler', guards.requireRole('organizer')); … }, { prefix: '/organizer' })`. **Nenhuma** rota de gestão fora desse escopo. |
| Filtro de dono na SQL | `getForOwner`, `update`, `publish`, `cancel` e `renderManagement` fazem `SELECT … WHERE id=$1 AND owner_id=$2` (com `FOR UPDATE` quando mutam). 0 linhas → `DomainError('not_found')`. |
| ID inválido | `:id` que não é UUID (`uuidSchema`) → `not_found` antes da SQL (evita o 500 do erro `22P02`). |
| `update` | Transação: `FOR UPDATE` com dono → se `cancelled`, `invalid_event_state` → valida input (R01) → `countOccupiedSeats(tx)` → `capacity < occupied` → `capacity_below_occupied` → `UPDATE`. |
| `publish` | Transação: `FOR UPDATE` com dono → exige `draft` → `status='published'`, `published_at=now()`. Não revalida `startsAt` (A06). |
| `cancel` | Transação: `FOR UPDATE` com dono → se `cancelled`, `invalid_event_state` → `UPDATE status='cancelled', cancelled_at=now()` → executa os handlers registrados, **em ordem, no mesmo `tx`**. Um handler que lança erro desfaz tudo. |
| `listPublic` e `getPublic` | Uma consulta com `LEFT JOIN (SELECT event_id, count(*) … WHERE status IN ('pending','confirmed') GROUP BY event_id)` + `computeAvailableSeats`. Ordem: `starts_at ASC`. |
| Mapeamento erro → HTTP (web) | `validation_failed` e `capacity_below_occupied` → 422 · `not_found` → 404 `notFoundPage()` · `invalid_event_state` → 409 com mensagem · `forbidden` → 403 |
| Mensagens | "A data de início deve estar no futuro." · "A lotação não pode ser menor que as vagas já ocupadas (N)." · "Evento cancelado não pode ser alterado." · "Somente rascunhos podem ser publicados." |
| `EventPages` | `renderManagement` reaplica o filtro de dono. `addPublicDetailSection` e `addManagementSection` guardam renderizadores e os executam em ordem. Cada seção recebe `{ event, request }` e retorna `SafeHtml`. |

## 6. Casos de erro e estados de borda

| Caso | Resultado |
|---|---|
| `startsAt` = agora, ou alguns segundos no passado | 422 (`startsAt` não é > now) |
| `capacity` `1.5`, `0`, `-1`, `abc`, vazio | 422 campo `capacity` |
| `price` `0`, `0,00`, `-5`, `1.999`, vazio | 422 campo `price` |
| Reduzir a lotação para exatamente o número de ocupadas | Aceito |
| Reduzir a lotação abaixo das ocupadas com compras concorrentes | Serializado pelo `FOR UPDATE`. Nunca `occupied > capacity` (X05). |
| Publicar um evento já publicado | 409. Publicar evento cancelado → 409. |
| Cancelar `draft` | Permitido (D04) |
| Editar evento publicado | Permitido (D06), com R01 e R03 |
| Evento publicado cujo início já passou | Continua na vitrine e vendável (A06, sem regra) |
| Organizador B em `/organizer/events/<id de A>` (GET e todo POST) | 404 byte a byte igual ao de um UUID inexistente. Banco inalterado. |
| `declined`, `cancelled` e `refunded` | Não contam como ocupadas |

## 7. Segurança e consistência

- Gestão protegida por hook de escopo **e** filtro de dono na SQL (security.md, defesa em 3 camadas).
- O 404 de evento alheio usa `notFoundPage()` sem nenhum dado. Os testes comparam o corpo com o de um UUID inexistente.
- Todo dado de usuário (nome, local) passa por `html` (escape).
- Só R05 em `computeAvailableSeats`. Nenhum outro módulo reimplementa a fórmula.
- Transações em `READ COMMITTED` com ordem de lock `events → tickets` (F02 só bloqueia `events`).
- F02 nunca escreve em `tickets`.
