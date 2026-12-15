# Concorrência, gateway assíncrono e cancelamento

Este documento cobre os itens 8–10 da Sessão 2 e as decisões obrigatórias:

- **8.** Estratégia transacional contra overselling (R06, R07).
- **9.** Processamento assíncrono do gateway (R06, R08).
- **10.** Respostas tardias × cancelamento (R11).

## 0. Fundamentos

- **Isolamento:** `READ COMMITTED`, o padrão do PostgreSQL, em **todas** as transações. A correção depende disso (§1.3).
- **Ordem global de locks:** `events` → `tickets`. Toda transação que bloqueia as duas tabelas bloqueia o evento primeiro. Linhas de `payment_jobs` são bloqueadas **apenas pelo worker** (com `SKIP LOCKED`), e nenhuma outra transação espera por elas. Por isso não existe ciclo de espera, ou seja, não há deadlock entre compra, cancelamento, worker e check-in.
- **Timeouts defensivos por transação:** `SET LOCAL lock_timeout = '5s'` e `SET LOCAL statement_timeout = '10s'`. Um estouro vira erro 500, que é logado. Nenhum cenário do contrato chega perto desses limites.

| Transação | Lock no evento | Lock no ticket | Tabelas escritas |
|---|---|---|---|
| Compra | `FOR UPDATE` | — (insere) | `tickets`, `payment_jobs` |
| Editar evento | `FOR UPDATE` | — | `events` |
| Cancelar evento | `FOR UPDATE` | implícito (`UPDATE`) | `events`, `tickets` |
| Worker (por job) | `FOR SHARE` | implícito (`UPDATE` condicional) | `tickets`, `payment_jobs` |
| Check-in | `FOR SHARE` | `FOR UPDATE` | `tickets` |

`FOR UPDATE` e `FOR SHARE` são incompatíveis entre si. Por isso o cancelamento é serializado com o worker e com o check-in do mesmo evento, enquanto vários workers e check-ins podem rodar juntos (`FOR SHARE` é compatível com `FOR SHARE`).

---

## 1. Compra atômica sem overselling (R06, R07)

### 1.1 Transação da compra (`PurchaseService.purchase`)

```text
0. Fora da tx: validar buyerEmail e cardNumber (Zod) ............. erro → validation_failed (422 na API)
   gateway.schedule(cardNumber) → { outcome, delayMs, cardLast4 }   (decisão pura; nada persistido ainda)
BEGIN;  -- READ COMMITTED
1. SELECT id, status, capacity, price_cents FROM events WHERE id = $eventId FOR UPDATE;
     0 linhas ou status <> 'published' ................................ ROLLBACK → event_not_available
2. SELECT count(*) FROM tickets WHERE event_id = $eventId AND status IN ('pending','confirmed');
     occupied >= capacity ............................................. ROLLBACK → sold_out
3. INSERT INTO tickets (event_id, code, status, price_cents, channel, buyer_email, buyer_user_id, partner_key_id)
   VALUES ($eventId, $code, 'pending', <events.price_cents lido no passo 1>, …) RETURNING id, code;
     (colisão de code → SAVEPOINT/retry, máx. 5)
4. INSERT INTO payment_jobs (ticket_id, card_last4, outcome, available_at)
   VALUES ($ticketId, $last4, $outcome, now() + make_interval(secs => $delayMs / 1000.0));
COMMIT;
5. Responder { ticketId, code, status: 'pending' }   ← sem esperar o gateway
```

Garantias exigidas pelo roteiro:

| Decisão obrigatória | Onde é atendida |
|---|---|
| Criar o ingresso `pending` e reservar a vaga **antes** de responder | Passos 3 e 5: o commit acontece antes da resposta. Um ingresso `pending` já ocupa vaga, porque entra no `count` do passo 2. |
| Reserva atômica no PostgreSQL | Passos 1–3 na mesma transação, com o lock do evento |
| `priceCents` no instante da compra | Passo 3 copia `events.price_cents`, lido **sob lock** no passo 1. Uma edição de preço concorrente espera o lock, então o preço gravado é o vigente no instante da compra. |
| Ingresso e trabalho de pagamento atômicos | Passos 3 e 4 na mesma transação (outbox). Não existe ingresso sem job, nem job sem ingresso. |
| O mesmo serviço para frontend e API | `PurchaseService.purchase` é o único ponto que executa esta transação (contracts.md §4) |

### 1.2 Por que `SELECT … FOR UPDATE` impede vender a mesma última vaga duas vezes

Cenário: lotação 5, 4 ocupadas, compras T1 e T2 simultâneas.

**Abordagem ingênua (proibida):** ler as vagas → se houver, inserir.

```text
T1: count → 4 (há vaga)
T2: count → 4 (há vaga)      ← T2 não vê o INSERT de T1, que ainda não foi commitado
T1: INSERT, COMMIT           → 5 ocupadas
T2: INSERT, COMMIT           → 6 ocupadas  ✗ overselling
```

**Com o lock da linha do evento:**

```text
T1: SELECT … FOR UPDATE (evento X)  → obtém o lock
T2: SELECT … FOR UPDATE (evento X)  → BLOQUEIA, esperando T1
T1: count → 4; INSERT; COMMIT       → 5 ocupadas; o lock é liberado
T2: obtém o lock; count → 5         ← novo statement = novo snapshot, que enxerga o commit de T1
T2: 5 >= 5 → ROLLBACK → sold_out    ✓
```

- O lock exclusivo na linha de `events` funciona como um **mutex por evento, mantido pelo banco**: as transações de compra do mesmo evento executam a sequência "verificar e inserir" **uma de cada vez**. Eventos diferentes não disputam o mesmo lock.
- A garantia vale entre processos e instâncias, porque o lock está no PostgreSQL e não na memória do Node. Se o processo cair no meio, o banco faz rollback e libera o lock.
- O lock dura somente a transação, que leva poucos milissegundos (nenhuma chamada externa acontece dentro dela). No teste de 30 compras simultâneas, as 30 transações viram uma fila curta.

### 1.3 Armadilhas que esta estratégia evita (e que os revisores devem checar)

1. **`REPEATABLE READ` quebraria a garantia.** Nesse nível o snapshot é fixado no início da transação, e o `count` do passo 2 não enxergaria o ticket de T1, já que a linha do evento em si não foi alterada. Por isso o isolamento **deve** ser `READ COMMITTED`, e o `count` **deve** ser executado *depois* do `FOR UPDATE`, em outro statement.
2. **`INSERT … SELECT … WHERE (SELECT count(*)) < capacity` sem lock** não é atômico: duas transações avaliam o subselect com snapshots que não enxergam uma à outra.
3. **Contador em coluna** (`UPDATE events SET reserved = reserved + 1 WHERE reserved < capacity`) é atômico, mas cria uma segunda fonte de verdade, que precisaria ser decrementada em recusas e cancelamentos e pode divergir. Foi rejeitado (ADR-09). A verdade única é a contagem de `tickets`.
4. **`SERIALIZABLE` com retry** também funcionaria, mas exige um laço de retry em erros `40001` e torna o comportamento sob carga menos previsível. Foi rejeitado em favor do lock explícito, que é mais simples de explicar e testar.

### 1.4 Evidência empírica (Sessão 2, 2026-12-15)

Experimento com `postgres:17-alpine` descartável: 30 transações `psql` disparadas em paralelo, por evento de lotação 5. Cada transação executa: lock (ou não) → `pg_sleep(0.02)` para alargar a janela de corrida → `count` → `INSERT` condicional → `COMMIT`.

| Rodada | Isolamento | Lock no evento | Aceitas | `sold_out` | Tickets no banco |
|---|---|---|---:|---:|---:|
| 1 | READ COMMITTED | `FOR UPDATE` | **5** | 25 | **5** ✓ |
| 2 | READ COMMITTED | `FOR UPDATE` | **5** | 25 | **5** ✓ |
| 3 | READ COMMITTED | nenhum (abordagem ingênua) | 9 | 21 | **9** ✗ |
| 4 | REPEATABLE READ | `FOR UPDATE` | 30 | 0 | **30** ✗ |

As rodadas 3 e 4 confirmam as armadilhas 1 e 2 da §1.3. Este experimento valida a estratégia, mas **não substitui** F03-AC06, que deve exercitar o código real por HTTP.

### 1.5 Outras operações que dependem das vagas

- **Editar a lotação (R03):** a mesma sequência. `FOR UPDATE` no evento → `count` de ocupadas → rejeita se `novaLotação < ocupadas`. Uma compra concorrente não consegue "entrar" entre a verificação e o `UPDATE`.
- **Recusa libera vaga (R08):** a vaga é derivada, não existe contador para decrementar. O ticket que vai para `declined` sai do `count` automaticamente.
- **Cancelamento × compra:** os dois disputam o `FOR UPDATE` do evento. Uma compra commitada antes do cancelamento é alcançada pela cascata. Uma compra que roda depois do cancelamento vê `status = 'cancelled'` → `event_not_available`.

---

## 2. Gateway assíncrono (R06, R08)

### 2.1 Modelo

O "tempo de resposta do gateway" é modelado como **`payment_jobs.available_at`**: o instante em que a resposta chega. O simulador decide `outcome` e `delayMs` no momento da compra, de forma determinística pelo final do cartão e aleatória dentro da faixa de atraso. O job é persistido na transação da compra.

| Final | `outcome` | Atraso (`delayMs`) |
|---|---|---|
| `0001` | approve | 2000–5000 |
| `0002` | decline | 2000–5000 |
| `0003` | approve | 30000–40000 |
| `0004` | decline | 30000–40000 |
| outro | decline | 2000–5000 |

`delayMs = uniforme(faixa) × GATEWAY_DELAY_SCALE`. O padrão é `1`, que respeita o brief. Os testes usam `0.01` (ver testing-strategy.md). O `up` **nunca** define essa variável (RNF08).

Vantagens sobre um `setTimeout` em memória:

- **Sobrevive a reinício** (F03-AC15). Jobs vencidos durante a queda são processados quando o processo volta.
- **Testável sem esperar:** `PaymentWorker.runOnce()` processa os jobs vencidos sob demanda.
- **Um gateway real** entraria pelo mesmo caminho: um webhook chamaria `applyGatewayResult` dentro de uma transação idêntica à do worker.

### 2.2 Loop do worker

O worker roda no mesmo processo do servidor (`WORKER_ENABLED`, padrão `true`) e faz polling a cada `WORKER_POLL_MS`, com padrão de 250 ms. O polling de 250 ms acrescenta no máximo ~0,25 s ao atraso, que continua dentro das faixas.

**Uma transação por job:**

```sql
BEGIN;
-- 1. reivindica um job vencido; outros workers pulam as linhas bloqueadas
SELECT j.id, j.ticket_id, j.outcome, t.event_id
  FROM payment_jobs j JOIN tickets t ON t.id = j.ticket_id
 WHERE j.status = 'queued' AND j.available_at <= now()
 ORDER BY j.available_at
 LIMIT 1
 FOR UPDATE OF j SKIP LOCKED;
-- 2. serializa com o cancelamento do mesmo evento
SELECT status FROM events WHERE id = $event_id FOR SHARE;
-- 3. transição condicional (states.md T1 ou T2)
UPDATE tickets SET status = 'confirmed', status_changed_at = now()
 WHERE id = $ticket_id AND status = 'pending'
   AND EXISTS (SELECT 1 FROM events e WHERE e.id = tickets.event_id AND e.status <> 'cancelled');
--   (decline: … SET status = 'declined' WHERE id = $ticket_id AND status = 'pending')
-- 4. registra o desfecho do job
UPDATE payment_jobs SET status = CASE WHEN $rowCount = 1 THEN 'done' ELSE 'discarded' END,
       processed_at = now(), attempts = attempts + 1
 WHERE id = $job_id;
COMMIT;
```

- O laço repete enquanto houver jobs vencidos, com até `WORKER_BATCH` (padrão 20) por ciclo.
- **Erro inesperado no job:** `ROLLBACK`. Em uma transação separada, o worker grava `attempts + 1`, `last_error` e `available_at = now() + 5s`. O ticket continua `pending` (ocupando vaga) até um processamento bem-sucedido.
- **Shutdown:** `worker.stop()` aguarda o job corrente terminar. O `down` encerra o processo com SIGTERM.

---

## 3. Respostas tardias não sobrescrevem o cancelamento (R11)

### 3.1 Transação do cancelamento (`EventService.cancel` + handler de F03)

```sql
BEGIN;
SELECT * FROM events WHERE id = $1 AND owner_id = $2 FOR UPDATE;        -- R13 + serialização
-- status = 'cancelled' → ROLLBACK, invalid_event_state (irreversível; nunca "re-cancela")
UPDATE events SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = $1;
-- handlers onEventCancelled (F03):
UPDATE tickets SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END,
                   status_changed_at = now()
 WHERE event_id = $1 AND status IN ('pending','confirmed');
COMMIT;
```

A cascata é **síncrona e na mesma transação**. Quando a requisição de cancelamento responde, todos os confirmados já estão `refunded` e todos os pendentes já estão `cancelled`. Isso cumpre com folga o limite de "até 10 segundos" de R11. Se a cascata falhar, nada muda (F02-AC12).

### 3.2 Por que o cancelamento sempre vence

Há duas barreiras independentes, e cada uma sozinha já basta:

1. **Guarda de estado de origem.** Todas as transições do gateway têm `WHERE status = 'pending'`. Depois da cascata, nenhum ticket do evento está `pending`. Os estados `cancelled` e `refunded` são terminais e nenhum `UPDATE` do sistema tem um deles como origem.
2. **Serialização pelo lock do evento.** O worker pega `FOR SHARE` no evento e o cancelamento pega `FOR UPDATE`. As duas transações nunca se intercalam para o mesmo evento.

Linhas do tempo possíveis:

| # | Ordem | Resultado |
|---|---|---|
| a | O cancelamento commita → depois o job do `0003` vence | Worker: evento `cancelled`, `UPDATE … WHERE status='pending'` afeta 0 linhas → job `discarded`. O ticket continua **`cancelled`**. ✓ |
| b | O worker pega `FOR SHARE` primeiro → o cancelamento espera | O worker confirma o ticket e commita. O cancelamento obtém o lock e a cascata transforma `confirmed` em **`refunded`**. ✓ (nunca fica `confirmed` em evento cancelado) |
| c | O cancelamento pega `FOR UPDATE` primeiro → o worker espera | O cancelamento commita (`pending → cancelled`). O worker obtém o lock, vê o evento `cancelled` e o 0 linhas → `discarded`. ✓ |
| d | Recusa tardia (`0004`) após o cancelamento | `WHERE status='pending'` afeta 0 linhas → `discarded`. O ticket continua `cancelled`, e **não** vira `declined`. ✓ |

**Invariante verificável** (consulta usada nos testes F03-AC13, F03-AC14 e E2E-07):

```sql
SELECT count(*) FROM tickets t JOIN events e ON e.id = t.event_id
 WHERE e.status = 'cancelled' AND t.status IN ('pending','confirmed');   -- deve ser sempre 0
```

---

## 4. Check-in atômico (R10, F04-AC08)

```sql
BEGIN;
SELECT * FROM events WHERE id = $eventId AND owner_id = $ownerId FOR SHARE;  -- 0 linhas → not_found (404)
SELECT * FROM tickets WHERE code = $code FOR UPDATE;                          -- serializa check-ins do mesmo código
-- avaliação na ordem exata de R10:
--  1. ticket nulo OU ticket.event_id <> $eventId → 'Ingresso inválido para este evento'
--  2. event.status = 'cancelled'                 → 'Evento cancelado'
--  3. ticket.status <> 'confirmed'               → 'Ingresso não confirmado'
--  4. ticket.checked_in                          → 'Ingresso já utilizado'
--  5. UPDATE tickets SET checked_in = true, checked_in_at = now()
--     WHERE id = $id AND status = 'confirmed' AND checked_in = false  → 'Entrada liberada'
COMMIT;
```

- Dois check-ins simultâneos do mesmo código: o segundo espera o `FOR UPDATE` do ticket e, depois do commit do primeiro, lê `checked_in = true` → `Ingresso já utilizado`.
- Check-in × cancelamento: o `FOR SHARE` do evento conflita com o `FOR UPDATE` do cancelamento, então o check-in vê o evento ou antes ou depois do cancelamento, nunca no meio.
- Precedência (F04-AC07): a ordem acima é a única sequência de `if`s do `CheckinService`, coberta por testes de pares de condições simultâneas.

## 5. Resumo das garantias

| Regra | Mecanismo | Prova automatizada |
|---|---|---|
| R06 | Commit (ticket `pending` + job) antes da resposta, sem I/O externo na transação | F03-AC01 (tempo < 2 s e linhas presentes) |
| R07 | `FOR UPDATE` no evento + `count` em `READ COMMITTED` + insert na mesma tx | F03-AC06 / E2E-10: 30×5 em 2 rodadas, com HTTP real |
| R08 | Transições condicionais T1/T2. Vaga derivada | F03-AC07, F03-AC08 |
| R11 | Cascata síncrona + `WHERE status='pending'` + `FOR SHARE`/`FOR UPDATE` no evento | F03-AC13, F03-AC14, E2E-07, invariante SQL |
| R10 | `FOR SHARE` no evento + `FOR UPDATE` no ticket + ordem fixa | F04-AC01–08 |
