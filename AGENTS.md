# AGENTS.md — Catraca

Este é o guia canônico para todo agente (implementador, avaliador ou coordenador) e para pessoas que trabalham neste repositório. O [`CLAUDE.md`](CLAUDE.md) aponta para cá. Em caso de conflito, **este arquivo vence**, exceto quando o PRD ou a arquitetura forem mais específicos sobre o produto.

## 1. Visão do projeto

**Catraca** é o MVP de uma plataforma de venda de ingressos e controle de entrada:

- organizadores criam, publicam, gerenciam e cancelam eventos;
- participantes compram pela vitrine;
- parceiros compram por uma API HTTP de contrato fixo;
- a entrada é liberada por check-in do código do ingresso;
- o pagamento é feito por um **gateway assíncrono simulado**.

O projeto é desenvolvido em modo agente com **SDD (Spec-Driven Development)**: PRD → arquitetura → spec, plano e contrato por feature → implementação por PRs (com uma wave paralela) → avaliação independente → fluxo integrado na `main`.

- **Brief e roteiro:** [`diretrizes.md`](diretrizes.md). O brief do desafio está contido nele.
- **Stack:** Node ≥ 22.18 executando TypeScript nativamente (sem build), Fastify 5, PostgreSQL 17 (Docker), `pg` com SQL explícito, Zod, Vitest e Biome. O frontend é HTML renderizado no servidor. As justificativas estão em [ADRs](docs/architecture/decisions.md).

## 2. Estado atual

| Sessão | Entrega | Status |
|---|---|---|
| 0–2 | Estrutura, PRD, arquitetura | ✅ |
| 3 | Harness (este arquivo, `up`/`down`/`gates`, migrations, seed) | ✅ |
| 4 | Spec, plano e contrato de cada feature (`docs/features/`), auditoria cruzada e complementos de B0 | ✅ |
| 5 | Wave 1: F01 + F02 (branches separadas a partir de `5334df1`, integradas por merge local, **sem PR**) | ✅ na `main` |
| 6 | Wave 2: F03 | ✅ na `main` (PR #2) |
| 7–8 | Wave 3: F04 e F05 (**F05 construída sobre F04**, não paralela) | ✅ na `main` (PR #1 → `feat/F03-purchases`; PR #2 → `main`) |
| 9 | Avaliação independente de F01–F05 | ✅ todas APROVADAS (relatórios `2026-12-15-287ee3f.md`) |
| 10 | Avaliação de integração na `main` (E2E-01…14, clone limpo) | ✅ APROVADA (`docs/evaluations/integration-main-2026-12-15.md`) |
| 11 | README e `docs/project-state.json` | ✅ (`373d693`) |
| 12 | Correção do RNF10: PRD v1.2 com F06 (Event Tickets) e F07 (Showcase Search) na **Wave 4 paralela** (PRD §8.2). Branches criadas de `fae87e7`, implementadas em paralelo por agentes distintos, avaliadas por avaliadores independentes (F06 10/10, F07 13/13) e integradas pelas PRs #3 e #4. Integração na `main` (`7944704`, clone limpo, E2E-01…16): 22/22 PASS | ✅ na `main` |

F01–F05 estão implementadas e mergeadas na `main`. F05 entrou pela PR #2 (`5017701`), que trouxe junto a linhagem F03 → F04 → F05. As avaliações foram feitas no commit `287ee3f`, cuja árvore é idêntica à de `5017701`. A integração na `main` (`5ed539b`) passou nos 19 passos, sem falhas.

F06 e F07 entraram pelas PRs #3 (`5bf6d0c`) e #4 (`7944704`). O **RNF10 é atendido pela Wave 4** (README, seção "Waves e pull requests"). O histórico das Waves 1 e 3 foi mantido como está.

**Pendências da entrega** (fonte canônica: `pending` em `docs/project-state.json`):
- PRs #3 e #4 com título fora do padrão e sem descrição: aplicar `[F06] Event Tickets` / `[F07] Showcase Search` e as descrições preparadas.
- A branch padrão no GitHub é `feat/F03-purchases` e deve passar a ser `main`.
- Os PRs #1 e #2 estão sem descrição (AGENTS.md §8).
- Ressalvas de contrato em F01-C04, F02-C09, F03-C07 e F03-C12, a corrigir num PR `docs/…`.
- RNF07 (Linux/macOS) não verificado.
- `tests/evaluator-flow/` não está versionado.
- O brief original não está no repositório.

## 3. Comandos

Pré-requisitos: **Docker** (daemon rodando), **Git** e **Node.js LTS ≥ 22.18**. Nada mais.

| Comando | O que faz |
|---|---|
| `npm run up` | **Comando único.** Valida os pré-requisitos, cria o `.env` a partir de `.env.example` se faltar, roda `npm ci` se faltar `node_modules`, sobe o PostgreSQL (`docker compose up --wait`), aplica as migrations, roda a seed e inicia a aplicação em segundo plano (PID em `.run/app.pid`, logs em `.run/app.log`). Espera o `/health` e imprime URLs e credenciais. Rodar de novo reinicia a aplicação sem duplicar dados. |
| `npm run down` | Encerra a aplicação iniciada pelo `up` e derruba os containers do projeto. Verifica que não sobrou container e que as portas 3000 e 5433 estão livres. Os dados são preservados no volume. |
| `npm run down -- --purge` | Igual ao `down`, mas também apaga o volume do banco (zera os dados). |
| `npm run gates` | Lint (Biome) + typecheck (`tsc --noEmit`) + testes (Vitest). Sobe o PostgreSQL se necessário (usa o banco isolado `catraca_test`) e não inicia a aplicação. Sai com código ≠ 0 se qualquer gate falhar. |
| `npm run lint` · `npm run typecheck` · `npm test` | Gates individuais. `npm test` exige o Postgres no ar. |
| `npm run format` | Aplica a formatação e as correções seguras do Biome. |
| `npm run db:migrate` · `npm run db:seed` | Migrations e seed avulsas, no banco de `DATABASE_URL`. Ambas são idempotentes. |
| `npm start` · `npm run dev` | Inicia a aplicação em primeiro plano (`dev` = `node --watch`). Exige banco migrado. |

**Endereços locais (padrão):**

| Recurso | Endereço |
|---|---|
| Aplicação | http://127.0.0.1:3000 |
| Health check | http://127.0.0.1:3000/health |
| API de parceiros | http://127.0.0.1:3000/api/partner/… |
| PostgreSQL | `127.0.0.1:5433`, banco `catraca`, usuário e senha `catraca` |

**Credenciais da seed** (somente locais, definidas em `.env.example`):

| Papel | E-mail | Senha |
|---|---|---|
| Organizador A | `organizador.a@catraca.local` | `catraca-org-a` |
| Organizador B | `organizador.b@catraca.local` | `catraca-org-b` |
| Participante | `participante@catraca.local` | `catraca-participante` |
| Parceiro (`X-Api-Key`) | — | `ck_local_catraca_parceiro_demo_2026` |

**Gateway:** simulado por padrão (`GATEWAY_DELAY_SCALE=1`, tempos do brief). Nenhuma chave de pagamento real é usada ou necessária.

## 4. Mapa dos documentos

| Artefato | Caminho |
|---|---|
| Brief e roteiro do desafio | [`diretrizes.md`](diretrizes.md) |
| PRD (features, R01–R13, critérios, grafo, waves) | [`docs/PRD.md`](docs/PRD.md) |
| Arquitetura (índice) | [`docs/architecture/README.md`](docs/architecture/README.md) |
| Modelo de dados e migrations | [`docs/architecture/data-model.md`](docs/architecture/data-model.md) → `db/migrations/` |
| Estados e transições | [`docs/architecture/states.md`](docs/architecture/states.md) |
| Contratos TypeScript | [`docs/architecture/contracts.md`](docs/architecture/contracts.md) → `src/shared/contracts/` |
| API de parceiros (contrato fixo) | [`docs/architecture/partner-api.md`](docs/architecture/partner-api.md) |
| Rotas web | [`docs/architecture/web-routes.md`](docs/architecture/web-routes.md) |
| Autorização e segurança | [`docs/architecture/security.md`](docs/architecture/security.md) |
| Concorrência, gateway e cancelamento | [`docs/architecture/concurrency-and-gateway.md`](docs/architecture/concurrency-and-gateway.md) |
| Painel e preço histórico | [`docs/architecture/dashboard-and-pricing.md`](docs/architecture/dashboard-and-pricing.md) |
| Estratégia de testes | [`docs/architecture/testing-strategy.md`](docs/architecture/testing-strategy.md) |
| ADRs, decisões e ambiguidades | [`docs/architecture/decisions.md`](docs/architecture/decisions.md) |
| Spec, plano e contrato por feature (Sessão 4) | [`docs/features/`](docs/features/README.md) → `<Fnn-nome>/{spec,plan,contract}.md` |
| Convenções de avaliação e helpers bash | [`docs/features/README.md`](docs/features/README.md), `scripts/eval/helpers.sh` |
| Relatórios de avaliação por feature | `docs/features/<Fnn-nome>/evaluations/<data>-<commit>.md` |
| Avaliação de integração na `main` | `docs/evaluations/integration-main-<data>.md` |
| Estado do projeto (Sessão 11) | `docs/project-state.json` |

Pastas de feature: `F01-identity`, `F02-events`, `F03-purchases`, `F04-checkin-dashboard`, `F05-partner-api`, `F06-event-tickets`, `F07-showcase-search`.

## 5. Estrutura do código

```text
src/main.ts            # composição: config, db, app, (worker na Wave 2) e shutdown
src/app.ts             # buildApp(): registra rotas; cada feature adiciona UMA linha
src/shared/            # B0: config, db (Tx/withTransaction, migrate), crypto, errors, http, contracts
src/modules/<módulo>/  # um diretório por módulo; API pública SOMENTE via index.ts
db/migrations/         # NNNN_nome.sql, imutáveis após o merge
db/seed/               # seed idempotente (seed.ts + cli.ts)
scripts/               # up.ts, down.ts, gates.ts (Node puro, multiplataforma)
scripts/eval/          # helpers.sh: funções bash dos contratos de avaliação (avaliadores)
tests/{unit,integration,concurrency}/   # executados pelos gates
tests/evaluator-flow/  # fluxo do avaliador (Sessão 10), fora dos gates
```

| Feature | Diretórios de sua posse |
|---|---|
| F01 Identity & Access | `src/modules/identity/**` |
| F02 Event Management | `src/modules/events/**` |
| F03 Purchase & Ticket Lifecycle | `src/modules/tickets/**`, `src/modules/payments/**` |
| F04 Check-in & Dashboard | `src/modules/checkin/**`, `src/modules/dashboard/**` |
| F05 Partner API | `src/modules/partner-api/**` |
| F06 Event Tickets | `src/modules/event-tickets/**` |
| F07 Showcase Search | `src/modules/showcase-search/**` (+ uma linha do menu em `src/shared/http/html.ts`, PRD §8.2) |

Os testes de cada feature ficam em `tests/<nível>/<módulo>/…` ou em arquivos com o prefixo do módulo.

## 6. Regras de desenvolvimento

1. **Trabalhe só no escopo da sua feature e sessão.** Não implemente regra de outra feature nem antecipe sessões.
2. **Regras de negócio vivem nos serviços de domínio.** Rotas web e de parceiros só validam o formato, chamam o serviço e traduzem erros. A vitrine e a API usam o **mesmo** `PurchaseService`.
3. **Garantias no banco, não na memória.** Siga as regras abaixo, que vêm de [concurrency-and-gateway.md](docs/architecture/concurrency-and-gateway.md):
   - transações sempre em `READ COMMITTED`, via `db.withTransaction`. **Nunca `REPEATABLE READ`** para a compra: o experimento da Sessão 2 vendeu 30 de 5 nesse nível;
   - ordem de locks: `events` → `tickets`;
   - toda transição de ingresso é um `UPDATE` condicional com o estado de origem no `WHERE`. Não existe `setStatus` genérico;
   - `tickets.price_cents` nunca é atualizado.
4. **Autorização no servidor.** Filtre o dono **na consulta SQL** (`WHERE id = $1 AND owner_id = $2`). Evento alheio responde 404 idêntico ao de evento inexistente.
5. **Textos e contratos fixos:**
   - as mensagens de check-in (R10) e os caminhos, campos, status e erros da API de parceiros **não mudam**;
   - use `CHECKIN_MESSAGES` e `PARTNER_ERRORS` de `src/shared/contracts`.
6. **TypeScript só com sintaxe apagável** (`erasableSyntaxOnly`):
   - sem `enum`, `namespace` ou parameter properties;
   - imports relativos com extensão `.ts`;
   - `import type` para tipos.
7. **Limites de módulo:**
   - `shared` não importa `modules`;
   - um módulo importa outro **só pelo `index.ts`**;
   - o teste `tests/unit/architecture-boundaries.test.ts` garante isso nos gates.
8. **Segredos e dados sensíveis:** nunca grave ou logue o número do cartão (só `card_last4`), senhas, tokens de sessão ou chaves de parceiro. Senhas usam `passwordHasher` (scrypt) e chaves usam `hashApiKey` (SHA-256).
9. **Não declare sucesso sem executar.** Toda afirmação de "passa" ou "funciona" vem acompanhada do comando executado e do resultado real.
10. **Quem implementa não avalia.** Implementadores não escrevem relatórios de avaliação nem marcam features como aprovadas.

## 7. Contratos: proibição de alteração unilateral

São **contratos congelados**:

- `docs/PRD.md` (IDs estáveis);
- `docs/architecture/**`;
- `src/shared/**` (em especial `src/shared/contracts/`);
- migrations já mergeadas;
- a API de parceiros.

- **É proibido alterar um contrato sem atualizar, no mesmo PR, o documento correspondente** e o `src/shared/contracts/` que o espelha. Divergência entre código e documento é bug.
- Mudanças de contrato vão em um **PR de contrato** próprio (`contract/<descrição>`), com o motivo e as features afetadas. Nunca vão escondidas dentro de um PR de feature.
- Um implementador que encontra incompatibilidade **registra a proposta no PR e para**. A decisão é do coordenador.
- Migration mergeada é imutável. Toda mudança de esquema entra como `NNNN_nova.sql`.
- Relatórios de avaliação são imutáveis. Cada nova avaliação gera um arquivo novo.

## 8. Branches, commits e PRs

| Tipo | Branch | Exemplo |
|---|---|---|
| Feature | `feat/<Fnn>-<nome>` | `feat/F01-identity`, `feat/F02-events` |
| Correção pós-avaliação | `fix/<Fnn>-<descrição>` | `fix/F03-late-callback` |
| Contrato | `contract/<descrição>` | `contract/partner-list-envelope` |
| Documentação e SDD | `docs/<descrição>` | `docs/F01-F05-specs` |
| Avaliação independente | `eval/<Fnn>-<data>` | `eval/F01-2026-12-16` |

- **Waves paralelas:** uma branch por feature, criada a partir da `main` atualizada, de preferência em worktree. Por exemplo: `git worktree add ../catraca-F01 -b feat/F01-identity`. Uma sessão de agente por worktree. Os commits das features paralelas devem se sobrepor no tempo (evidência de paralelismo, RNF10).
- **Commits:** Conventional Commits com o ID da feature. Ex.: `feat(F02): valida início no futuro na edição (R01)`, `test(F03): 30 compras simultâneas`.
- **PR:** título `[Fnn] <nome da feature>`. A descrição deve conter:
  1. escopo e critérios do PRD atendidos (IDs `Fnn-ACmm` e `Xnn`);
  2. contratos consumidos e fornecidos;
  3. comandos executados **com o resultado real** (no mínimo `npm run gates`);
  4. arquivos alterados fora dos diretórios da feature, com justificativa;
  5. limitações e riscos conhecidos;
  6. "Aguardando avaliação independente". O PR nunca se declara aprovado.
- **Merge** na `main` somente com os gates verdes. O merge é feito pelo coordenador ou por uma pessoa, nunca pelo próprio agente implementador. Não use squash nos PRs das waves paralelas: os commits são a evidência.
- O GitHub CLI (`gh`) não está instalado no ambiente de desenvolvimento. Abra os PRs pela web e guarde os links para o README.

## 9. Testes

- **Nível por tipo de verificação** ([testing-strategy.md](docs/architecture/testing-strategy.md)):

  | Nível | Pasta | O que testa |
  |---|---|---|
  | Unitário | `tests/unit` | Funções puras |
  | Integração | `tests/integration` | Serviços e rotas contra o PostgreSQL real, via `app.inject()` |
  | Concorrência | `tests/concurrency` | Servidor real com `fetch` simultâneo |

- **Banco de teste:** os testes usam o banco `catraca_test`, que o setup global **recria e migra** a cada execução. Nunca aponte os testes para `catraca`. Use `resetDb()` de `tests/helpers/db.ts` no início de cada arquivo.
- **Sem mocks de banco.** As garantias de R07, R10 e R11 vivem no PostgreSQL.
- **Autenticação em teste na Wave 1:** F02 usa `tests/helpers/auth.ts` (`installFakeAuth`, `fakeGuards`, `createUser`, header `x-test-user-id`), porque F01 ainda não existe. `src/` nunca lê esse header (ADR-17).
- **Gateway em teste:** `GATEWAY_DELAY_SCALE=0.01` e `WORKER_ENABLED=false` (definidos no `vitest.config.ts`). Use `worker.runOnce()` para processar jobs de forma determinística.
- **Rastreabilidade:** o nome do teste começa pelo ID do critério. Ex.: `it('F03-AC06 30 compras simultâneas…')`.
- **Concorrência de verdade:**
  - R07 exige `Promise.all` de requisições HTTP reais, em ≥ 2 rodadas com eventos novos;
  - teste sequencial não vale.
- **Antes de abrir um PR:** `npm run gates` verde, com o resultado colado no PR.
- **Windows:** rode os comandos a partir de um terminal cujo diretório tenha a letra do drive em maiúscula (`A:\…`, o padrão). Com `a:\…`, o Vitest carrega duas instâncias do runner e todos os testes falham com `reading 'config'`. Os scripts `npm run gates` e `up` já normalizam isso.
- **Acentos no Git Bash (Windows):** o `curl` de `/ucrt64/bin` envia caracteres acentuados em cp1252 (`ã` → `%E3`), o que quebra itens de contrato com acento. Depois de `source scripts/eval/helpers.sh`, use `curl() { /c/Windows/System32/curl.exe "$@"; }`.
- **Worktrees em paralelo:** o projeto Compose tem nome fixo (`catraca`), então worktrees compartilham o container. Dê a cada worktree um `TEST_DATABASE_URL` e uma `PORT` próprios no `.env` local, e não rode `npm run down` enquanto outra worktree estiver trabalhando.

## 10. Handoff de sessão (obrigatório ao encerrar)

Ao final de qualquer sessão de implementação, informe:

1. feature e escopo;
2. branch e commit;
3. arquivos criados e alterados;
4. contratos consumidos e fornecidos;
5. testes executados e resultados reais;
6. critérios do PRD atendidos e não atendidos;
7. decisões técnicas;
8. riscos e impactos em outras features;
9. próxima ação recomendada.

Em seguida, **atualize a §2 (Estado atual) deste arquivo e o `CLAUDE.md`**.
