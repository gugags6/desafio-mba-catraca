# F07 — Showcase Search · Plano

**Branch:** `feat/F07-showcase-search` (worktree própria) · **Wave 4**, em paralelo com F06 (PRD §8.2).

```bash
# a partir da raiz do repositório principal, com a main atualizada no commit-base da Wave 4
git worktree add ../catraca-F07 -b feat/F07-showcase-search main
```

## Dependências que precisam estar mergeadas

- [x] F01, F02, F03, F04 e F05 mergeadas na `main` e com avaliação independente aprovada.
- [ ] PRD v1.2 e os artefatos `docs/features/F07-showcase-search/*` na `main` (commit-base da Wave 4).
- F06 **não** é necessária e **não** deve ser trazida para esta branch antes da PR.

## Etapas

| # | Etapa | Arquivos | Testes criados na etapa |
|---|---|---|---|
| 1 | `parseSearchCriteria` (função pura) | `src/modules/showcase-search/criteria.ts` | `tests/unit/showcase-search/criteria.test.ts`: F07-AC08 (formato, data inexistente, `from > to`, `q` > 100, vários erros), normalização de `q`, `available` só com `1`, vazios = sem filtro |
| 2 | `filterEvents` (função pura) | `src/modules/showcase-search/filter.ts` | `tests/unit/showcase-search/filter.test.ts`: F07-AC03 (acentos, caixa, nome **ou** local), F07-AC04 (23:30 local de D = 02:30 UTC de D+1; limites inclusivos), F07-AC05 (`availableSeats` 0 excluído), F07-AC07 (combinação), ordem preservada |
| 3 | Página (formulário, resultados, vazio, erros; escape) | `src/modules/showcase-search/page.ts` | `tests/unit/showcase-search/page.test.ts`: F07-AC09 (`<script>` escapado no `value` e no texto), marcadores e ordem dos atributos de `<article>` iguais aos da vitrine |
| 4 | Módulo, rota e registro | `src/modules/showcase-search/{routes,index}.ts`, **1 linha** em `src/app.ts` | `tests/integration/showcase-search/routes.test.ts`: F07-AC01 (ids e ordem iguais aos de `/` para visitante, participante e organizador), F07-AC02 (draft e cancelled com nome correspondente não aparecem), F07-AC08 via HTTP (422 sem `<article>`) |
| 5 | Link "Buscar" no menu | **1 linha** em `src/shared/http/html.ts` | `tests/integration/showcase-search/nav.test.ts`: F07-AC11 (link em `/` para visitante, participante e organizador) |
| 6 | Integração real com F02/F03/F05 | — | `tests/integration/showcase-search/flow.test.ts`: X19 (publicar → aparece; cancelar → some; compra real que esgota → some de `available=1`; recusa via `worker.runOnce` → volta), F07-AC05, F07-AC06 (`availableSeats` igual em `/search`, `/`, `GET /api/partner/events` e `DashboardService.getMetrics`) |
| 7 | Inspeção automatizada | — | `tests/unit/showcase-search/no-db.test.ts`: F07-AC10 (sem `SELECT`, `db`, `withTransaction`, `computeAvailableSeats` nem `capacity` em `src/modules/showcase-search`; usa `listPublic`) |
| 8 | Gates, commits e PR | — | `npm run gates` verde |

- Nomes dos testes começam pelo ID: `it('F07-AC04 evento às 23:30 locais entra em to=D e não em from=D+1', …)`.
- Helpers de teste novos ficam em `tests/integration/showcase-search/helpers.ts`, **não** em `tests/helpers/` (evita conflito com F06).
- Commits pequenos e frequentes (Conventional Commits com `F07`), para que a sobreposição temporal com F06 seja visível.
- O teste existente `tests/unit/html.test.ts` pode precisar aceitar o novo link. Se precisar mudar, a mudança é declarada na PR (item 4).

## Coordenação com F06 (paralela)

- Arquivo comum: somente `src/app.ts` (uma linha cada). Quem mergear depois traz a `main` para a sua branch com `git merge main`, resolve a linha e roda os gates.
- F07 **não** toca em `src/modules/events/**`, `src/shared/contracts/**`, migrations nem `docs/architecture/**`. Em `src/shared/**`, só a linha do menu. Precisou de mais? Registre na PR e pare (AGENTS.md §7).

## Critério de conclusão

1. F07-AC01…AC11 e X19 com testes nomeados e verdes.
2. `grep -rnE "SELECT|withTransaction|computeAvailableSeats|capacity" src/modules/showcase-search` vazio.
3. `git diff main -- src/shared` mostra exatamente uma linha adicionada (o link "Buscar").
4. `npm run gates` verde.
5. PR `[F07] Showcase Search` aberta com `base: main`, citando o commit-base da Wave 4, com descrição completa (AGENTS.md §8) e "Aguardando avaliação independente".
