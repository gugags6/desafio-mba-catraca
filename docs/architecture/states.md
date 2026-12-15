# Estados do evento e do ingresso

Fonte: PRD §3.2 e §3.3. Este documento fixa **como** cada transição é garantida no banco.

## 1. Evento

```text
            publish                 cancel
  draft ───────────────► published ─────────► cancelled (terminal)
    │                                             ▲
    └──────────────────── cancel ─────────────────┘
```

| De | Para | Operação | Guarda (SQL, na tx com `events` bloqueado `FOR UPDATE`) | Erro de domínio se a guarda falhar |
|---|---|---|---|---|
| draft | published | `EventService.publish` | `status = 'draft'` | `InvalidEventState` |
| draft | cancelled | `EventService.cancel` | `status = 'draft'` | — |
| published | cancelled | `EventService.cancel` | `status = 'published'` → executa os handlers `onEventCancelled` | — |
| cancelled | * | qualquer | proibido | `InvalidEventState` |
| draft, published | (mesmo) | `EventService.update` | `status <> 'cancelled'`, `starts_at > now()` (novo valor), `capacity >= occupiedSeats` | `ValidationFailed` / `CapacityBelowOccupied` / `InvalidEventState` |

- **Visível e vendável (R02):** `status = 'published'`. O estado `cancelled` é distinto de `published`, então "publicado e não cancelado" se reduz a `status = 'published'`.
- **Vagas disponíveis (R05):** `status = 'cancelled' ? 0 : max(0, capacity − count(tickets WHERE status IN ('pending','confirmed')))`.
- Evento em `draft` tem vagas calculadas com a mesma fórmula, mas não é exposto ao público.
- Editar um evento publicado é permitido (PRD F02, decisão D06 em decisions.md). A edição respeita R01 (início no futuro) e R03 (lotação ≥ vagas ocupadas).

## 2. Ingresso

```text
                 gateway aprova                   evento cancelado
   ┌──────────► confirmed ─────────────────────────────► refunded (terminal)
   │  (evento não cancelado)    (checkedIn pode virar true; é preservado)
pending
   │ gateway recusa
   ├──────────► declined (terminal)
   │ evento cancelado
   └──────────► cancelled (terminal)
```

| Status | Ocupa vaga | Terminal | Conta no painel como |
|---|:-:|:-:|---|
| `pending` | ✅ | ❌ | Pendentes |
| `confirmed` | ✅ | ❌ | Confirmados (+ Check-ins se `checked_in`) + Receita |
| `declined` | ❌ | ✅ | — |
| `cancelled` | ❌ | ✅ | — |
| `refunded` | ❌ | ✅ | Estornados |

## 3. Matriz de transições permitidas

Linhas = estado atual, colunas = novo estado. ✅ = permitido pelo gatilho indicado. Todas as outras combinações são **proibidas**.

| De \ Para | pending | confirmed | declined | cancelled | refunded |
|---|:-:|:-:|:-:|:-:|:-:|
| **(novo)** | ✅ compra | ❌ | ❌ | ❌ | ❌ |
| **pending** | — | ✅ gateway aprova¹ | ✅ gateway recusa² | ✅ cancelamento do evento | ❌ |
| **confirmed** | ❌ | — | ❌ | ❌ | ✅ cancelamento do evento |
| **declined** | ❌ | ❌ | — | ❌ | ❌ |
| **cancelled** | ❌ | ❌ | ❌ | — | ❌ |
| **refunded** | ❌ | ❌ | ❌ | ❌ | — |

¹ Somente se o evento **não** está `cancelled`.
² Somente se o ticket ainda está `pending`. Se o evento já foi cancelado, o ticket não está mais `pending` (a cascata é síncrona), então a recusa também é descartada.

Transição ortogonal: `checked_in false → true`, somente com `status = 'confirmed'`, evento não cancelado e `checked_in = false`. Nunca volta para `false`.

## 4. Como cada transição é aplicada (SQL canônico)

Toda transição é um `UPDATE` **condicional** que inclui o estado de origem no `WHERE`. O número de linhas afetadas (`rowCount`) diz se a transição aconteceu. Nenhum código faz "ler o status, decidir em JS e gravar sem condição".

```sql
-- T1  gateway aprova (dentro da tx do worker; o evento já está bloqueado FOR SHARE)
UPDATE tickets t SET status = 'confirmed', status_changed_at = now()
 WHERE t.id = $1 AND t.status = 'pending'
   AND EXISTS (SELECT 1 FROM events e WHERE e.id = t.event_id AND e.status <> 'cancelled');

-- T2  gateway recusa
UPDATE tickets SET status = 'declined', status_changed_at = now()
 WHERE id = $1 AND status = 'pending';

-- T3/T4  cascata do cancelamento (dentro da tx do cancelamento; o evento está bloqueado FOR UPDATE)
UPDATE tickets SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END,
                   status_changed_at = now()
 WHERE event_id = $1 AND status IN ('pending','confirmed');

-- T5  check-in (dentro da tx do check-in; o ticket está bloqueado FOR UPDATE)
UPDATE tickets SET checked_in = true, checked_in_at = now()
 WHERE id = $1 AND status = 'confirmed' AND checked_in = false;
```

- `rowCount = 0` em T1/T2 → o job vai para `discarded` (resposta tardia, R11).
- `rowCount = 0` em T5 não ocorre no fluxo normal, porque a validação R10 é feita com o ticket bloqueado. Se ocorrer, é tratado como `Ingresso já utilizado` (defensivo).
- O tipo `TicketTransition` em [contracts.md](contracts.md) enumera exatamente T1–T5. Não existe método genérico `setStatus`.
