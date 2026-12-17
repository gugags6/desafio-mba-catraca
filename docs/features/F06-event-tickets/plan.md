# F06 — Event Tickets · Plano

**Branch:** `feat/F06-event-tickets` (worktree própria) · **Wave 4**, em paralelo com F07 (PRD §8.2).

```bash
# a partir da raiz do repositório principal, com a main atualizada no commit-base da Wave 4
git worktree add ../catraca-F06 -b feat/F06-event-tickets main
```

## Dependências que precisam estar mergeadas

- [x] F01, F02, F03, F04 e F05 mergeadas na `main` e com avaliação independente aprovada.
- [ ] PRD v1.2 e os artefatos `docs/features/F06-event-tickets/*` na `main` (commit-base da Wave 4).
- F07 **não** é necessária e **não** deve ser trazida para esta branch antes da PR.

## Etapas

| # | Etapa | Arquivos | Testes criados na etapa |
|---|---|---|---|
| 1 | `parseStatusFilter` (função pura) e rótulos de status/canal | `src/modules/event-tickets/filter.ts` | `tests/unit/event-tickets/filter.test.ts`: F06-AC04 (5 status válidos; ausente, vazio, `all`, `xyz` e array → `all`) |
| 2 | `EventTicketsQuery.listForEvent` com filtro de dono na SQL | `src/modules/event-tickets/query.ts` | `tests/integration/event-tickets/query.test.ts`: F06-AC01 (ordem de criação, ambos os canais via fixtures SQL), F06-AC02 (outro evento do mesmo dono não aparece), F06-AC03 (preço histórico após `update` do evento), F06-AC04 (filtro), dono errado → lista vazia |
| 3 | Renderização da seção (marcadores da spec §4, ordem fixa de atributos, escape) | `src/modules/event-tickets/section.ts` | `tests/unit/event-tickets/section.test.ts`: F06-AC08 (`<script>` escapado), F06-AC09 (sem `card_last4`, `buyer_user_id`, `partner_key_id`), estado vazio, ordem dos atributos |
| 4 | Módulo e registro da seção | `src/modules/event-tickets/index.ts`, **1 linha** em `src/app.ts` | `tests/integration/event-tickets/routes.test.ts`: X16 (seção na mesma URL, junto de `data-dashboard` e `data-checkin-form`; 404 de B igual ao de inexistente), F06-AC07 e X18 (B 404 sem códigos, participante 403, visitante login, com e sem `ticketStatus`), F06-AC04 via HTTP |
| 5 | Fluxo real dos dois canais | — | `tests/integration/event-tickets/flow.test.ts`: X17 (compra web e compra via `PurchaseService` com `channel:'partner'`, `worker.runOnce` com `0001`/`0002`, check-in de F04 e cancelamento de F02 refletidos na lista), F06-AC05 (lista × `DashboardService.getMetrics`), F06-AC06 (após cancelamento) |
| 6 | Inspeção automatizada | — | `tests/unit/event-tickets/readonly.test.ts`: F06-AC10 (nenhum `INSERT`/`UPDATE`/`DELETE` nem import de transições em `src/modules/event-tickets`) |
| 7 | Gates, commits e PR | — | `npm run gates` verde |

- Nomes dos testes começam pelo ID: `it('F06-AC03 preço exibido é o histórico após alterar o preço do evento', …)`.
- Helpers de teste novos ficam em `tests/integration/event-tickets/helpers.ts`, **não** em `tests/helpers/` (evita conflito com F07).
- Commits pequenos e frequentes (Conventional Commits com `F06`), para que a sobreposição temporal com F07 seja visível.

## Coordenação com F07 (paralela)

- Arquivo comum: somente `src/app.ts` (uma linha cada). Quem mergear depois traz a `main` para a sua branch com `git merge main`, resolve a linha e roda os gates.
- F06 **não** toca em `src/shared/**`, `src/modules/events/**`, `src/modules/tickets/**`, `src/modules/dashboard/**`, migrations nem `docs/architecture/**`. Precisou? Registre na PR e pare (AGENTS.md §7).

## Critério de conclusão

1. F06-AC01…AC10, X16, X17 e X18 com testes nomeados e verdes.
2. `grep -rnE "INSERT|UPDATE|DELETE" src/modules/event-tickets` vazio.
3. `grep -rnE "events\.price_cents|e\.price_cents" src/modules/event-tickets` vazio.
4. `npm run gates` verde.
5. PR `[F06] Event Tickets` aberta com `base: main`, citando o commit-base da Wave 4, com descrição completa (AGENTS.md §8) e "Aguardando avaliação independente".
