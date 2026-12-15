# Decisões arquiteturais (ADRs) e ambiguidades

## 1. ADRs

Formato curto: **contexto → decisão → consequência**. Uma ADR aceita só muda por uma nova ADR que a substitua.

| ID | Decisão | Contexto e alternativas | Consequências |
|---|---|---|---|
| ADR-01 | **Node ≥ 22.18 executando `.ts` nativamente** (type stripping), com `tsc --noEmit` para typecheck e `erasableSyntaxOnly: true` | Avaliado contra `tsx` e contra build com `tsc` para `dist/`. Verificado na Sessão 2: o Node 24.18 executou um `.ts` sem flags. | Sem etapa de build e sem dependência de runtime. Proíbe `enum`, `namespace` e parameter properties. Imports internos com extensão `.ts` (`allowImportingTsExtensions`). **Fallback:** se o avaliador tiver Node < 22.18, trocar o comando de start para `tsx` (uma linha no `package.json`). |
| ADR-02 | **Fastify 5** | Alternativa: Express. O Fastify oferece hooks `onRequest` (o 401 antes do parse do corpo, exigido pela ordem da API), `inject()` para testes e error handler por escopo (422 no lugar de 400/415 em `/api/partner`). | Plugins `@fastify/cookie` e `@fastify/formbody`. |
| ADR-03 | **SQL explícito com `pg`, sem ORM** | As regras centrais (R07, R10, R11) dependem de `FOR UPDATE`, `FOR SHARE`, `SKIP LOCKED` e `UPDATE` condicional com `rowCount`. Um ORM esconderia esses detalhes. | Repositórios por módulo, com SQL revisável em PR. Tipos das linhas mapeados manualmente. |
| ADR-04 | **Migrations em `.sql` com runner próprio** (`schema_migrations` + `pg_advisory_lock`) | Alternativa: `node-pg-migrate`. O runner próprio tem ~60 linhas, sem dependência, e o SQL fica idêntico ao de data-model.md. | Migrations mergeadas são imutáveis. O runner roda no `up` e no setup de testes. |
| ADR-05 | **Frontend renderizado no servidor** (template strings com escape e formulários) | Alternativa: React + Vite (dois builds, uma API JSON extra e CORS). O roteiro admite "páginas server-side simples". | A autorização fica inteira no servidor. Testes HTTP verificam o HTML por atributos `data-*`. Interface simples, sem SPA. |
| ADR-06 | **`scrypt` do `node:crypto`** para senhas | Alternativas: bcrypt/argon2, que trazem dependência nativa e risco de build no avaliador. | Sem dependência nativa. Os parâmetros ficam gravados no hash. |
| ADR-07 | **Vitest** | Suporte nativo a TS e ESM, rápido. Alternativa: Jest, que exige configuração extra de TS. | Testes com banco real, sem `fileParallelism`. |
| ADR-08 | **Biome** para lint e format | Alternativa: ESLint + Prettier (mais pacotes e configuração). | Uma ferramenta só nos gates. Regra de imports restritos entre módulos. |
| ADR-09 | **Vagas derivadas de `tickets`**, sem coluna contador | Um contador atômico exigiria sincronização em recusa e cancelamento. O roteiro proíbe "contador atualizado fora da transação". | `count` indexado por `(event_id, status)`. Fonte única de R05. |
| ADR-10 | **Lock pessimista `SELECT … FOR UPDATE` no evento**, em `READ COMMITTED` | Alternativas: `SERIALIZABLE` + retry, `INSERT … SELECT` condicional, contador. Validado empiricamente (concurrency-and-gateway.md §1.4). | Compras do mesmo evento são serializadas, o que é aceitável para o MVP. |
| ADR-11 | **Gateway modelado como outbox com `available_at`**, processado por worker com `SKIP LOCKED` | Alternativa: `setTimeout` em memória, que perde trabalho em reinício e é difícil de testar. | Sobrevive a reinício. Testável com `runOnce()`. Um gateway real usaria o mesmo `applyGatewayResult`. |
| ADR-12 | **Worker no mesmo processo do servidor** (desligável por `WORKER_ENABLED`) | Alternativa: processo separado, com um processo a mais para `up` e `down` gerenciarem. | `up` e `down` controlam um único processo Node. O `SKIP LOCKED` permite escalar para N workers sem mudar código. |
| ADR-13 | **Cascata de cancelamento síncrona**, via gancho `onEventCancelled` na transação do cancelamento | É o requisito de "em até 10 s" (R11) e evita o ciclo de dependência F02↔F03 (PRD L1). | Cancelar evento com muitos ingressos é uma transação maior. Aceitável no MVP. |
| ADR-15 | **Scripts do harness em TypeScript executado pelo Node** (`scripts/up.ts`, `down.ts`, `gates.ts`), não `.sh` | Os `npm scripts` no Windows rodam via `cmd.exe`, onde `bash` pode cair no WSL. Os scripts usam só módulos nativos, então rodam em clone limpo antes do `npm ci`. Validado em Windows na Sessão 3. | Multiplataforma (Linux, macOS, Windows). O npm é chamado via `npm_execpath`, sem shell. A letra do drive é normalizada no Windows (bug do Vitest com `a:\`). |
| ADR-16 | **Todas as dependências da stack instaladas em B0** (Sessão 3), mesmo as usadas só por F01 (`@fastify/cookie`, `@fastify/formbody`) | Se F01 e F02, em paralelo, alterassem `package.json` e `package-lock.json`, haveria conflito garantido no merge da Wave 1. | Features não adicionam dependências sem um PR de contrato. |
| ADR-14 | **Portas padrão:** app `3000`, Postgres no host `5433` (configuráveis por `.env`) | A porta 5432 está ocupada por um Postgres nativo na máquina de desenvolvimento (Sessão 0). | O README documenta as duas portas. |
| ADR-17 | **Autenticação falsa de teste em B0** (`tests/helpers/auth.ts`, header `x-test-user-id`) e **helpers de avaliação em bash** (`scripts/eval/helpers.sh`) | Na Wave 1, F02 precisa testar rotas protegidas sem F01, que roda em paralelo. Alternativa: F02 esperar F01, o que quebra o paralelismo. Os contratos de avaliação precisam de comandos curtos e reproduzíveis. | O fake só existe em `tests/`: `src/` nunca lê `x-test-user-id`. O fake reproduz a semântica de `AuthGuards` (303, 401, 403), e o contrato F02 é avaliado com o F01 real já mergeado. Os helpers exigem bash (Git Bash no Windows). |

## 2. Decisões de produto provisórias

São herdadas do PRD §13 ou novas desta sessão. Todas devem ser conferidas contra o brief original (PRD P01).

| ID | Decisão | Origem |
|---|---|---|
| D01 | A compra pela vitrine exige participante logado. `buyerEmail` vem pré-preenchido com o e-mail da conta e é editável e validado. | PRD |
| D02 | O organizador não compra ingressos. | PRD |
| D03 | Evento alheio → 404 idêntico ao de evento inexistente. | PRD |
| D04 | Um evento em `draft` pode ser cancelado. | PRD |
| D05 | Participante na área do organizador → 403. Visitante → redirecionamento para o login. | PRD |
| D06 | Evento `published` pode ser editado, respeitando R01 e R03. Evento `cancelled` não pode. | Sessão 2 |
| D07 | Mensagens da vitrine e dos formulários (web-routes.md §3). | Sessão 2 |
| D08 | Token CSRF dedicado fica fora do MVP. A mitigação é `SameSite=Lax` + checagem de `Origin`. | Sessão 2 |

## 3. Ambiguidades do brief (sem requisito inventado)

| ID | Pergunta | Tratamento atual | Impacto se o brief disser outra coisa |
|---|---|---|---|
| A01 | O visitante pode comprar pela vitrine? | D01 | A rota `POST /events/:id/purchase` deixaria de exigir login. "Meus ingressos" precisaria de outra chave. |
| A05 | Despublicar? | Fora de escopo | Nova transição `published → draft` |
| A06 | Evento cujo início já passou continua à venda? | **Sem regra no MVP:** continua vendável enquanto `published`. A Sessão 2 não inventa bloqueio. | Adicionar `starts_at > now()` em `listPublic` e no passo 1 da compra |
| A07 | `GET /api/partner/events` inclui esgotados? | Inclui, com `availableSeats: 0` | Filtro `availableSeats > 0` na rota |
| A08 | Envelope da listagem da API | Array na raiz | Embrulhar em `{ "events": [...] }`. É uma constante no serializador. |
| A09 | Ingresso da API com o e-mail do participante aparece em "Meus ingressos"? | Não (filtro por `buyer_user_id`) | `OR lower(buyer_email) = ctx.email` |
| A10 | Mensagens da vitrine | D07 | Substituir os textos (não afeta R10 nem a API) |
| A11 | Normalização do código no check-in | `trim` + maiúsculas | Comparação exata |
| A12 | `cardNumber` com espaços ou hífens, ou do tipo `number` | 422 (estrito: string `^\d{16}$`) | Normalizar antes de validar |
| A13 | Consulta de ingresso pela API é restrita ao parceiro que comprou? | Não ("qualquer canal") | Filtro por `partner_key_id` → 404 `ticket_not_found` |
| A14 | JSON malformado ou `Content-Type` errado na compra da API | 422 `invalid_request` | — (a alternativa seria 400, que não está no contrato) |
| A15 | `checkedIn` de ingresso estornado | Preservado como `true`. Não conta em "Check-ins" (definição literal de R12) | Contar check-ins históricos |
| A16 | Fuso de `startsAt` digitado em `datetime-local` (sem offset) e exibição de datas | Interpretado e exibido em `America/Sao_Paulo`. ISO com `Z` ou offset é aceito como está (F02 spec §4). | Trocar a constante de fuso (um ponto em F02) |

## 4. Itens congelados para a Wave 1

São os insumos que F01 e F02 recebem e não podem alterar:

- `AuthContext`, `OrganizerContext`, `ParticipantContext` e `AuthGuards` (contracts.md §2).
- `EventService`, `computeAvailableSeats`, `SeatQueries`, `EventCancellationRegistry` (contracts.md §3).
- Migrations 0001–0005 (data-model.md §5), aplicadas em `db/migrations/`.
- O espelho executável dos contratos em `src/shared/contracts/` e a infraestrutura de `src/shared/` (db, config, crypto, errors). Criados na Sessão 3.
- O prefixo `/organizer` protegido por hook e a resposta 404 genérica (web-routes.md, security.md).
- **Sessão 4:** `src/shared/http/html.ts`, `src/shared/contracts/validation.ts`, `EventPages` (contracts.md §3), a augmentation `request.auth`, `tests/helpers/auth.ts` e `scripts/eval/helpers.sh` (contracts.md §1.1).
- As specs, planos e contratos de avaliação em `docs/features/`. Mudanças em um contrato de avaliação seguem a mesma regra de PR de contrato (AGENTS.md §7).
