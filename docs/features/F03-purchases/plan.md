# F03 — Purchase & Ticket Lifecycle · Plano

**Branch:** `feat/F03-purchases` · **Wave 2** (sozinha).

## Dependências que precisam estar mergeadas

- [ ] F01 mergeada **e** com avaliação independente aprovada (PRD §8).
- [ ] F02 mergeada **e** com avaliação independente aprovada.
- [x] B0.

## Etapas

| # | Etapa | Arquivos | Testes criados na etapa |
|---|---|---|---|
| 1 | Gateway simulado (função pura, `random` injetável) | `src/modules/payments/gateway-simulator.ts` | `tests/unit/payments/gateway.test.ts`: F03-AC07 (tabela de finais × resultado × faixa; escala 1 e 0.01; `cardLast4`) |
| 2 | Gerador de código | `src/modules/tickets/code.ts` | `tests/unit/tickets/code.test.ts`: formato `^CAT-[0-9A-HJKMNP-TV-Z]{4}-[…]{4}$`, alfabeto sem ambíguos |
| 3 | Repositório de tickets e jobs + `TicketTransitions` (T1–T5, SQL de states.md §4) | `src/modules/tickets/repository.ts`, `transitions.ts` | `tests/integration/tickets/transitions.test.ts`: F03-AC16 (toda transição fora da matriz → `false` e status intacto) |
| 4 | `PurchaseService` (tx de concurrency §1.1, retry de código com SAVEPOINT) | `src/modules/tickets/purchase.ts` | `tests/integration/tickets/purchase.test.ts`: F03-AC01 (linhas existem no retorno), AC02, AC03, AC04, AC05, AC09, AC10 |
| 5 | Handler de cancelamento registrado em `events.registry` | `src/modules/tickets/index.ts` | `tests/integration/tickets/cancellation.test.ts`: F03-AC12, X07 (cascata + rollback se falhar) |
| 6 | `PaymentWorker` (`runOnce`, `start`/`stop`, retry de erro) | `src/modules/payments/worker.ts`, `index.ts` | `tests/integration/payments/worker.test.ts`: F03-AC07 (status final por final), AC08 (recusa libera vaga), AC13 (`0003`/`0004` após o cancelamento → `discarded`, status intacto), AC15 (job persistido e processado por um worker novo) |
| 7 | Rotas web: seção de compra, `POST /events/:id/purchase`, `/my-tickets` | `src/modules/tickets/routes.ts`, `pages.ts` | `tests/integration/tickets/routes.test.ts`: F03-AC01 (< 2 s), AC11, AC17, X03, X04, X06 |
| 8 | Composição: `main.ts` (worker start/stop), `app.ts` (register) | `src/main.ts`, `src/app.ts` | `health.test.ts` verde |
| 9 | **Concorrência R07** com o servidor real (`listen({port:0})`) + `fetch` | `tests/concurrency/purchase-capacity.test.ts` | F03-AC06: 30 × lotação 5 → 5/25, ≥ 2 rodadas com eventos novos; teste "sentinela" ingênuo detecta overselling; X05 (lotação × compras) |
| 10 | **Corrida cancelamento × worker** | `tests/concurrency/cancel-vs-worker.test.ts` | F03-AC14: 20 repetições de `Promise.all([cancel, runOnce])` → invariante 0 |
| 11 | Gates + PR | — | `npm run gates` verde. Colar no PR a saída dos testes de concorrência. |

Nomes começam pelo ID: `it('F03-AC06 rodada 1: 30 compras simultâneas, lotação 5 → 5 aceitas e 25 sold_out', …)`.

## Arquivos fora dos módulos (permitidos, uma linha cada)

- `src/app.ts`: `const tickets = createTicketsModule({ …, events, gateway }); tickets.register(app, { guards: identity.guards });`
- `src/main.ts`: criar o worker, `start()` condicionado a `WORKER_ENABLED`, `stop()` no shutdown.

## Critério de conclusão

1. F03-AC01…AC17, X03, X04, X05, X06 e X07 com testes nomeados e verdes.
2. Os testes de concorrência passam em 3 execuções seguidas de `npm run gates`. Cole as 3 saídas no PR.
3. `grep -rn "REPEATABLE READ\|SERIALIZABLE\|setStatus" src/modules/tickets src/modules/payments` vazio.
4. `grep -rn "price_cents *=" src/modules/tickets | grep -i update` vazio (preço histórico imutável).
5. PR `[F03] Purchase & Ticket Lifecycle` com evidências, aguardando avaliação.
