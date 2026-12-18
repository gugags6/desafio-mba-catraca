# Catraca

MVP de venda de ingressos e controle de entrada. Desenvolvido em modo agente com Claude Code, seguindo **SDD (Spec-Driven Development)**: PRD → arquitetura → spec, plano e contrato por feature → implementação em waves → avaliação independente por feature → avaliação de integração na `main`.

- **Organizadores** criam, editam, publicam e cancelam eventos. Cada evento tem uma página de gestão com painel e check-in.
- **Participantes** compram pela vitrine e acompanham seus ingressos em "Meus ingressos".
- **Parceiros** compram por uma API HTTP de contrato fixo, autenticada por `X-Api-Key`.
- **Pagamento** por um gateway assíncrono simulado: a compra responde na hora com o ingresso `pending`, e o resultado chega depois.
- **Entrada** por check-in do código do ingresso, com as mensagens exatas do brief.
- **Lista de ingressos** de cada evento na página de gestão (F06) e **busca** na vitrine por texto, período e vagas (F07).

Regras de negócio R01–R13: [`diretrizes.md`](diretrizes.md) e [`docs/PRD.md` §4](docs/PRD.md).

## Stack e justificativa

| Camada | Escolha | Por quê (ADR em [`decisions.md`](docs/architecture/decisions.md)) |
|---|---|---|
| Runtime | Node ≥ 22.18 executando TypeScript nativamente, sem build | Sem etapa de build e sem dependência de runtime (ADR-01) |
| HTTP | Fastify 5 | Hook `onRequest` para o 401 antes do parse do corpo, `inject()` nos testes e error handler por escopo, que entrega os 422 exigidos pela API (ADR-02) |
| Banco | PostgreSQL 17 (Docker) com `pg` e SQL explícito, sem ORM | R07, R10 e R11 dependem de `FOR UPDATE`, `FOR SHARE`, `SKIP LOCKED` e `UPDATE` condicional, que um ORM esconderia (ADR-03) |
| Validação | Zod | Os mesmos esquemas para formulários e API |
| Frontend | HTML renderizado no servidor (formulários) | Autorização inteira no servidor e sem SPA, CORS ou segundo build (ADR-05) |
| Testes e qualidade | Vitest (banco real, sem mocks de banco) e Biome (lint/format) | As garantias vivem no PostgreSQL e por isso são testadas nele (ADR-07, ADR-08) |
| Harness | Scripts em TypeScript (`scripts/up.ts`, `down.ts`, `gates.ts`) | Multiplataforma, inclusive Windows/`cmd.exe`, e só com módulos nativos (ADR-15) |

## Pré-requisitos

- **Docker** com o daemon rodando (Docker Compose v2)
- **Git**
- **Node.js ≥ 22.18** (LTS)

Nada mais: o `up` cria o `.env` e instala as dependências. As portas usadas são **3000** (aplicação) e **5433** (PostgreSQL no host, porque a 5432 costuma estar ocupada, ADR-14). As duas podem ser alteradas no `.env`.

## Comandos

```bash
git clone https://github.com/gugags6/desafio-mba-catraca.git
cd desafio-mba-catraca
npm run up                 # comando único: .env, npm ci, Postgres, migrations, seed, app em segundo plano
npm run down               # encerra a app e os containers (portas 3000 e 5433 livres); os dados ficam no volume
npm run down -- --purge    # idem, apagando o volume do banco
npm run gates              # lint (Biome) + typecheck (tsc) + testes (Vitest) no banco isolado catraca_test
```

- **`up`:** valida os pré-requisitos, sobe o PostgreSQL (`docker compose up --wait`), aplica as migrations, roda a seed idempotente e inicia a aplicação (PID em `.run/app.pid`, logs em `.run/app.log`). Termina imprimindo `Catraca no ar` com URLs e credenciais. Rodar de novo reinicia a aplicação sem duplicar dados.
- **No Windows:** use um terminal cujo caminho tenha a letra do drive em maiúscula (`C:\…`). Os scripts já normalizam isso (AGENTS.md §9).
- **Nome fixo do projeto Compose:** o projeto se chama `catraca`, então dois clones na mesma máquina compartilham o volume `catraca_pgdata`. Para começar do zero, use `npm run down -- --purge`.

Outros comandos (`lint`, `typecheck`, `test`, `format`, `db:migrate`, `db:seed`, `start`, `dev`) estão em [AGENTS.md §3](AGENTS.md).

## Endereços

| Recurso | URL |
|---|---|
| Vitrine (produto) | http://127.0.0.1:3000/ |
| Login / cadastro | http://127.0.0.1:3000/login · http://127.0.0.1:3000/signup |
| Meus ingressos (participante) | http://127.0.0.1:3000/my-tickets |
| Área do organizador | http://127.0.0.1:3000/organizer/events |
| Busca na vitrine | http://127.0.0.1:3000/search (`?q=&from=AAAA-MM-DD&to=AAAA-MM-DD&available=1`) |
| Gestão de um evento (painel, check-in e lista de ingressos) | `http://127.0.0.1:3000/organizer/events/<id>` (filtro `?ticketStatus=<status>`) |
| Health check | http://127.0.0.1:3000/health |
| API de parceiros | `http://127.0.0.1:3000/api/partner/…` |
| PostgreSQL | `127.0.0.1:5433`, banco `catraca`, usuário e senha `catraca` |

## Credenciais da seed (somente ambiente local)

Definidas em [`.env.example`](.env.example) e criadas pela seed.

| Papel | E-mail | Senha |
|---|---|---|
| Organizador A | `organizador.a@catraca.local` | `catraca-org-a` |
| Organizador B | `organizador.b@catraca.local` | `catraca-org-b` |
| Participante | `participante@catraca.local` | `catraca-participante` |

**Chave de parceiro** (header `X-Api-Key`): `ck_local_catraca_parceiro_demo_2026`. No banco fica só o SHA-256 dela.

**Cartões de teste do gateway simulado:**

| Final | Resultado | Atraso |
|---|---|---|
| `…0001` | aprova | 2–5 s |
| `…0002` | recusa | 2–5 s |
| `…0003` | aprova | 30–40 s |
| `…0004` | recusa | 30–40 s |
| qualquer outro | recusa | 2–5 s |

Use 16 dígitos, por exemplo `4111111111110001`.

## Testando as três rotas da API de parceiros

A seed não cria eventos. Primeiro entre como **Organizador A** em http://127.0.0.1:3000/login, crie um evento em **Criar evento** (http://127.0.0.1:3000/organizer/events/new) e clique em **Publicar** na página de gestão. Depois:

```bash
KEY=ck_local_catraca_parceiro_demo_2026
BASE=http://127.0.0.1:3000

# 1) Eventos publicados e não cancelados → 200, array com id, name, startsAt, priceCents, availableSeats
curl -s -H "X-Api-Key: $KEY" $BASE/api/partner/events

# 2) Compra de um ingresso → 202 {"ticketId":"…","code":"CAT-XXXX-XXXX","status":"pending"}
EVENT_ID=<id copiado da resposta acima>
curl -s -i -X POST -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"buyerEmail":"cliente@example.com","cardNumber":"4111111111110001"}' \
  $BASE/api/partner/events/$EVENT_ID/purchases

# 3) Consulta do ingresso (de qualquer canal) → 200 {"ticketId","code","eventId","status","checkedIn"}
TICKET_ID=<ticketId da compra>
curl -s -H "X-Api-Key: $KEY" $BASE/api/partner/tickets/$TICKET_ID    # pending → confirmed em 2–5 s
```

Erros, todos com corpo exato e só a chave `error` ([partner-api.md](docs/architecture/partner-api.md)):

| Situação | Status | Corpo |
|---|---|---|
| Chave ausente, vazia, inválida ou revogada (em qualquer rota, antes de validar o corpo) | 401 | `{"error":"unauthorized"}` |
| Corpo inválido (e-mail, cartão sem 16 dígitos, JSON malformado, `Content-Type` errado) | 422 | `{"error":"invalid_request"}` |
| Evento inexistente, rascunho ou cancelado | 404 | `{"error":"event_not_available"}` |
| Evento esgotado | 409 | `{"error":"sold_out"}` |
| Ingresso inexistente ou id malformado | 404 | `{"error":"ticket_not_found"}` |

Os helpers bash de [`scripts/eval/helpers.sh`](scripts/eval/helpers.sh) (`buy_api`, `ticket_api`, `pubevent`…) automatizam esses passos. Rode `source scripts/eval/helpers.sh` a partir da raiz, em bash ou Git Bash.

## Como R07 é garantida sob concorrência

Detalhes completos em [concurrency-and-gateway.md §1](docs/architecture/concurrency-and-gateway.md). Vitrine e API usam o **mesmo** `PurchaseService.purchase` (`src/modules/tickets/purchase.ts`), que executa uma única transação em `READ COMMITTED`:

1. `SELECT … FROM events WHERE id = $1 FOR UPDATE`: o lock exclusivo na linha do evento funciona como um **mutex por evento mantido pelo PostgreSQL**. Compras concorrentes do mesmo evento esperam na fila e executam "verificar e inserir" uma de cada vez. Eventos diferentes não disputam o mesmo lock.
2. `count(*)` dos ingressos `pending` + `confirmed`, em **outro statement**. Em `READ COMMITTED`, cada statement tem um snapshot novo, então a transação que obteve o lock enxerga os ingressos commitados por quem estava antes na fila. Se `ocupadas ≥ lotação`, a resposta é `sold_out`.
3. `INSERT` do ingresso `pending`, com o preço lido sob o lock, e `INSERT` do job de pagamento (outbox), na **mesma transação**.
4. `COMMIT` e resposta imediata. O gateway não é chamado dentro da transação.

As vagas não ficam em um contador: são **derivadas** da contagem de `tickets`, a fonte única de R05 (ADR-09). Recusa e cancelamento liberam a vaga sem precisar decrementar nada. `REPEATABLE READ` é proibido: no experimento da Sessão 2 ele vendeu 30 ingressos para 5 vagas, porque o snapshot é fixado no início da transação. O mesmo experimento, sem lock, vendeu 9 de 5 (§1.4).

**Evidência:** os testes `tests/concurrency/purchase-capacity.test.ts` (3 rodadas de 30 compras HTTP simultâneas, mais um teste "sentinela" que prova que a mesma carga sem lock vende além da lotação) e `tests/concurrency/partner-shared-capacity.test.ts` (web + API). Na avaliação de integração, 4 rodadas em eventos novos (web, API, mista e web de novo) deram sempre 5 aceitas e 25 recusadas.

## Como o gateway assíncrono funciona

Detalhes em [concurrency-and-gateway.md §2 e §3](docs/architecture/concurrency-and-gateway.md) e ADR-11/12/13.

- **Decisão na compra, resultado depois.** O simulador (`src/modules/payments/gateway-simulator.ts`) decide `outcome` e atraso pelo final do cartão. A transação da compra grava um `payment_jobs` com `available_at = now() + atraso`, que representa o instante em que a "resposta do gateway" chega. A compra responde `pending` sem esperar.
- **Worker com outbox.** No mesmo processo do servidor (`WORKER_ENABLED=true`), o worker (`src/modules/payments/worker.ts`) faz polling a cada 250 ms e reivindica jobs vencidos com `FOR UPDATE … SKIP LOCKED`, o que permite vários workers sem duplicar trabalho. Ele bloqueia o evento com `FOR SHARE` e aplica uma **transição condicional**: `UPDATE tickets … WHERE id = $1 AND status = 'pending'` (e evento não cancelado).
- **Resposta tardia é inofensiva (R11).** O cancelamento do evento roda na mesma transação que estorna os confirmados (`refunded`) e cancela os pendentes (`cancelled`). Quando a resposta tardia chega, o `UPDATE` condicional não encontra mais um ingresso `pending`, e o job é marcado como `discarded`, sem nenhuma mudança.
- **Sobrevive a reinício.** O job está no banco, não em um `setTimeout`. Jobs vencidos durante uma queda são processados quando a aplicação volta (F03-C15).
- **Tempos reais por padrão.** `GATEWAY_DELAY_SCALE=1` (padrão do `.env.example`) respeita as faixas do brief. Os testes usam `0.01` e `worker.runOnce()` para não esperar.

## Como a avaliação foi isolada do implementador

- **Quem implementa não avalia** (AGENTS.md §6.10). Os implementadores não escrevem relatórios nem marcam features como aprovadas.
- **O contrato é a fonte de verdade.** Cada feature tem um `contract.md`, escrito na Sessão 4, **antes** da implementação, com pré-requisitos, comandos exatos, dados e resultado esperado. O avaliador executa esses comandos contra o sistema rodando (HTTP, HTML, API e SQL). Testes automatizados contam como evidência adicional e não substituem os itens.
- **Sessão sem contexto de implementação.** As avaliações rodaram em uma sessão do Claude Code (modelo Claude Opus 5.5) iniciada só com AGENTS.md, PRD, spec, contrato e o commit avaliado. Sem acesso à conversa dos implementadores, com banco zerado (`down --purge` + `up`) antes de cada feature e sem alterar código: a árvore ficou limpa antes e depois.
- **Relatórios imutáveis.** Cada avaliação gera um arquivo novo `evaluations/<data>-<commit>.md`, com ferramenta, modelo, ambiente, commit e evidência por item. Uma reavaliação nunca edita o anterior. Divergências do contrato foram registradas como ressalvas, em vez de "ajustadas".
- **Integração separada.** A avaliação da `main` partiu de um **clone limpo do GitHub** e não aceitou relatórios de feature como substitutos.
- **Wave 4 (F06, F07): um agente novo por papel.** Cada feature teve um agente implementador próprio, um avaliador independente próprio (sessão nova, sem a conversa da implementação, relatório escrito fora da worktree) e, depois do merge, um QA de integração também novo. O coordenador só revisou diffs, rodou gates e versionou os relatórios.
- **Limite conhecido (F01–F05):** as cinco avaliações de feature rodaram em sequência na **mesma** sessão de avaliador, e não em uma sessão nova por feature, como sugere `diretrizes.md` (Sessão 9). Essa mesma sessão depois fez o merge local e a avaliação de integração, a pedido do responsável.

## Mapa dos artefatos

| Artefato | Caminho |
|---|---|
| Brief e roteiro | [`diretrizes.md`](diretrizes.md) |
| Guia de agentes (canônico) · ponte do Claude Code | [`AGENTS.md`](AGENTS.md) · [`CLAUDE.md`](CLAUDE.md) |
| PRD: features, R01–R13, critérios, grafo, waves, cross-feature, E2E | [`docs/PRD.md`](docs/PRD.md) |
| Arquitetura (índice) | [`docs/architecture/README.md`](docs/architecture/README.md) |
| Modelo de dados · estados · contratos TS | [`data-model.md`](docs/architecture/data-model.md) · [`states.md`](docs/architecture/states.md) · [`contracts.md`](docs/architecture/contracts.md) |
| API de parceiros · rotas web · segurança | [`partner-api.md`](docs/architecture/partner-api.md) · [`web-routes.md`](docs/architecture/web-routes.md) · [`security.md`](docs/architecture/security.md) |
| Concorrência e gateway · painel e preço · testes · ADRs | [`concurrency-and-gateway.md`](docs/architecture/concurrency-and-gateway.md) · [`dashboard-and-pricing.md`](docs/architecture/dashboard-and-pricing.md) · [`testing-strategy.md`](docs/architecture/testing-strategy.md) · [`decisions.md`](docs/architecture/decisions.md) |
| Convenções das features e da avaliação | [`docs/features/README.md`](docs/features/README.md) |
| Estado do projeto | [`docs/project-state.json`](docs/project-state.json) |
| Avaliação de integração na `main` (mais recente) | [`docs/evaluations/integration-main-2026-12-17.md`](docs/evaluations/integration-main-2026-12-17.md) — 22/22 PASS, inclui F06/F07 · anterior: [`2026-12-15`](docs/evaluations/integration-main-2026-12-15.md) |

| Feature | Spec | Plano | Contrato | Avaliação mais recente |
|---|---|---|---|---|
| F01 Identity & Access | [spec](docs/features/F01-identity/spec.md) | [plan](docs/features/F01-identity/plan.md) | [contract](docs/features/F01-identity/contract.md) | [2026-12-15-287ee3f](docs/features/F01-identity/evaluations/2026-12-15-287ee3f.md) — APROVADA |
| F02 Event Management | [spec](docs/features/F02-events/spec.md) | [plan](docs/features/F02-events/plan.md) | [contract](docs/features/F02-events/contract.md) | [2026-12-15-287ee3f](docs/features/F02-events/evaluations/2026-12-15-287ee3f.md) — APROVADA |
| F03 Purchase & Ticket Lifecycle | [spec](docs/features/F03-purchases/spec.md) | [plan](docs/features/F03-purchases/plan.md) | [contract](docs/features/F03-purchases/contract.md) | [2026-12-15-287ee3f](docs/features/F03-purchases/evaluations/2026-12-15-287ee3f.md) — APROVADA |
| F04 Check-in & Dashboard | [spec](docs/features/F04-checkin-dashboard/spec.md) | [plan](docs/features/F04-checkin-dashboard/plan.md) | [contract](docs/features/F04-checkin-dashboard/contract.md) | [2026-12-15-287ee3f](docs/features/F04-checkin-dashboard/evaluations/2026-12-15-287ee3f.md) — APROVADA |
| F05 Partner API | [spec](docs/features/F05-partner-api/spec.md) | [plan](docs/features/F05-partner-api/plan.md) | [contract](docs/features/F05-partner-api/contract.md) | [2026-12-15-287ee3f](docs/features/F05-partner-api/evaluations/2026-12-15-287ee3f.md) — APROVADA |
| F06 Event Tickets | [spec](docs/features/F06-event-tickets/spec.md) | [plan](docs/features/F06-event-tickets/plan.md) | [contract](docs/features/F06-event-tickets/contract.md) | [2026-12-17-90f2869](docs/features/F06-event-tickets/evaluations/2026-12-17-90f2869.md) — APROVADA |
| F07 Showcase Search | [spec](docs/features/F07-showcase-search/spec.md) | [plan](docs/features/F07-showcase-search/plan.md) | [contract](docs/features/F07-showcase-search/contract.md) | [2026-12-17-57a11b1](docs/features/F07-showcase-search/evaluations/2026-12-17-57a11b1.md) — APROVADA |

## Waves e pull requests

| Wave | Features | Como foi integrada |
|---|---|---|
| 1 (paralela) | F01 ∥ F02 | Branches `feat/F01-identity` e `feat/F02-events`, criadas da mesma base (`5334df1`) e integradas por **merge local** `--no-ff` (`52bcff0`, `186536c`). **Sem PR no GitHub.** |
| 2 | F03 | Branch `feat/F03-purchases`, que entrou na `main` pela PR #2 |
| 3 (planejada paralela) | F04 ∥ F05 | [PR #1](https://github.com/gugags6/desafio-mba-catraca/pull/1): `feat/F04-checkin-dashboard` → `feat/F03-purchases`. [PR #2](https://github.com/gugags6/desafio-mba-catraca/pull/2): `feat/F05-partner-api` → `main`. F05 foi construída **sobre** F04, então as duas não ficaram paralelas. |
| **4 (paralela, por PRs)** | **F06 ∥ F07** | [**PR #3**](https://github.com/gugags6/desafio-mba-catraca/pull/3): `feat/F06-event-tickets` → `main` (merge `5bf6d0c`). [**PR #4**](https://github.com/gugags6/desafio-mba-catraca/pull/4): `feat/F07-showcase-search` → `main` (merge `7944704`). |

### Wave paralela integrada por PRs: Wave 4 (F06 ∥ F07)

As Waves 1 e 3 não cumpriram o requisito: a Wave 1 foi integrada sem PR, e na Wave 3 a F05 nasceu da F04. O histórico delas foi mantido como está. A Wave 4 ([PRD §8.2](docs/PRD.md)) foi criada para cumprir o requisito, sem refazer F01–F05:

1. **Mesma base:** as duas branches saem do commit `fae87e7` da `main`, que traz o PRD v1.2 e a spec, o plano e o contrato de F06 e F07 (`git merge-base` das duas = `fae87e7`).
2. **Trabalho simultâneo:** cada branch teve sua worktree (`../catraca-F06`, `../catraca-F07`) e seu agente implementador, rodando ao mesmo tempo. Os commits se intercalam:

   | Hora (2026-12-17, -03) | Branch | Commit |
   |---|---|---|
   | 19:47:40 | F06 | `872e5b6` parseStatusFilter |
   | 19:48:00 | F07 | `e853f6b` parseSearchCriteria |
   | 19:48:34 | F07 | `99a0eb5` filterEvents |
   | 19:48:58 | F06 | `30d70e2` listForEvent |
   | 19:49:14 – 19:52:45 | F07 | `273fbf7` … `57a11b1` (página, rota, menu, fluxo, inspeção) |
   | 20:07:10 – 20:10:23 | F06 | `21ab624` … `90f2869` (seção, módulo, fluxo, inspeção) |

3. **Uma PR por feature, com base `main`:** PR #3 e PR #4, mergeadas com merge commit (sem squash), preservando os commits.
4. **Avaliação antes do merge e integração depois:** relatórios independentes aprovados na cabeça de cada PR (F06 10/10, F07 13/13) e integração na `main` a partir de clone limpo, com 22/22 PASS, incluindo a verificação acima por git ([`integration-main-2026-12-17.md`](docs/evaluations/integration-main-2026-12-17.md)).

## Estrutura do código

```text
src/main.ts, src/app.ts      # composição: config, db, rotas, worker, shutdown
src/shared/                  # config, db (transações, migrate), crypto, errors, http, contratos congelados
src/modules/identity         # F01 — cadastro, login, sessões, guardas por papel
src/modules/events           # F02 — eventos, vitrine, fonte única de vagas
src/modules/tickets|payments # F03 — compra, ingressos, gateway simulado, worker
src/modules/checkin|dashboard# F04 — check-in (R10) e painel (R12)
src/modules/partner-api      # F05 — as três rotas fixas
src/modules/event-tickets    # F06 — lista de ingressos na gestão (somente leitura)
src/modules/showcase-search  # F07 — GET /search sobre a vitrine (sem SQL)
db/migrations, db/seed       # SQL imutável e seed idempotente
scripts/                     # up, down, gates; scripts/eval/helpers.sh para os contratos
tests/{unit,integration,concurrency}
```
