# CLAUDE.md

**Leia [`AGENTS.md`](AGENTS.md)**. É a fonte canônica de visão, regras, comandos, mapa de documentos, convenções de branches e PRs e instruções de testes deste projeto.

## Resumo para o Claude Code

- Projeto: **Catraca**, MVP de ingressos e check-in, desenvolvido em SDD. O brief e o roteiro estão em [`diretrizes.md`](diretrizes.md).
- Estado: Sessões 0–4 concluídas (estrutura, PRD, arquitetura, harness, e spec/plano/contrato por feature em [`docs/features/`](docs/features/README.md)). **Próxima: Sessão 5, Wave 1 (F01 ∥ F02).** Cada feature segue o próprio `spec.md` e `plan.md`. Nenhuma feature de produto foi implementada.
- Comandos: `npm run up` · `npm run down` · `npm run gates`.
- Antes de agir: confira [`docs/PRD.md`](docs/PRD.md) e [`docs/architecture/`](docs/architecture/README.md). Contratos congelados só mudam por PR de contrato (AGENTS.md §7).
- Ambiente local (Windows): a porta 5432 do host está ocupada por outro Postgres, então o projeto usa a **5433**. O `gh` não está instalado. Use cwd com a letra do drive em maiúscula para o Vitest (AGENTS.md §9).
- Os commits ainda não foram feitos: as Sessões 0–4 estão sem commit na `main`. A Wave 1 precisa de um commit base na `main` para criar as branches.

> Ao final de cada sessão: atualize **AGENTS.md §2** (estado) e este resumo.
