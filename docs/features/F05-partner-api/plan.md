# F05 — Partner API · Plano

**Branch:** `feat/F05-partner-api` (worktree própria) · **Wave 3**, em paralelo com F04.

## Dependências que precisam estar mergeadas

- [ ] F02 e F03 mergeadas e com avaliação independente aprovada.
- F01 e F04 **não** são necessárias.

## Etapas

| # | Etapa | Arquivos | Testes criados na etapa |
|---|---|---|---|
| 1 | `PartnerKeyService` (hash, revogação) | `src/modules/partner-api/keys.ts` | `tests/integration/partner-api/keys.test.ts`: X00a (chave seed ok), errada, vazia e revogada → null; F05-AC12 (só o hash no banco) |
| 2 | DTOs e serializadores (whitelist) | `src/modules/partner-api/dto.ts` | `tests/unit/partner-api/dto.test.ts`: chaves exatas de cada DTO, `startsAt` ISO, `checkedIn` boolean |
| 3 | Plugin encapsulado: hook de auth, parser `*`, error handler do escopo | `src/modules/partner-api/plugin.ts` | `tests/integration/partner-api/auth.test.ts`: F05-AC01 (3 rotas × 3 variantes + revogada); auth antes do corpo |
| 4 | `GET /events` | `src/modules/partner-api/routes.ts` | `tests/integration/partner-api/events.test.ts`: F05-AC02, AC03, X13 (igual à vitrine e a `computeAvailableSeats`) |
| 5 | `POST /events/:eventId/purchases` | `routes.ts` | `tests/integration/partner-api/purchases.test.ts`: F05-AC04, AC05 (todas as variantes), AC06, AC07 (precedências), AC08 |
| 6 | `GET /tickets/:ticketId` | `routes.ts` | `tests/integration/partner-api/tickets.test.ts`: F05-AC09 (canais web e partner, status após o gateway via `runOnce` e após o cancelamento), AC10, X15 |
| 7 | Prova de serviço único | `tests/unit/partner-api/no-domain-sql.test.ts` | F05-AC11: varre `src/modules/partner-api` e falha se encontrar `INSERT INTO tickets`, `FOR UPDATE` ou `count(` em `tickets` |
| 8 | Lotação compartilhada | `tests/concurrency/partner-shared-capacity.test.ts` | X14: lotação 2 (1 web + 1 API → a 3ª de cada canal 409/sold_out). 30 simultâneas mistas (15 web + 15 API), lotação 5 → 5 aceitas no total, 2 rodadas |
| 9 | Registro em `src/app.ts` (uma linha) + gates + PR | `src/app.ts` | `npm run gates` verde |

Nomes começam pelo ID: `it('F05-AC07 corpo inválido em evento inexistente → 422 (corpo vence)', …)`.

## Coordenação com F04 (paralela)

O único arquivo comum é `src/app.ts`, onde entra uma linha por feature. Nada em `events/**` ou `tickets/**` pode mudar. Uma necessidade nesses módulos vira PR de contrato.

## Critério de conclusão

1. F05-AC01…AC12, X13, X14 e X15 com testes nomeados e verdes.
2. `grep -rnE "INSERT INTO tickets|FOR UPDATE" src/modules/partner-api` vazio.
3. Nenhum corpo de erro com chaves além de `error`. O teste de DTO cobre isso.
4. `npm run gates` verde e PR `[F05] Partner API` com evidências.
