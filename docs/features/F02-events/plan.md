# F02 — Event Management · Plano

**Branch:** `feat/F02-events` (worktree própria) · **Wave 1**, em paralelo com F01.

## Dependências que precisam estar mergeadas

- [x] B0 (Sessões 2–4): migrations, `src/shared/**` (incluindo `EventPages`, `html`, `request.auth`) e `tests/helpers/auth.ts`.
- F01 **não** precisa estar mergeada. Use `installFakeAuth` + `fakeGuards` + `createUser`. Não crie outra simulação de auth.

## Etapas

| # | Etapa | Arquivos | Testes criados na etapa |
|---|---|---|---|
| 1 | `computeAvailableSeats` (pura) | `src/modules/events/seats.ts` | `tests/unit/events/seats.test.ts`: F02-AC11 (tabela: ocupadas < lotação, = lotação, > lotação → 0; `cancelled` → 0) |
| 2 | Parsing e validação do formulário (Zod): `startsAt` (ISO ou `datetime-local` em SP), `price` → cents, `capacity` | `src/modules/events/validation.ts` | `tests/unit/events/validation.test.ts`: F02-AC02 (um caso por campo), conversões `150,00` → 15000 |
| 3 | Repositório: `insert`, `findForOwner(tx?, forUpdate)`, `update`, `setStatus` (condicional), `listForOwner`, `listPublic`/`getPublic` com contagem, `countOccupiedSeats`, `lockEventForUpdate/Share` | `src/modules/events/repository.ts` | `tests/integration/events/repository.test.ts`: contagem só de `pending`+`confirmed` com fixtures de `tickets` (F02-AC11) |
| 4 | `EventService` + registro `onEventCancelled` | `src/modules/events/service.ts`, `registry.ts` | `tests/integration/events/service.test.ts`: F02-AC01, AC03, AC05, AC06, AC07, AC08, AC12 (handler que lança → evento continua `published`) |
| 5 | Páginas e `EventPages` (vitrine, detalhe, gestão, formulários, seções de extensão, `renderManagement`) | `src/modules/events/pages.ts` | `tests/unit/events/pages.test.ts`: atributos `data-*`, escape do nome |
| 6 | Rotas: vitrine + escopo `/organizer` com `guards.requireRole('organizer')` | `src/modules/events/routes.ts`, `index.ts` | `tests/integration/events/routes.test.ts` (`installFakeAuth`): F02-AC01…AC10 via `app.inject` |
| 7 | Matriz de autorização gerada a partir das rotas registradas no prefixo `/organizer` (hook `onRoute`) × {visitante, participante, organizador B} | `tests/integration/events/authorization-matrix.test.ts` | F02-AC10 + F01-AC06/07 (com `fakeGuards`): 303/403/404, corpo 404 idêntico ao inexistente, snapshot do banco igual |
| 8 | Concorrência de lotação: reduzir a lotação enquanto 20 inserções de fixture concorrentes rodam via `lockEventForUpdate` | `tests/concurrency/events-capacity.test.ts` | Nunca `occupied > capacity` (preparação para X05) |
| 9 | Registro em `src/app.ts` (uma linha, recebendo `guards`) + gates + PR | `src/app.ts` | `npm run gates` verde |

Nomes de testes começam pelo ID: `it('F02-AC10 organizador B recebe 404 idêntico em todas as rotas de gestão', …)`.

## Integração pós-merge da Wave 1 (coordenador)

- `src/app.ts`: `const events = createEventsModule(deps); events.register(app, { guards: identity.guards });`.
- Executar os itens F02-C13 (X01, X02) do contrato com as guardas **reais**.
- Mantenha os testes com `fakeGuards`. Eles provam o comportamento de F02 isoladamente.

## Critério de conclusão

1. F02-AC01…AC12 com testes nomeados e verdes.
2. `npm run gates` verde.
3. Nenhuma alteração fora de `src/modules/events/**`, `tests/**/events*` e da linha em `src/app.ts`.
4. Nenhuma escrita em `tickets` no código de F02 (`grep -n "UPDATE tickets\|INSERT INTO tickets" src/modules/events` vazio).
5. PR `[F02] Event Management` com evidências, aguardando avaliação.
