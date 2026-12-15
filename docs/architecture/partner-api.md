# Contrato da API de parceiros

**Contrato fixo.** Caminhos, nomes de campos, status HTTP e códigos de erro vêm do brief, via [`diretrizes.md`](../../diretrizes.md) (Sessão 8) e PRD F05. **Nenhum agente pode alterá-los.**

Os itens marcados com ⚠️ são detalhes que o roteiro não fixa. Eles têm uma decisão provisória, registrada em [decisions.md](decisions.md), e precisam ser conferidos contra o brief original (PRD P01).

## 1. Regras gerais

| Item | Valor |
|---|---|
| Base | `http://localhost:${PORT}` (padrão `PORT=3000`) |
| Autenticação | Header `X-Api-Key: <chave>` em **todas** as rotas |
| Formato | `Content-Type: application/json; charset=utf-8` nas respostas |
| Datas | ISO 8601 UTC, ex.: `"2027-03-10T23:00:00.000Z"` |
| Dinheiro | `priceCents`, inteiro em centavos |
| IDs | UUID em texto |

### Erros fixos

| Situação | Status | Corpo exato |
|---|---|---|
| Chave ausente, vazia, inválida ou revogada | **401** | `{"error":"unauthorized"}` |
| Corpo inválido na compra | **422** | `{"error":"invalid_request"}` |
| Evento inexistente, `draft` ou cancelado | **404** | `{"error":"event_not_available"}` |
| Sem vagas | **409** | `{"error":"sold_out"}` |
| Ingresso inexistente | **404** | `{"error":"ticket_not_found"}` |

O corpo de erro tem **apenas** a chave `error`, sem mensagens extras.

### Ordem de avaliação (implementação)

1. **`onRequest` hook (autenticação):** roda **antes** do parse do corpo. Uma requisição sem chave e com JSON malformado → 401, e não 422.
2. **Parse e validação do corpo (Zod):** ⚠️ JSON malformado, `Content-Type` ausente ou errado, ou campos ausentes → 422 `invalid_request`. O error handler do Fastify é sobrescrito no escopo `/api/partner`, porque o padrão do Fastify seria 400 ou 415.
3. **Disponibilidade do evento:** `eventId` malformado (não UUID), inexistente, `draft` ou `cancelled` → 404 `event_not_available`.
4. **Vagas:** 409 `sold_out`.
5. **Sucesso:** 202.

Qualquer erro inesperado → 500 `{"error":"internal_error"}`. Esse status não faz parte do contrato do brief, e os testes garantem que nenhum cenário do contrato produz 500.

## 2. `GET /api/partner/events`

Lista os eventos `published` (logo, não cancelados), ordenados por `startsAt` ascendente.

| Campo | Tipo | Origem |
|---|---|---|
| `id` | string (UUID) | `events.id` |
| `name` | string | `events.name` |
| `startsAt` | string (ISO 8601) | `events.starts_at` |
| `priceCents` | integer | `events.price_cents` (preço **vigente**) |
| `availableSeats` | integer ≥ 0 | `computeAvailableSeats` (R05), a mesma fonte da vitrine e do painel |

⚠️ **Envelope (A08):** array JSON na raiz. ⚠️ **Esgotados (A07):** são incluídos com `availableSeats: 0`.

```http
GET /api/partner/events HTTP/1.1
X-Api-Key: <chave-seed>
```
```http
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8

[
  {
    "id": "0d6b8f9e-5b55-4b51-9a0e-1c6f2f0b7a11",
    "name": "Show de Lançamento",
    "startsAt": "2027-03-10T23:00:00.000Z",
    "priceCents": 15000,
    "availableSeats": 42
  }
]
```

## 3. `POST /api/partner/events/{eventId}/purchases`

Compra **um** ingresso. Chama `PurchaseService.purchase({ channel: 'partner', … })`, o **mesmo** serviço da vitrine. A resposta sai sem esperar o gateway.

Corpo:

| Campo | Tipo | Validação |
|---|---|---|
| `buyerEmail` | string | E-mail válido (`z.email()`), até 254 caracteres |
| `cardNumber` | string | `^[0-9]{16}$`, exatamente 16 dígitos. ⚠️ Espaços, hífens ou tipo `number` → 422 (A12) |

Campos extras no corpo são ignorados.

```http
POST /api/partner/events/0d6b8f9e-5b55-4b51-9a0e-1c6f2f0b7a11/purchases HTTP/1.1
X-Api-Key: <chave-seed>
Content-Type: application/json

{"buyerEmail":"cliente@example.com","cardNumber":"4111111111110001"}
```
```http
HTTP/1.1 202 Accepted
Content-Type: application/json; charset=utf-8

{"ticketId":"9a3e2c1d-8f7b-4e6a-b5c4-d3e2f1a0b9c8","code":"CAT-7KQ2-M9XD","status":"pending"}
```

Exemplos de erro:

```http
# cartão com 15 dígitos
HTTP/1.1 422 Unprocessable Entity
{"error":"invalid_request"}

# evento em draft
HTTP/1.1 404 Not Found
{"error":"event_not_available"}

# lotação esgotada
HTTP/1.1 409 Conflict
{"error":"sold_out"}
```

## 4. `GET /api/partner/tickets/{ticketId}`

Consulta um ingresso de **qualquer canal** (web ou partner), de qualquer evento.

| Campo | Tipo |
|---|---|
| `ticketId` | string (UUID) |
| `code` | string |
| `eventId` | string (UUID) |
| `status` | `"pending"` \| `"confirmed"` \| `"declined"` \| `"cancelled"` \| `"refunded"` |
| `checkedIn` | boolean |

```http
GET /api/partner/tickets/9a3e2c1d-8f7b-4e6a-b5c4-d3e2f1a0b9c8 HTTP/1.1
X-Api-Key: <chave-seed>
```
```http
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8

{"ticketId":"9a3e2c1d-8f7b-4e6a-b5c4-d3e2f1a0b9c8","code":"CAT-7KQ2-M9XD","eventId":"0d6b8f9e-5b55-4b51-9a0e-1c6f2f0b7a11","status":"confirmed","checkedIn":false}
```

`ticketId` inexistente ou malformado → `404 {"error":"ticket_not_found"}`.

⚠️ **A13:** a API permite que qualquer parceiro consulte ingressos de outros canais e parceiros. Isso segue o texto "consulta ingresso de qualquer canal" e não restringe por parceiro.

## 5. Mapeamento domínio → HTTP (módulo `partner-api`)

| `DomainError.code` | HTTP | Corpo |
|---|---|---|
| `validation_failed` | 422 | `{"error":"invalid_request"}` |
| `event_not_available` | 404 | `{"error":"event_not_available"}` |
| `sold_out` | 409 | `{"error":"sold_out"}` |
| `TicketService.getById` → `null` | 404 | `{"error":"ticket_not_found"}` |
| chave inválida (hook) | 401 | `{"error":"unauthorized"}` |

A validação do corpo acontece na rota (Zod), produzindo 422 antes de chamar o serviço. O serviço revalida (defesa em profundidade) com as mesmas regras, importadas de `shared/contracts`.

## 6. Exemplos com curl (para o README)

```bash
KEY=<chave-seed>; BASE=http://localhost:3000
curl -s -H "X-Api-Key: $KEY" $BASE/api/partner/events
curl -s -X POST -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
     -d '{"buyerEmail":"cliente@example.com","cardNumber":"4111111111110001"}' \
     $BASE/api/partner/events/<eventId>/purchases
curl -s -H "X-Api-Key: $KEY" $BASE/api/partner/tickets/<ticketId>
```
