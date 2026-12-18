# CLAUDE.md

**Leia [`AGENTS.md`](AGENTS.md)**. É a fonte canônica de visão, regras, comandos, mapa de documentos, convenções de branches e PRs e instruções de testes deste projeto.

## Resumo para o Claude Code

- Projeto: **Catraca**, MVP de ingressos e check-in, desenvolvido em SDD. O brief e o roteiro estão em [`diretrizes.md`](diretrizes.md).
- Estado: Sessões 0–12 concluídas. F01–F05 estão mergeadas na `main` e aprovadas por avaliação independente (`docs/features/<Fnn>/evaluations/`). A integração na `main` passou a partir de um clone limpo (`docs/evaluations/integration-main-2026-12-15.md`). README e `docs/project-state.json` foram criados na Sessão 11 (`373d693`). **Pendências da entrega: veja `pending` em `docs/project-state.json` e AGENTS.md §2.** **RNF10 atendido pela Wave 4** (Sessão 12): F06 (Event Tickets) ∥ F07 (Showcase Search), branches criadas de `fae87e7`, implementadas em paralelo, aprovadas por avaliadores independentes e integradas pelas PRs #3 e #4. A integração na `main` `7944704` passou 22/22 (`docs/evaluations/integration-main-2026-12-17.md`).
- Comandos: `npm run up` · `npm run down` · `npm run gates`.
- Antes de agir: confira [`docs/PRD.md`](docs/PRD.md) e [`docs/architecture/`](docs/architecture/README.md). Contratos congelados só mudam por PR de contrato (AGENTS.md §7).
- Ambiente local (Windows): a porta 5432 do host está ocupada por outro Postgres, então o projeto usa a **5433**. O `gh` não está instalado. Use cwd com a letra do drive em maiúscula para o Vitest (AGENTS.md §9).
- Git: F01–F02 entraram na `main` por merge local (sem PR). F03–F05 entraram pela PR #2. PRs: #1 (F04 → `feat/F03-purchases`) e #2 (F05 → `main`), sem descrição; #3 (F06) e #4 (F07) → `main`, com título fora do padrão e sem descrição (a corrigir no GitHub). A branch padrão do GitHub ainda é `feat/F03-purchases` (deve virar `main`).
- Git Bash no Windows: use `curl.exe` do Windows para dados com acento (AGENTS.md §9).

> Ao final de cada sessão: atualize **AGENTS.md §2** (estado) e este resumo.
