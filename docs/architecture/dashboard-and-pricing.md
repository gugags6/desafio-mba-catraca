# Painel (R12) e preço histórico (R03)

## 1. Preço histórico

| Onde | Coluna | Semântica |
|---|---|---|
| `events.price_cents` | Preço **vigente** | Pode ser editado pelo organizador. Vale somente para compras futuras. |
| `tickets.price_cents` | Preço **histórico** | Copiado do evento **sob lock** na transação da compra (concurrency-and-gateway.md §1.1). **Nenhum `UPDATE` do sistema altera esta coluna.** |

- O contrato `TicketTransitions` (contracts.md) não tem operação que altere `price_cents`, e a revisão de PR rejeita qualquer `UPDATE tickets SET … price_cents`.
- Uma edição de preço concorrente com uma compra é serializada pelo `FOR UPDATE` do evento. A compra grava o preço vigente no instante do seu lock.
- A receita **nunca** usa `events.price_cents`.

## 2. Métricas do painel

`DashboardService.getMetrics(ctx, eventId)`:

1. `getForOwner(ctx, eventId)`: prova a posse e obtém `capacity` e `status`. Se não é o dono → `not_found` (404).
2. **Uma única consulta agregada.** Por ser um único statement, todas as métricas vêm do **mesmo snapshot** e são coerentes entre si, mesmo com compras ou com o worker rodando em paralelo:

```sql
SELECT
  count(*) FILTER (WHERE status = 'confirmed')                     AS confirmed,
  count(*) FILTER (WHERE status = 'pending')                       AS pending,
  count(*) FILTER (WHERE status = 'confirmed' AND checked_in)      AS check_ins,
  count(*) FILTER (WHERE status IN ('pending','confirmed'))        AS occupied,
  COALESCE(sum(price_cents) FILTER (WHERE status = 'confirmed'),0) AS revenue_cents,
  count(*) FILTER (WHERE status = 'refunded')                      AS refunded
FROM tickets
WHERE event_id = $1;
```

3. `availableSeats = computeAvailableSeats(capacity, occupied, status)`: a mesma função da vitrine e da API (X13).

| Métrica (R12) | Definição | Observações |
|---|---|---|
| Confirmados | `status = 'confirmed'` | Inclui os que fizeram check-in. Check-in não é status. |
| Pendentes | `status = 'pending'` | |
| Check-ins | `status = 'confirmed' AND checked_in` | Um ingresso `refunded` que tinha check-in **não** conta (definição literal: "confirmed que já passaram pelo check-in") |
| Vagas disponíveis | `capacity − occupied`; 0 se cancelado | Fonte única R05 |
| Receita | `Σ price_cents` dos `confirmed` | Preço histórico. `refunded` não conta. |
| Estornados | `status = 'refunded'` | |

Os dois canais (`web` e `partner`) entram nas contagens sem filtro de `channel` (X12, E2E-12).

### Exemplo de verificação (F04-AC09 e AC10)

| Ingresso | Canal | `price_cents` | Status | `checked_in` |
|---|---|---:|---|:-:|
| t1 | web | 10000 | confirmed | ✓ |
| t2 | partner | 15000 | confirmed | |
| t3 | web | 15000 | pending | |
| t4 | partner | 15000 | declined | |

Evento: lotação 10, preço vigente 20000.

| Métrica | Antes do cancelamento | Após o cancelamento |
|---|---:|---:|
| confirmed | 2 | 0 |
| pending | 1 | 0 |
| checkIns | 1 | 0 |
| availableSeats | 7 | 0 |
| revenueCents | **25000** (≠ 2 × 20000) | 0 |
| refunded | 0 | 2 |

## 3. Exibição

- A receita é exibida como `R$ 250,00`, formatada com `Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })`. O valor bruto fica em `data-value` (web-routes.md §2).
- O painel é recalculado a cada carregamento da página de gestão. Atualização em tempo real está fora de escopo.
