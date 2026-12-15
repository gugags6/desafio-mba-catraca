# F03 — Purchase & Ticket Lifecycle · Spec

| Campo | Valor |
|---|---|
| PRD | §6 F03 (F03-AC01…AC17) · cross-feature X03, X04, X05, X06, X07 (e base de X11, X12, X14, X15) |
| Wave | 2 (sozinha) |
| Módulos | `src/modules/tickets/**`, `src/modules/payments/**` (posse exclusiva) + linhas de composição em `src/main.ts` e `src/app.ts` |
| Arquitetura | [concurrency-and-gateway.md](../../architecture/concurrency-and-gateway.md) (**leitura obrigatória**), [states.md](../../architecture/states.md), [contracts.md §4–5](../../architecture/contracts.md), [data-model.md](../../architecture/data-model.md) |

## 1. Objetivo e limites

O objetivo é vender **exatamente um ingresso por compra**, sem jamais ultrapassar a lotação, responder sem esperar o gateway e manter o ciclo de vida do ingresso consistente diante de pagamentos assíncronos e cancelamentos.

| Inclui | Não inclui |
|---|---|
| `PurchaseService.purchase` para os canais `web` e `partner` (**único** caminho de compra) | Rotas `/api/partner/*` (F05) |
| Reserva atômica (`FOR UPDATE`), ingresso `pending`, `price_cents` histórico, código único | Check-in e painel (F04) |
| Job de pagamento na mesma transação (outbox) | Gateway real, estorno financeiro real |
| Gateway simulado + `PaymentWorker` (polling com `SKIP LOCKED`) | Compra de N ingressos, cancelamento ou transferência pelo participante |
| Transições condicionais T1–T5 (`TicketTransitions`) | Rate limiting |
| Handler `onEventCancelled`: `confirmed → refunded`, `pending → cancelled` | |
| Formulário de compra no detalhe do evento (seção pública) e `POST /events/:id/purchase` | |
| "Meus ingressos" (`GET /my-tickets`) | |

## 2. Regras de negócio relacionadas

| Regra | Implementação |
|---|---|
| R03 | `tickets.price_cents` ← `events.price_cents` lido **sob `FOR UPDATE`**. Nunca é atualizado. |
| R05 | Ocupam vaga: `pending` e `confirmed`. Contagem via `seats.countOccupiedSeats(tx)` de F02. |
| R06 | Uma compra cria um ingresso `pending` e o commit acontece antes da resposta. Nenhum I/O externo dentro da transação. |
| R07 | `READ COMMITTED` + `lockEventForUpdate` + `count` em outro statement + `INSERT`, na mesma transação. **Nunca `REPEATABLE READ`.** |
| R08 | T1 `pending → confirmed` (evento não cancelado), T2 `pending → declined`. A vaga é liberada por derivação. |
| R09 | `code` `CAT-XXXX-XXXX` com `UNIQUE`. "Meus ingressos" mostra evento, status e código. |
| R11 | A cascata roda na transação do cancelamento. O worker usa `FOR SHARE` no evento e `WHERE status='pending'`. Respostas tardias → job `discarded`. |
| R12 | Fornece o `price_cents` histórico e os status que F04 agrega. |

## 3. Dependências e contratos consumidos

| De | Item |
|---|---|
| F01 | `guards.requireRole('participant')`, `request.auth` (`ParticipantContext`), página de login para o redirecionamento do visitante |
| F02 | `service.getPublic`, `seats.lockEventForUpdate`, `seats.lockEventForShare`, `seats.countOccupiedSeats`, `computeAvailableSeats`, `registry.onEventCancelled`, `pages.addPublicDetailSection`, `pages.renderPublicDetail` |
| B0 | Tabelas `tickets` e `payment_jobs`, `Db.withTransaction`, `buyerEmailSchema`, `cardNumberSchema`, `uuidSchema`, `DomainError`, `html`, `config.GATEWAY_DELAY_SCALE`, `WORKER_ENABLED`, `WORKER_POLL_MS` |

## 4. Interfaces e dados fornecidos

```ts
// src/modules/tickets/index.ts
export function createTicketsModule(deps: {
  db: Db; clock?: Clock; events: ReturnType<typeof createEventsModule>; gateway: PaymentGateway;
}): {
  purchase: PurchaseService;         // P-F03-1
  tickets: TicketService;            // P-F03-2
  transitions: TicketTransitions;    // P-F03-3 (o cancelEventTickets já fica registrado em events.registry)
  register(app: FastifyInstance, deps: { guards: AuthGuards }): void;  // POST /events/:id/purchase, GET /my-tickets
};
// src/modules/payments/index.ts
export function createGatewaySimulator(opts: { delayScale: number; random?: () => number }): PaymentGateway;
export function createPaymentWorker(deps: {
  db: Db; transitions: TicketTransitions; seats: SeatQueries; pollMs: number; batch?: number; log?: FastifyBaseLogger;
}): PaymentWorker;  // P-F03-5
```

**`PurchaseService.purchase(req)`** (concurrency-and-gateway.md §1.1):

1. Fora da transação, valida `buyerEmail` e `cardNumber`, e `eventId` como UUID (o inválido vira `event_not_available`). Erro de validação → `DomainError('validation_failed')`.
2. Ainda fora da transação: `gateway.schedule(cardNumber)` → `{outcome, delayMs, cardLast4}`.
3. Dentro da transação:
   - `lockEventForUpdate`; inexistente ou `status ≠ published` → `event_not_available`;
   - `countOccupiedSeats(tx)`; se ≥ `capacity` → `sold_out`;
   - `INSERT tickets` (`pending`, `price_cents` do evento bloqueado, canal e comprador);
   - `INSERT payment_jobs` (`available_at = now() + delayMs`).
4. Commit e retorno de `{ ticketId, code, status: 'pending' }`.

**Gateway simulado (`schedule`):**

| Final | `outcome` | `delayMs` (× `GATEWAY_DELAY_SCALE`) |
|---|---|---|
| `0001` | approve | uniforme [2000, 5000] |
| `0002` | decline | uniforme [2000, 5000] |
| `0003` | approve | uniforme [30000, 40000] |
| `0004` | decline | uniforme [30000, 40000] |
| outro | decline | uniforme [2000, 5000] |

**Rotas web:**

| Rota | Acesso | Sucesso | Erros |
|---|---|---|---|
| POST `/events/:id/purchase` (form: `buyerEmail`, `cardNumber`) | `requireRole('participant')` | `303 /my-tickets?highlight=<ticketId>` | visitante `303 /login?next=%2Fevents%2F<id>` · organizador `403` · validação `422` · indisponível `404` (genérico) · esgotado `409`. Os erros 422 e 409 re-renderizam o detalhe com `<p data-purchase-error="validation_failed\|sold_out">` |
| GET `/my-tickets` | `requireRole('participant')` | 200. Uma linha por ingresso `<tr data-ticket-id data-ticket-code data-ticket-status data-checked-in>` com nome e data do evento. Mostra "Compra recebida! Pagamento em processamento." quando `highlight` aponta para um ingresso próprio. | visitante `303` · organizador `403` |

**Seção pública no detalhe** (`addPublicDetailSection`):

| Quem acessa | O que aparece |
|---|---|
| Participante | Formulário com `buyerEmail` pré-preenchido (e-mail da conta) e `cardNumber` |
| Visitante | Link "Entre para comprar" → `/login?next=/events/:id` |
| Organizador | "Organizadores não compram ingressos." |

## 5. Decisões técnicas

| Decisão | Detalhe |
|---|---|
| Ordem de erros | `validation_failed` → `event_not_available` → `sold_out` (igual à API, PRD F05-AC07) |
| Código do ingresso | `CAT-` + 4 + `-` + 4 caracteres Crockford (`crypto.randomInt`). Colisão `23505` em `tickets_code_key` → `SAVEPOINT`/`ROLLBACK TO`, até 5 tentativas. |
| Canal `web` | `buyer_user_id = ctx.userId`. `buyer_email` vem do formulário, validado. "Meus ingressos" filtra por `buyer_user_id` (A09). |
| Canal `partner` | `partner_key_id` obrigatório (FK). `buyer_user_id = NULL`. |
| Worker | Uma transação por job: `SELECT … FOR UPDATE OF j SKIP LOCKED` → `lockEventForShare` → `applyGatewayResult` → `payment_jobs.status = done \| discarded`. Erro → `ROLLBACK`, depois `attempts+1`, `last_error` e `available_at = now()+5s` em outra transação. |
| Ciclo de vida do worker | `main.ts`: `if (config.WORKER_ENABLED) worker.start()`. No `shutdown`, `await worker.stop()` antes de `db.close()`. Nos testes, `WORKER_ENABLED=false` + `runOnce()`. |
| Cascata | `transitions.cancelEventTickets(tx, eventId)`, um `UPDATE … CASE` (states.md T3/T4), registrado com `events.registry.onEventCancelled` na criação do módulo. |
| Resposta tardia | Nunca lança erro. `rowCount = 0` → `discarded` e log `info` "resposta tardia descartada". |
| Erros web | 422 e 409 via `events.pages.renderPublicDetail(…, {statusCode, notice})`. 404 → `notFoundPage()`. |
| Logs | `cardNumber` nunca é logado (redact). Só `card_last4` é persistido. |

## 6. Casos de erro e estados de borda

| Caso | Resultado |
|---|---|
| Cartão com 15 ou 17 dígitos, letras, espaços, vazio · e-mail inválido | `validation_failed`, **nenhuma** linha em `tickets` ou `payment_jobs` |
| Evento `draft`, `cancelled`, inexistente, id não UUID | `event_not_available` (web 404) |
| Compra válida com corpo inválido em evento inexistente | `validation_failed` vence |
| Última vaga disputada por N compras simultâneas | Exatamente uma é aceita. As demais → `sold_out`. |
| Lotação 1 com 1 `pending` | `sold_out`. Depois do `declined` → nova compra aceita. |
| Resposta do gateway após o cancelamento (`0003`, `0004`) | O ingresso continua `cancelled`, e o job vira `discarded` |
| Worker aprova e o cancelamento chega em seguida | `confirmed → refunded` (nunca `confirmed` em evento cancelado) |
| Aplicação reiniciada com jobs vencidos | Processados no primeiro ciclo após o `start()` |
| Mesmo participante compra N vezes | Permitido. Cada compra é um ingresso. |
| `highlight` de ingresso de outro participante | Ignorado (nada exibido) |
| Preço alterado entre compras | Cada ingresso guarda o seu preço |

## 7. Segurança e consistência

- **Invariantes** (verificados por testes e pelo avaliador):
  - `pending + confirmed ≤ capacity` sempre;
  - nenhum ingresso `pending` ou `confirmed` em evento `cancelled` (`invariant_r11` = 0);
  - `price_cents` imutável.
- Toda transição é um `UPDATE` condicional com o estado de origem no `WHERE`. Não existe `setStatus`.
- Ordem de locks: `events` → `tickets`. Nenhuma chamada de rede ou espera dentro de transação.
- O número do cartão não é persistido nem logado.
- "Meus ingressos" mostra só os ingressos do próprio usuário. A web não tem rota de ingresso por ID.
- A vitrine e a API usam o mesmo `PurchaseService`. F05 não pode ter SQL de compra (F05-AC11).
