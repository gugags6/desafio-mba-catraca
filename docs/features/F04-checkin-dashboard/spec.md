# F04 — Check-in & Dashboard · Spec

| Campo | Valor |
|---|---|
| PRD | §6 F04 (F04-AC01…AC12) · cross-feature X08, X09, X10, X11, X12 |
| Wave | 3, em paralelo com F05 |
| Módulos | `src/modules/checkin/**`, `src/modules/dashboard/**` (posse exclusiva) |
| Arquitetura | [concurrency-and-gateway.md §4](../../architecture/concurrency-and-gateway.md), [dashboard-and-pricing.md](../../architecture/dashboard-and-pricing.md), [contracts.md §6](../../architecture/contracts.md), [web-routes.md §2](../../architecture/web-routes.md) |

## 1. Objetivo e limites

O objetivo é controlar a entrada no evento pelo código do ingresso, com **ordem e mensagens exatas** (R10), e exibir métricas confiáveis do evento (R12) na página de gestão.

| Inclui | Não inclui |
|---|---|
| `CheckinService.checkIn` atômico | Leitura de QR code, check-in offline, desfazer check-in |
| `DashboardService.getMetrics` com as definições de R12 | Atualização em tempo real do painel (o painel é recalculado a cada carregamento) |
| Seções "Painel" e "Check-in" na página de gestão (via `EventPages.addManagementSection`) | Alterar estados de ingresso além de `checked_in` (o resto é F03) |
| `POST /organizer/events/:id/checkin` | API de parceiros (F05) |

## 2. Regras de negócio relacionadas

| Regra | Implementação |
|---|---|
| R10 | Avaliação **nesta ordem**, com o evento bloqueado (`FOR SHARE`) e o ingresso bloqueado (`FOR UPDATE`): 1. código inexistente ou de outro evento → `Ingresso inválido para este evento` · 2. evento `cancelled` → `Evento cancelado` · 3. status ≠ `confirmed` → `Ingresso não confirmado` · 4. `checked_in` → `Ingresso já utilizado` · 5. T5 → `Entrada liberada`. Os textos vêm de `CHECKIN_MESSAGES` (B0), **nunca** digitados de novo. |
| R12 | Uma consulta agregada (dashboard-and-pricing.md §2): confirmados (inclui os com check-in), pendentes, check-ins (`confirmed AND checked_in`), vagas (`computeAvailableSeats`), receita (Σ `price_cents` dos `confirmed`), estornados. Ambos os canais. |
| R05 | Vagas via `computeAvailableSeats` de F02. Nenhuma fórmula própria. |
| R04 | Painel e check-in vivem na página de gestão do evento (`/organizer/events/:id`). |
| R13 | `getForOwner` (filtro de dono na SQL) **antes** de qualquer consulta por código. Evento alheio → 404 genérico. B não descobre se um código existe. |

## 3. Dependências e contratos consumidos

| De | Item |
|---|---|
| F01 | `guards.requireRole('organizer')`, `request.auth` |
| F02 | `service.getForOwner`, `seats.lockEventForShare` (com filtro de dono, ver §5), `computeAvailableSeats`, `pages.addManagementSection`, `pages.renderManagement` |
| F03 | `TicketService.findByCode(tx, code, {forUpdate:true})`, `TicketTransitions.markCheckedIn(tx, id)` (T5), modelo `TicketRecord` |
| B0 | `CHECKIN_MESSAGES`, `CheckinService`, `DashboardService`, `DashboardMetrics`, `html`, `Db.withTransaction` |

## 4. Interfaces e dados fornecidos

```ts
// src/modules/checkin/index.ts
export function createCheckinModule(deps: { db: Db; events: EventsModule; tickets: TicketsModule }): {
  service: CheckinService;                                   // P-F04-1
  register(app: FastifyInstance, deps: { guards: AuthGuards }): void; // POST /organizer/events/:id/checkin + seção
};
// src/modules/dashboard/index.ts
export function createDashboardModule(deps: { db: Db; events: EventsModule }): {
  service: DashboardService;                                 // P-F04-2
  register(): void;                                          // registra a seção "Painel" (P-F04-3)
};
```

**Rota:**

| Rota | Acesso | Resposta |
|---|---|---|
| POST `/organizer/events/:id/checkin` (form: `code`) | escopo `/organizer` + dono | **200** para os 5 resultados de negócio: re-renderiza a gestão via `pages.renderManagement` com `<p data-checkin-result="<outcome>">MENSAGEM EXATA</p>`. **404** genérico para evento alheio ou inexistente. `code` vazio → `invalid` (mensagem 1). |

`outcome` ∈ `invalid | cancelled | notConfirmed | alreadyUsed | ok`.

**Marcadores HTML (contrato com os avaliadores):**

```html
<dl data-dashboard>
  <dd data-metric="confirmed">2</dd> <dd data-metric="pending">1</dd> <dd data-metric="checkIns">1</dd>
  <dd data-metric="availableSeats">7</dd> <dd data-metric="revenueCents" data-value="25000">R$ 250,00</dd>
  <dd data-metric="refunded">0</dd>
</dl>
<form method="post" action="/organizer/events/<id>/checkin" data-checkin-form><input name="code"></form>
<p data-checkin-result="ok">Entrada liberada</p>
```

## 5. Decisões técnicas

| Decisão | Detalhe |
|---|---|
| Transação do check-in | `withTransaction`: `SELECT … FROM events WHERE id=$1 AND owner_id=$2 FOR SHARE` (0 linhas → `not_found`) → `findByCode(tx, normalizado, {forUpdate:true})` → ordem R10 → `markCheckedIn` (T5). |
| Normalização do código | `trim()` + `toUpperCase()` (A11) |
| Lock do evento com dono | `lockEventForShare` de F02 não filtra por dono. F04 consulta com o filtro de dono na mesma instrução (`… AND owner_id = $2 FOR SHARE`) usando o próprio repositório. Isso é leitura de `events`, permitida. Alternativa: `getForOwner` + `lockEventForShare` na mesma transação. |
| T5 retornando `false` | Só por corrida inesperada. Tratado como `alreadyUsed` (defensivo, states.md §4). |
| Painel | Um único `SELECT` com `FILTER` (mesmo snapshot) + `computeAvailableSeats`. `revenueCents` = `COALESCE(sum(price_cents) FILTER (WHERE status='confirmed'), 0)`. |
| Exibição da receita | `Intl.NumberFormat('pt-BR', {style:'currency', currency:'BRL'})`, com o valor bruto em `data-value`. |
| Ordem das seções | Painel e depois check-in (ordem de registro em `main.ts` / `app.ts`). |

## 6. Casos de erro e estados de borda

| Caso | Resultado |
|---|---|
| Código de outro evento (mesmo de outro evento do mesmo organizador) | `Ingresso inválido para este evento` |
| Código de outro evento **cancelado**, testado num evento ativo | Mensagem 1 (precedência) |
| Evento cancelado com ingresso `refunded` que já tinha check-in | `Evento cancelado` (2 vence 4) |
| Evento cancelado com ingresso `cancelled` (era pendente) | `Evento cancelado` |
| Ingresso `pending` ou `declined` em evento ativo | `Ingresso não confirmado` |
| 10 check-ins simultâneos do mesmo código `confirmed` | 1 × `Entrada liberada`, 9 × `Ingresso já utilizado` |
| Código com minúsculas ou espaços nas pontas | Normalizado |
| Organizador B faz check-in no evento de A com um código válido de A | 404 genérico. `checked_in` inalterado. |
| Painel após o cancelamento | confirmados 0, pendentes 0, check-ins 0, vagas 0, receita 0, estornados = antigos confirmados |
| Preço do evento alterado depois das vendas | A receita não muda (preço histórico) |
| Ingressos do canal `partner` | Contam igual aos do canal web. Check-in funciona igual. |

## 7. Segurança e consistência

- Os textos de R10 só vêm de `CHECKIN_MESSAGES`. Um teste compara byte a byte.
- A posse do evento é provada antes de olhar o código, o que evita oráculo de códigos entre organizadores.
- Ordem de locks: `events` (`FOR SHARE`) → `tickets` (`FOR UPDATE`). O cancelamento (`FOR UPDATE` no evento) é serializado com o check-in.
- F04 escreve apenas `checked_in` e `checked_in_at`, via T5. Nunca altera status nem `price_cents`.
- O painel usa somente `tickets.price_cents`. Nunca `events.price_cents`.
