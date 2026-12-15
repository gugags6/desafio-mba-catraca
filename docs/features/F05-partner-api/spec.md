# F05 — Partner API · Spec

| Campo | Valor |
|---|---|
| PRD | §6 F05 (F05-AC01…AC12) · cross-feature X00a (chave seed), X13, X14, X15 |
| Wave | 3, em paralelo com F04 |
| Módulo | `src/modules/partner-api/**` (posse exclusiva) |
| Arquitetura | [partner-api.md](../../architecture/partner-api.md) (**contrato fixo, leitura obrigatória**), [contracts.md §7](../../architecture/contracts.md), [security.md §4](../../architecture/security.md) |

## 1. Objetivo e limites

O objetivo é expor a parceiros as **três rotas fixas do brief**, com autenticação por `X-Api-Key`, usando **as mesmas regras de domínio da vitrine**.

| Inclui | Não inclui |
|---|---|
| `GET /api/partner/events` | Cadastro, rotação ou revogação de chaves por interface (a chave vem da seed) |
| `POST /api/partner/events/{eventId}/purchases` | Rate limiting, paginação, webhooks, versionamento |
| `GET /api/partner/tickets/{ticketId}` | Qualquer regra de lotação, preço ou estado (tudo vem de F02 e F03) |
| `PartnerKeyService` (SHA-256 da chave, revogação) | Restringir a consulta de ingresso ao parceiro comprador (A13: o brief diz "qualquer canal") |
| Mapeamento exato de erros do domínio para HTTP | Novos campos, status ou códigos de erro |

## 2. Regras de negócio relacionadas

| Regra | Como F05 a respeita |
|---|---|
| R02 | A listagem usa `EventService.listPublic()` (só `published`). A compra em `draft`, `cancelled` ou inexistente → 404 `event_not_available`. |
| R05 | `availableSeats` = `PublicEvent.availableSeats`, calculado por `computeAvailableSeats` de F02 |
| R06, R07 | A compra chama `PurchaseService.purchase({channel:'partner', …})`. Reserva atômica, ingresso `pending` e resposta imediata 202. |
| R09 | `code` único devolvido no 202 e na consulta |
| R11 | A consulta reflete `cancelled` e `refunded` após o cancelamento. Nada em F05 altera status. |
| Contrato fixo | Caminhos, campos, status HTTP e códigos de erro exatamente como em partner-api.md |

## 3. Dependências e contratos consumidos

| De | Item |
|---|---|
| F02 | `EventService.listPublic()` (`PublicEvent` com `availableSeats`) |
| F03 | `PurchaseService.purchase` (canal `partner`), `TicketService.getById` |
| B0 | Tabela `partner_api_keys`, `hashApiKey`, `partnerPurchaseBodySchema`, `uuidSchema`, `PARTNER_ERRORS`, DTOs de `src/shared/contracts/partner.ts`, chave seed `PARTNER_API_KEY_SEED` |

F05 **não** consome F01 (sem sessões) nem F04.

## 4. Interfaces e dados fornecidos

```ts
// src/modules/partner-api/index.ts
export function createPartnerApiModule(deps: {
  db: Db; events: EventsModule; tickets: TicketsModule;
}): {
  keys: PartnerKeyService;                 // authenticate(rawKey) → { partnerKeyId } | null
  register(app: FastifyInstance): void;    // plugin encapsulado com prefix '/api/partner' (P-F05-1)
};
```

| Rota | Sucesso | Erros (corpo exato) |
|---|---|---|
| `GET /api/partner/events` | `200` — array JSON na raiz (A08): `[{ "id", "name", "startsAt", "priceCents", "availableSeats" }]`, somente essas 5 chaves, ordenado por `startsAt`. Inclui esgotados com `availableSeats: 0` (A07). | 401 |
| `POST /api/partner/events/{eventId}/purchases` | `202` `{"ticketId":"…","code":"…","status":"pending"}`, somente essas 3 chaves | 401 · 422 `{"error":"invalid_request"}` · 404 `{"error":"event_not_available"}` · 409 `{"error":"sold_out"}` |
| `GET /api/partner/tickets/{ticketId}` | `200` `{"ticketId","code","eventId","status","checkedIn"}`, somente essas 5 chaves | 401 · 404 `{"error":"ticket_not_found"}` |

Qualquer chave ausente, vazia, inválida ou revogada → `401 {"error":"unauthorized"}`, **em todas as rotas**.

## 5. Decisões técnicas

| Decisão | Detalhe |
|---|---|
| Encapsulamento | `app.register(plugin, { prefix: '/api/partner' })`. Hooks, parsers e error handler valem **só** dentro do escopo, sem afetar as rotas web. |
| Autenticação primeiro | Hook `onRequest` no escopo, que roda **antes** do parse do corpo. Sem chave e com JSON malformado → 401. `request.partnerKeyId` fica disponível para o handler (decoração local do plugin). |
| Corpo | `removeAllContentTypeParsers()` + `addContentTypeParser('*', {parseAs:'string'})` no escopo. O handler exige `Content-Type: application/json`, faz `JSON.parse` em `try` e valida com `partnerPurchaseBodySchema`. Qualquer falha → 422 (A14). Isso evita os 400 e 415 padrão do Fastify. |
| Ordem na compra | auth (401) → corpo (422) → `eventId` UUID? senão 404 → `purchase()`, que traz `event_not_available` (404) ou `sold_out` (409) → 202 |
| `ticketId` | Não UUID ou inexistente → 404 `ticket_not_found` |
| Serialização | DTOs montados explicitamente (whitelist de campos). `startsAt` com `toISOString()`. `checkedIn` boolean. |
| Error handler do escopo | `DomainError` mapeado pela tabela de partner-api.md §5. Qualquer outro erro → 500 `{"error":"internal_error"}` com log, mas nenhum cenário do contrato pode produzi-lo. |
| Sem SQL de compra | O módulo não contém `INSERT INTO tickets`, `FOR UPDATE` nem contagem de vagas. Só a consulta de `partner_api_keys` (F05-AC11). |
| Chave | `authenticate` → `SELECT id FROM partner_api_keys WHERE key_hash = $1 AND revoked_at IS NULL` |
| Logs | O header `x-api-key` e o `cardNumber` passam pelo redact (já em `buildApp`) |

## 6. Casos de erro e estados de borda

| Caso | Resposta |
|---|---|
| Sem `X-Api-Key`, `X-Api-Key: ""`, chave errada, chave revogada | 401 em qualquer rota (inclusive em `eventId` ou `ticketId` inválidos) |
| `cardNumber` com 15 ou 17 dígitos, `"4111 1111…"`, número JSON, ausente | 422 |
| `buyerEmail` inválido ou ausente · corpo `{}` · JSON malformado · `Content-Type: text/plain` · sem corpo | 422 |
| Corpo inválido **e** evento inexistente | 422 (corpo vence) |
| Corpo válido e evento esgotado **e** cancelado | 404 (evento vence vaga) |
| `eventId` não UUID com corpo válido | 404 `event_not_available` |
| Campos extras no corpo | Ignorados |
| Ingresso comprado pela vitrine | Consultável (qualquer canal) |
| Compras simultâneas web + API no mesmo evento | Compartilham a lotação (mesmo serviço e lock) |

## 7. Segurança e consistência

- Somente o hash SHA-256 da chave é persistido. A comparação é feita por lookup do hash (security.md §4).
- O corpo de erro tem **apenas** a chave `error`, sem mensagens, stack ou detalhes de validação.
- Nenhuma regra de domínio é duplicada: lotação, estado, preço e código vêm de F02 e F03 (F05-AC11).
- A API não expõe dados do comprador (e-mail) nem do cartão.
