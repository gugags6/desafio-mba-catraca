# PRD — Catraca (MVP)

| Campo | Valor |
|---|---|
| Versão | 1.2 |
| Data | 2026-12-17 |
| Status | v1.1 aprovado para a Sessão 2 (Arquitetura). **v1.2 (Sessão 12):** acrescenta F06 e F07 e a Wave 4 paralela (§8.2), sem alterar F01–F05 nem IDs existentes. |
| Fonte | [`diretrizes.md`](../diretrizes.md), que contém o brief do desafio e o roteiro (confirmado pelo usuário na Sessão 3). |
| Próximo consumidor | Arquiteto (Sessão 2) → Spec Writer (Sessão 4) → implementadores e avaliadores |

## 0. Convenções

- **IDs estáveis.** Nenhum ID pode ser renumerado ou reutilizado. Um item removido fica marcado como `REMOVIDO`.
  - `Rnn`: regra de negócio do brief (R01–R13).
  - `Fnn`: feature. `Fnn-ACmm`: critério de aceite da feature.
  - `Xnn`: critério cross-feature, ligado a uma aresta do grafo (§8).
  - `E2E-nn`: cenário integrado ponta a ponta, executado na `main`.
  - `RNFnn`: requisito de entrega e não funcional.
  - `Pnn` / `Ann` / `Dnn`: pendência, ambiguidade e decisão provisória (§13).
- **Camadas citadas nos critérios:** `[UI]` frontend, `[HTTP]` rota web do produto, `[DOM]` serviço de domínio, `[DB]` PostgreSQL, `[GW]` gateway simulado e worker, `[API]` API de parceiros.
- **Linguagem normativa:** "DEVE" é obrigatório. "PODE" é opcional.
- **Valores monetários** são inteiros em centavos (`priceCents`).
- **Status de ingresso** usam os literais da API em inglês: `pending`, `confirmed`, `declined`, `cancelled`, `refunded`.

---

## 1. Visão do produto e objetivo do MVP

### 1.1 Visão

A Catraca é uma plataforma de venda de ingressos e controle de entrada em eventos:

- **organizadores** criam, publicam, gerenciam e cancelam seus eventos;
- **participantes** compram ingressos pela **vitrine** e os consultam em "Meus ingressos";
- **parceiros** revendem ingressos por uma **API HTTP** de contrato fixo;
- a entrada no evento é controlada por **check-in** com o código do ingresso.

O pagamento é processado por um **gateway assíncrono simulado**.

### 1.2 Objetivo do MVP

Entregar um produto funcional, iniciado com um único comando a partir de um clone limpo, que demonstre com evidência automatizada:

1. **Nenhuma venda acima da lotação**, nem sob concorrência (R07).
2. **Compra não bloqueante.** O ingresso nasce `pending` e reserva a vaga antes de a resposta da compra ser enviada (R06).
3. **O cancelamento do evento prevalece** sobre qualquer resposta tardia do gateway (R11).
4. **Receita calculada pelo preço histórico** gravado na compra (R03, R12).
5. **Isolamento entre organizadores no servidor**, inclusive por acesso direto à URL (R13).
6. **Uma única regra de negócio para os dois canais.** A vitrine e a API de parceiros usam o mesmo serviço de domínio.

O MVP também precisa demonstrar o **processo SDD em modo agente**: PRD → spec, plano e contrato por feature → implementação por PRs, com pelo menos uma wave paralela → avaliação independente → fluxo integrado na `main`.

### 1.3 Requisitos de entrega e não funcionais

| ID | Requisito | Verificação |
|---|---|---|
| RNF01 | Clone limpo sobe banco, migrations, seed e aplicação com **um comando** (sugerido: `npm run up`). | Executar em uma pasta nova após `git clone`. |
| RNF02 | Um comando derruba os processos e containers iniciados pelo projeto (sugerido: `npm run down`). | Após o `down`, `docker ps` não mostra containers do projeto e as portas do projeto estão livres. |
| RNF03 | Um comando executa os gates: lint, typecheck e testes automatizados (sugerido: `npm run gates`). | Saída do comando com código 0. |
| RNF04 | A seed é **idempotente** e cria: organizador A, organizador B, um participante e uma chave de parceiro documentada. | Rodar a seed 2× não duplica registros nem falha. |
| RNF05 | O modo padrão usa o **gateway simulado**. Nenhuma chave real de pagamento é necessária. | Clone limpo sem segredos funciona. |
| RNF06 | O banco é PostgreSQL em Docker Compose. | `docker compose ps`. |
| RNF07 | Os pré-requisitos do avaliador são apenas Docker, Git e Node.js LTS. Os scripts funcionam em Linux e macOS. | Scripts POSIX com LF, garantido por `.gitattributes`. |
| RNF08 | O modo padrão respeita os tempos do gateway definidos em F03. Atraso reduzido só é permitido por configuração explícita de teste. | Inspeção de configuração mais o teste E2E-07. |
| RNF09 | Artefatos SDD: PRD, e spec/plano/contrato por feature, relatórios de avaliação independentes e imutáveis, `docs/project-state.json`, `AGENTS.md` e `CLAUDE.md`. | Existência dos arquivos e auditoria da Sessão 11. |
| RNF10 | Pelo menos **uma wave paralela** com duas ou mais features em branches distintas, integradas por PRs visíveis no GitHub. | Links dos PRs no README e commits sobrepostos no tempo. |
| RNF11 | Quem implementa não avalia. A feature só é considerada pronta com relatório independente aprovado **e** fluxo integrado na `main`. | `docs/features/*/evaluations/`, `docs/evaluations/`. |
| RNF12 | Senhas são armazenadas com hash seguro. Credenciais de parceiro são armazenadas de forma segura (hash) quando aplicável. | Consulta ao banco. |
| RNF13 | README com instruções, credenciais seed, URLs, chave de parceiro, mapa de artefatos e links dos PRs. | Auditoria da Sessão 11. |

---

## 2. Atores e permissões

| Ator | Descrição | Autenticação |
|---|---|---|
| **Visitante** | Pessoa não autenticada. | Nenhuma. |
| **Participante** | Usuário que se cadastrou pela vitrine. | Sessão web (e-mail e senha). |
| **Organizador** | Dono de eventos. **Não há cadastro público.** Contas vêm da seed. | Sessão web (e-mail e senha). |
| **Parceiro** | Sistema externo que revende ingressos. | Header `X-Api-Key`. |
| **Gateway simulado** | Processo interno (worker) que aprova ou recusa pagamentos com atraso. | Interno, sem acesso HTTP público. |

### 2.1 Matriz de permissões

Legenda: ✅ permitido · ❌ negado pelo servidor · 🔒 apenas sobre eventos próprios (R13).

| Ação | Visitante | Participante | Organizador | Parceiro |
|---|:-:|:-:|:-:|:-:|
| Ver vitrine (eventos `published` e não cancelados) | ✅ | ✅ | ✅ | — |
| Ver detalhe de evento publicado na vitrine | ✅ | ✅ | ✅ | — |
| Cadastrar-se como participante | ✅ | — | — | — |
| Login / logout | ✅ (login) | ✅ | ✅ | — |
| Comprar ingresso pela vitrine | ❌ redireciona ao login (D01) | ✅ | ❌ (D02) | — |
| Ver "Meus ingressos" | ❌ | ✅ (somente os próprios) | ❌ | — |
| Acessar a área do organizador (qualquer página ou endpoint) | ❌ | ❌ | ✅ | — |
| Criar evento | ❌ | ❌ | ✅ (vira dono) | — |
| Editar, publicar ou cancelar evento | ❌ | ❌ | 🔒 | — |
| Página de gestão, painel e check-in do evento | ❌ | ❌ | 🔒 | — |
| Lista de ingressos do evento na gestão (F06) | ❌ | ❌ | 🔒 | — |
| Buscar e filtrar eventos da vitrine em `/search` (F07) | ✅ | ✅ | ✅ | — |
| `GET /api/partner/events` | — | — | — | ✅ com chave válida |
| `POST /api/partner/events/{eventId}/purchases` | — | — | — | ✅ com chave válida |
| `GET /api/partner/tickets/{ticketId}` | — | — | — | ✅ com chave válida (qualquer canal) |

**Toda negação é aplicada no servidor.** Esconder links ou botões no frontend não conta como controle de acesso. Acesso de organizador a evento de outro organizador retorna **a mesma resposta de evento inexistente (404)**, sem nome, números, ingressos ou qualquer outro dado do evento (D03).

---

## 3. Glossário e estados

### 3.1 Glossário

| Termo | Definição |
|---|---|
| **Evento** | Item à venda. Tem dono (organizador), nome, data/hora de início (`startsAt`), local, lotação e preço vigente. |
| **Lotação** (`capacity`) | Número máximo de vagas do evento. Inteiro ≥ 1. |
| **Vaga ocupada** | Ingresso do evento com status `pending` ou `confirmed` (R05). |
| **Vagas disponíveis** (`availableSeats`) | `capacity − vagas ocupadas` se o evento não está cancelado. **0** se está cancelado (R05). Regra única para vitrine, painel e API. |
| **Vitrine** | Área pública que lista eventos `published` e não cancelados e permite a compra. |
| **Área do organizador** | Conjunto de páginas e endpoints restritos ao papel de organizador. |
| **Página de gestão** | Página própria de um evento, com URL exclusiva, que reúne edição, publicação, cancelamento, painel e check-in (R04). |
| **Compra** | Pedido de exatamente **um** ingresso, por um dos canais (`web` ou `partner`). |
| **Ingresso** (`Ticket`) | Resultado de uma compra aceita. Tem código único, status, `priceCents` histórico, canal, `buyerEmail` e flag `checkedIn`. |
| **Código** (`code`) | Identificador único do ingresso, apresentado no check-in (R09). |
| **Preço vigente** | `priceCents` atual do evento. Vale somente para compras futuras. |
| **Preço histórico** | `priceCents` gravado no ingresso no instante da compra. É a base da receita (R03, R12). |
| **Gateway simulado** | Simulador de pagamento que decide aprovação ou recusa e o atraso pelo final do cartão (F03). |
| **Job de pagamento** | Registro persistido, criado na mesma transação do ingresso, que o worker processa (padrão outbox). |
| **Resposta tardia** | Resultado do gateway que chega depois de o ingresso ter saído de `pending` (por exemplo, por cancelamento do evento). Não pode alterar o ingresso (R11). |
| **Check-in** | Validação do código na entrada. Marca `checkedIn = true`. **Não é um status.** |
| **Estorno** | Transição `confirmed → refunded` causada pelo cancelamento do evento. |
| **Painel** | Métricas do evento na página de gestão (R12). |
| **Chave de parceiro** | Valor enviado em `X-Api-Key` que identifica um parceiro autorizado. |

### 3.2 Estados do evento

| Estado | Visível na vitrine e na API? | Aceita compras? | Editável? |
|---|:-:|:-:|:-:|
| `draft` | ❌ | ❌ | ✅ |
| `published` | ✅ | ✅ (se houver vaga) | ✅ (com restrições de R01 e R03) |
| `cancelled` | ❌ | ❌ | ❌ (terminal, irreversível) |

| Transição | Permitida? |
|---|---|
| `draft → published` | ✅ (publicar) |
| `published → cancelled` | ✅ (cancelar: dispara a cascata de R11) |
| `draft → cancelled` | ✅ (D04) |
| `cancelled → *` | ❌ nunca (R11) |
| `published → draft` | ❌ (não previsto no brief, ver A05) |

### 3.3 Estados do ingresso

| Status | Significado | Ocupa vaga? | Terminal? |
|---|---|:-:|:-:|
| `pending` | Compra aceita, aguardando o gateway. | ✅ | ❌ |
| `confirmed` | Pagamento aprovado. Pode ter `checkedIn = true`. | ✅ | ❌ (só pode virar `refunded`) |
| `declined` | Pagamento recusado. A vaga foi liberada. | ❌ | ✅ |
| `cancelled` | Estava `pending` quando o evento foi cancelado. | ❌ | ✅ |
| `refunded` | Estava `confirmed` quando o evento foi cancelado (estornado). | ❌ | ✅ |

**Matriz de transições permitidas.** Qualquer transição fora desta lista DEVE ser rejeitada pelo domínio por atualização condicional no banco.

| De → Para | Gatilho | Condição |
|---|---|---|
| `pending → confirmed` | Gateway aprova | Ingresso ainda está `pending` **e** o evento não está cancelado. |
| `pending → declined` | Gateway recusa | Ingresso ainda está `pending`. |
| `pending → cancelled` | Cancelamento do evento | Na transação do cancelamento. |
| `confirmed → refunded` | Cancelamento do evento | Na transação do cancelamento. Preserva `checkedIn`. |
| `checkedIn: false → true` | Check-in | Status `confirmed`, evento não cancelado e `checkedIn = false` (atômico). |

---

## 4. Regras de negócio (do brief)

| Regra | Enunciado (resumo fiel ao roteiro) | Detalhamento operacional |
|---|---|---|
| R01 | O evento tem dados obrigatórios. O início deve estar no futuro ao criar e ao editar. | Nome, data/hora de início, local, lotação inteira ≥ 1 e preço > 0. `startsAt` > agora, pelo relógio do servidor, na criação e em toda edição. |
| R02 | O evento nasce como rascunho. Somente evento publicado e não cancelado aparece e aceita compras. | Vale para a vitrine (lista e detalhe por URL direta) e para a API de parceiros. |
| R03 | A lotação não pode ficar abaixo das vagas ocupadas. O preço novo só vale para compras futuras. | A edição que reduz `capacity` abaixo de `pending + confirmed` é rejeitada. `priceCents` dos ingressos existentes nunca muda. |
| R04 | Cada evento tem página própria de gestão. | URL exclusiva por evento, por exemplo `/organizer/events/{id}`. |
| R05 | Pendentes e confirmados ocupam vagas. Evento cancelado tem zero vagas disponíveis. | Fórmula única de `availableSeats` (§3.1). |
| R06 | A compra é de um ingresso, nasce pendente, ocupa vaga e responde sem esperar o gateway. | Resposta enviada antes de qualquer resultado do gateway (atraso mínimo de 2 s). |
| R07 | Sem vaga, a compra é recusada. A concorrência nunca pode ultrapassar a lotação. | Decisão de disponibilidade e criação do ingresso na **mesma transação**, com bloqueio do evento (por exemplo `SELECT … FOR UPDATE`). |
| R08 | A aprovação confirma. A recusa declina e libera a vaga. | Transições condicionais da §3.3. |
| R09 | O ingresso tem código único. O participante vê evento, status e código. | Restrição `UNIQUE` no banco e página "Meus ingressos". |
| R10 | O check-in valida código, evento, cancelamento, confirmação e uso, **nesta ordem**. | Mensagens exatas em F04. |
| R11 | O cancelamento é irreversível. Confirmados são estornados e pendentes cancelados **em até 10 segundos**. Respostas tardias não alteram esses estados. | Cascata executada na transação do cancelamento. O worker aplica resultado apenas com `WHERE status = 'pending'` e evento não cancelado. |
| R12 | O painel contabiliza confirmados, pendentes, check-ins, vagas, receita e estornados conforme o brief. | Definições exatas em F04. Receita = Σ `priceCents` **histórico** dos `confirmed`. |
| R13 | O organizador só acessa e opera seus eventos. Participante e visitante não acessam a área de organizador. | Autorização no servidor em toda rota, inclusive por acesso direto à URL. |

---

## 5. Visão geral das features

| ID | Feature | Responsabilidade | Módulos (proposta) | Wave |
|---|---|---|---|---|
| **B0** | Fundação *(não é feature de produto)* | Arquitetura, contratos compartilhados, esquema do banco, harness, seed, `AGENTS.md`. | `src/shared`, `db/`, `scripts/` | 0 |
| **F01** | Identity & Access | Cadastro e login de participante, login de organizador, sessão, papéis, guardas de rota no servidor. | `src/modules/identity` | 1 |
| **F02** | Event Management | Ciclo de vida do evento, vitrine pública, página de gestão, regra R05 e gancho de cancelamento. | `src/modules/events` | 1 |
| **F03** | Purchase & Ticket Lifecycle | Compra atômica, ingresso, preço histórico, gateway simulado e worker, cascata de cancelamento, "Meus ingressos". | `src/modules/tickets`, `src/modules/payments` | 2 |
| **F04** | Check-in & Dashboard | Check-in com ordem e mensagens exatas, métricas do painel. | `src/modules/checkin`, `src/modules/dashboard` | 3 |
| **F05** | Partner API | As três rotas fixas, autenticação por `X-Api-Key`, erros exatos. | `src/modules/partner-api` | 3 |
| **F06** | Event Tickets | Lista dos ingressos do evento (ambos os canais) na página de gestão, com filtro por status. Somente leitura. | `src/modules/event-tickets` | 4 |
| **F07** | Showcase Search | Busca e filtros dos eventos da vitrine (texto, período, "com vagas") em `/search`. Somente leitura. | `src/modules/showcase-search` | 4 |

**B0** é pré-requisito de todas as features. É produzida nas Sessões 2 e 3 (arquitetura e harness) e entregue na `main` antes da Wave 1. Ela congela:

- os contratos TypeScript entre módulos;
- o esquema das tabelas `users`, `events`, `tickets`, `payment_jobs` e `partner_api_keys`;
- os scripts `up`, `down` e `gates`;
- a seed.

---

## 6. Features

### F01 — Identity & Access

**Objetivo.** Identificar quem usa o sistema e garantir, no servidor, que cada papel acesse apenas o que lhe é permitido.

**Escopo — inclui:**
- cadastro de participante (nome, e-mail, senha) e login/logout de participante e organizador;
- sessão web (por exemplo, cookie de sessão `httpOnly`) e senha com hash seguro;
- guardas de rota no servidor: `requireAuth` e `requireRole('organizer' | 'participant')`, aplicadas a páginas e endpoints;
- páginas de cadastro, login e logout.

**Escopo — não inclui:**
- cadastro público de organizador;
- recuperação de senha e login social;
- verificação de propriedade de evento (é aplicada por F02 e F04 a partir do `AuthContext`);
- chave de parceiro (pertence a F05).

**Provides:**
- `P-F01-1` — tipo `AuthContext { userId, role: 'participant' | 'organizer', name, email }`, disponível em toda requisição autenticada.
- `P-F01-2` — guardas `requireAuth`, `requireRole(role)`. Visitante → redireciona ao login (página) ou 401 (endpoint JSON). Papel errado → 403 (D05).
- `P-F01-3` — rotas e páginas `/signup`, `/login` e `/logout` (os caminhos finais são definidos na Sessão 2).
- `P-F01-4` — utilitário de hash de senha, usado também pela seed. **Implementado em B0** (`src/shared/crypto/password.ts`, Sessão 3). F01 o consome.

**Consumes:**
- B0: tabela `users`, configuração de sessão, seed dos organizadores A e B e do participante.

**Regras relacionadas:** R13 (papéis e bloqueio da área de organizador), R09 (identidade do participante para "Meus ingressos").

**Critérios de aceite:**

| ID | Critério | Camadas |
|---|---|---|
| F01-AC01 | Um cadastro com nome, e-mail válido e senha cria um usuário com papel `participant`. A senha gravada no banco **não** é o texto puro e é um hash verificável. | UI, HTTP, DB |
| F01-AC02 | O cadastro com e-mail já existente é rejeitado (comparação sem diferenciar maiúsculas) e não cria um segundo registro. | HTTP, DB |
| F01-AC03 | O cadastro com nome vazio, e-mail inválido ou senha vazia é rejeitado **pelo backend** em uma requisição HTTP direta, sem passar pelo formulário. Nenhum registro é criado. | HTTP, DB |
| F01-AC04 | Login com as credenciais seed do organizador A, do organizador B e do participante funciona. Senha errada é rejeitada com mensagem genérica, sem indicar se o e-mail existe. | UI, HTTP |
| F01-AC05 | Após o logout, uma nova requisição com o cookie anterior a uma rota protegida é negada. | HTTP |
| F01-AC06 | Um visitante que acessa diretamente qualquer URL da área do organizador (página e endpoint) é redirecionado ao login ou recebe 401, e o corpo da resposta não contém dados de eventos. | HTTP |
| F01-AC07 | Um participante autenticado que acessa diretamente qualquer URL da área do organizador recebe 403, sem dados de eventos. | HTTP |
| F01-AC08 | Não existe rota de cadastro de organizador. Um cadastro com o campo `role=organizer` injetado no corpo cria, no máximo, um `participant`. | HTTP, DB |

### F02 — Event Management

**Objetivo.** Permitir que o organizador crie e gerencie o ciclo de vida dos seus eventos, e expor na vitrine somente os eventos publicados e não cancelados.

**Escopo — inclui:**
- criar evento (nasce `draft`), editar, publicar e cancelar (irreversível);
- listar os eventos do próprio organizador;
- página de gestão com URL própria (R04), com áreas onde F04 adiciona o painel e o check-in;
- vitrine pública: lista e detalhe;
- função única de vagas disponíveis (R05);
- gancho transacional de cancelamento, consumido por F03.

**Escopo — não inclui:**
- compra e ingressos (F03);
- cascata dos ingressos no cancelamento (F03, via gancho);
- painel e check-in (F04);
- exclusão de evento.

**Provides:**
- `P-F02-1` — `EventService`: `create`, `update`, `publish`, `cancel`, `getForOwner(ctx, id)`, `listForOwner(ctx)`, `listPublic()`, `getPublic(id)`. Os métodos de gestão recebem o `AuthContext` e **filtram pelo dono na consulta**. Evento de outro dono é tratado como inexistente.
- `P-F02-2` — `computeAvailableSeats(capacity, occupied, isCancelled)` e a consulta `countOccupiedSeats(tx, eventId)` (`pending + confirmed`). É a **fonte única de R05** para F03, F04 e F05.
- `P-F02-3` — registro `onEventCancelled(handler)`. Os handlers executam **dentro da mesma transação** que marca o evento como `cancelled`. Se um handler falhar, o evento continua não cancelado.
- `P-F02-4` — rota da página de gestão `/organizer/events/{id}` (o caminho final é definido na Sessão 2), com áreas de extensão para F04.
- `P-F02-5` — modelo de leitura `Event { id, ownerId, name, startsAt, venue, capacity, priceCents, status }`.

**Consumes:**
- F01: `AuthContext` e `requireRole('organizer')` (`P-F01-1`, `P-F01-2`);
- B0: tabelas `events` e `tickets` (somente leitura de `tickets`, para R03 e R05).

**Regras relacionadas:** R01, R02, R03, R04, R05, R11 (irreversibilidade), R13.

**Critérios de aceite:**

| ID | Critério | Camadas |
|---|---|---|
| F02-AC01 | Um organizador cria um evento válido. Ele é gravado com `status = draft` e `ownerId` igual ao organizador logado, e **não** aparece na vitrine. | UI, HTTP, DB |
| F02-AC02 | A criação é rejeitada pelo backend, em requisição direta e sem gravar nada no banco, para cada caso: nome vazio, local vazio, `startsAt` ausente, no passado ou igual a agora, lotação não inteira, lotação < 1, preço ≤ 0. Um teste por caso. | HTTP, DOM, DB |
| F02-AC03 | A edição que coloca `startsAt` no passado é rejeitada (R01 na edição). A edição válida persiste. | HTTP, DB |
| F02-AC04 | Ao publicar, o evento aparece na lista e no detalhe da vitrine. Um `draft` acessado por URL direta na vitrine retorna "não encontrado". | UI, HTTP |
| F02-AC05 | Ao cancelar, o evento some da vitrine. Depois do cancelamento, publicar, editar ou cancelar de novo é rejeitado e o status continua `cancelled` (irreversível). | HTTP, DB |
| F02-AC06 | Com 3 ingressos ocupando vaga (fixture no banco: 2 `pending` e 1 `confirmed`, mais 1 `declined`), reduzir a lotação para 2 é rejeitado, e reduzir para 3 é aceito. | HTTP, DB |
| F02-AC07 | Alterar o preço do evento não modifica `priceCents` de nenhum ingresso existente (fixture no banco antes e depois). | HTTP, DB |
| F02-AC08 | A listagem da gestão do organizador A contém somente eventos de A. | HTTP |
| F02-AC09 | Cada evento tem uma página de gestão em URL própria, que mostra os dados daquele evento ao seu dono. | UI, HTTP |
| F02-AC10 | O organizador B, acessando por URL direta a página de gestão e cada endpoint de edição, publicação e cancelamento de um evento de A, recebe 404 idêntico ao de evento inexistente. O corpo não contém nome nem números do evento, e o evento de A fica inalterado no banco. | HTTP, DB |
| F02-AC11 | `computeAvailableSeats` (teste unitário e teste com banco): `capacity − (pending + confirmed)`. `declined`, `cancelled` e `refunded` não contam. Evento cancelado → 0. | DOM, DB |
| F02-AC12 | Se um handler registrado em `onEventCancelled` lança erro, a transação inteira é desfeita e o evento continua `published`. | DOM, DB |

### F03 — Purchase & Ticket Lifecycle

**Objetivo.** Vender exatamente um ingresso por compra, sem jamais ultrapassar a lotação, sem bloquear a resposta pelo gateway, e manter o ciclo de vida do ingresso consistente diante de pagamentos assíncronos e cancelamentos.

**Escopo — inclui:**
- `PurchaseService` compartilhado pelos canais `web` e `partner`;
- validação de entrada;
- reserva atômica da vaga;
- ingresso `pending` com `priceCents` histórico e código único;
- job de pagamento na mesma transação (outbox);
- worker e gateway simulado;
- transições condicionais;
- handler de cancelamento (cascata de R11);
- interface de compra na vitrine;
- página "Meus ingressos".

**Escopo — não inclui:**
- check-in e painel (F04);
- rotas HTTP de parceiro (F05);
- gateway real e estorno financeiro real.

**Gateway simulado (modo padrão):**

| Final do cartão | Resultado | Atraso |
|---|---|---|
| `0001` | aprovado → `confirmed` | 2–5 s |
| `0002` | recusado → `declined` | 2–5 s |
| `0003` | aprovado → `confirmed` | 30–40 s |
| `0004` | recusado → `declined` | 30–40 s |
| qualquer outro | recusado → `declined` | 2–5 s |

Atraso reduzido é permitido **somente** por variável de ambiente de teste. O padrão respeita a tabela (RNF08).

**Provides:**
- `P-F03-1` — `PurchaseService.purchase({ eventId, buyerEmail, cardNumber, channel: 'web' | 'partner', buyerUserId? })`:
  - sucesso: `{ ticketId, code, status: 'pending' }`;
  - erros de domínio tipados, avaliados nesta ordem: `InvalidRequest` → `EventNotAvailable` → `SoldOut`.
- `P-F03-2` — `TicketService`: `getById(ticketId)` (qualquer canal) e `listForParticipant(ctx)`.
- `P-F03-3` — transições condicionais: `applyGatewayResult(ticketId, approved)`, que só altera ingresso `pending` de evento não cancelado.
- `P-F03-4` — handler registrado em `onEventCancelled`: `confirmed → refunded` e `pending → cancelled`, na transação do cancelamento.
- `P-F03-5` — worker que processa `payment_jobs` persistidos, retomando jobs pendentes após um reinício.
- `P-F03-6` — modelo `Ticket { id, eventId, code, status, priceCents, channel, buyerEmail, buyerUserId?, checkedIn, createdAt }`.

**Consumes:**
- F02: `getPublic` e estado do evento, `countOccupiedSeats` e `computeAvailableSeats` (`P-F02-2`), `onEventCancelled` (`P-F02-3`), preço vigente;
- F01: `AuthContext` do participante (`P-F01-1`, `P-F01-2`);
- B0: tabelas `tickets` e `payment_jobs`, restrição `UNIQUE(code)`.

**Regras relacionadas:** R03 (preço histórico), R05, R06, R07, R08, R09, R11, R12 (base `priceCents`).

**Critérios de aceite:**

| ID | Critério | Camadas |
|---|---|---|
| F03-AC01 | Uma compra válida em evento publicado responde **antes de qualquer resultado do gateway** (tempo de resposta < 2 s, o atraso mínimo do gateway) com `status = pending`. Ao responder, já existem no banco o ingresso `pending` e o `payment_job` correspondente. | UI, HTTP, DOM, DB |
| F03-AC02 | Cada compra cria exatamente um ingresso. Não existe parâmetro de quantidade. | DOM, DB |
| F03-AC03 | Cartão com 15 dígitos, 17 dígitos, letras ou vazio, ou e-mail inválido, é rejeitado **antes** de criar o ingresso. As contagens de `tickets` e `payment_jobs` não mudam. | DOM, DB |
| F03-AC04 | Compra em evento inexistente, `draft` ou `cancelled` → `EventNotAvailable`, sem ingresso criado. | DOM, DB |
| F03-AC05 | Pendente ocupa vaga: com lotação 1 e um ingresso `pending`, a compra seguinte → `SoldOut`. | DOM, DB |
| F03-AC06 | **Concorrência (R07):** 30 compras **disparadas simultaneamente**, por HTTP real e contra o PostgreSQL real, em evento de lotação 5 → exatamente **5 aceitas e 25 `SoldOut`**, e no banco `pending + confirmed = 5`. Executado em **pelo menos 2 rodadas com eventos novos**. Teste sequencial não satisfaz este critério. | HTTP, DOM, DB |
| F03-AC07 | Gateway: cada final de cartão da tabela produz o status e a faixa de atraso esperados. No modo padrão, o tempo entre a compra e a mudança de status é medido. | GW, DB |
| F03-AC08 | Recusa libera vaga: lotação 1, compra com final `0002` → `declined`. Uma nova compra em seguida é aceita. | GW, DOM, DB |
| F03-AC09 | Preço histórico: compra com preço 10000, organizador altera para 20000, nova compra. Os ingressos têm `priceCents` 10000 e 20000, respectivamente. | HTTP, DB |
| F03-AC10 | Códigos únicos: restrição `UNIQUE` no banco, e N compras geram N códigos distintos. | DB |
| F03-AC11 | "Meus ingressos": o participante vê os próprios ingressos, com nome do evento, status e código, e não vê ingressos de outros. O status exibido reflete a decisão do gateway após o processamento. | UI, HTTP, DB |
| F03-AC12 | Cascata de cancelamento: ao cancelar o evento, `confirmed → refunded` e `pending → cancelled` (os `declined` ficam inalterados), na mesma transação do cancelamento. O efeito é observável em ≤ 10 s, e na prática imediatamente. | DOM, DB |
| F03-AC13 | **Resposta tardia (R11):** compra com final `0003` (aprova em 30–40 s), evento cancelado logo em seguida, ingresso vira `cancelled`. Depois que o gateway responde, o ingresso **continua `cancelled`** e o job é marcado como descartado, sem erro. O mesmo vale para o final `0004`. | GW, DOM, DB |
| F03-AC14 | **Corrida cancelamento × worker:** o cancelamento e a aplicação do resultado do gateway são executados em paralelo, repetidas vezes. Em todas as repetições nenhum ingresso termina `confirmed` em evento `cancelled`. | GW, DOM, DB |
| F03-AC15 | Outbox: com um job pendente e a aplicação reiniciada, o job é processado após o reinício e o ingresso sai de `pending`. | GW, DB |
| F03-AC16 | Transições fora da matriz da §3.3 (por exemplo `declined → confirmed`, `refunded → confirmed`, `cancelled → confirmed`) são rejeitadas pelo domínio (teste unitário e teste com banco). | DOM, DB |
| F03-AC17 | Um visitante que tenta comprar pela vitrine é redirecionado ao login. A compra feita por um participante grava `channel = web` e `buyerUserId`. | UI, HTTP, DB |

### F04 — Check-in & Dashboard

**Objetivo.** Controlar a entrada no evento pelo código do ingresso, com ordem e mensagens exatas, e exibir métricas confiáveis do evento.

**Escopo — inclui:**
- tela de check-in na página de gestão;
- `CheckinService` atômico;
- `DashboardService` com as definições de R12;
- exibição do painel na página de gestão.

**Escopo — não inclui:**
- leitura de QR code e check-in offline;
- desfazer check-in.

**Check-in — ordem e mensagens exatas (R10):**

| Ordem | Condição | Mensagem exata |
|---|---|---|
| 1 | O código não existe, ou pertence a outro evento | `Ingresso inválido para este evento` |
| 2 | O evento está cancelado | `Evento cancelado` |
| 3 | O ingresso não está `confirmed` | `Ingresso não confirmado` |
| 4 | O ingresso já passou pelo check-in | `Ingresso já utilizado` |
| 5 | Caso contrário (marca `checkedIn = true`) | `Entrada liberada` |

**Painel — definições exatas (R12):**

| Métrica | Definição |
|---|---|
| Confirmados | Ingressos `confirmed`, **inclusive** os que já fizeram check-in. |
| Pendentes | Ingressos `pending`. |
| Check-ins | Ingressos `confirmed` com `checkedIn = true`. |
| Vagas disponíveis | `computeAvailableSeats` (R05). 0 se o evento está cancelado. |
| Receita | Σ `priceCents` **histórico** dos ingressos `confirmed`. `refunded` não conta. |
| Estornados | Ingressos `refunded`. |

As métricas incluem ingressos de **ambos os canais** (`web` e `partner`). Check-in não é status.

**Provides:**
- `P-F04-1` — `CheckinService.checkIn(ctx, eventId, code)` → `{ ok: boolean, message }`, com uma das cinco mensagens.
- `P-F04-2` — `DashboardService.getMetrics(ctx, eventId)` → `{ confirmed, pending, checkIns, availableSeats, revenueCents, refunded }`.
- `P-F04-3` — componentes de painel e check-in na página de gestão de F02.

**Consumes:**
- F01: `requireRole('organizer')`, `AuthContext`;
- F02: `getForOwner` (propriedade), estado do evento, `computeAvailableSeats`, áreas de extensão da página de gestão (`P-F02-4`);
- F03: modelo `Ticket` (status, `priceCents`, `checkedIn`, `eventId`, `code`) (`P-F03-6`).

**Regras relacionadas:** R04, R05, R10, R12, R13.

**Critérios de aceite:**

| ID | Critério | Camadas |
|---|---|---|
| F04-AC01 | Código inexistente → `Ingresso inválido para este evento`. | UI, HTTP, DOM |
| F04-AC02 | Código válido de **outro evento**, inclusive de outro evento do mesmo organizador → `Ingresso inválido para este evento`. | HTTP, DOM, DB |
| F04-AC03 | Evento cancelado, com ingresso dele (`refunded` ou `cancelled`) → `Evento cancelado`. | HTTP, DOM, DB |
| F04-AC04 | Ingresso `pending` ou `declined` em evento ativo → `Ingresso não confirmado`. | HTTP, DOM, DB |
| F04-AC05 | Segundo check-in do mesmo ingresso `confirmed` → `Ingresso já utilizado`. | HTTP, DOM, DB |
| F04-AC06 | Ingresso `confirmed` sem check-in → `Entrada liberada`, e `checkedIn = true` no banco. | UI, HTTP, DB |
| F04-AC07 | **Precedência:** quando várias condições valem ao mesmo tempo, vence a de menor ordem. Por exemplo, código de outro evento cancelado → mensagem 1; ingresso `refunded` que já tinha check-in, em evento cancelado → mensagem 2. | DOM, DB |
| F04-AC08 | **Check-in concorrente:** 2 ou mais requisições simultâneas com o mesmo código `confirmed` → exatamente uma `Entrada liberada`, e as demais `Ingresso já utilizado`. | HTTP, DB |
| F04-AC09 | Painel em um cenário roteirizado (2 `confirmed`, um deles com check-in; 1 `pending`; 1 `declined`; lotação 10; preços históricos diferentes) → confirmados 2, pendentes 1, check-ins 1, vagas 7, receita igual à soma dos 2 `priceCents` históricos (≠ preço vigente × 2). | HTTP, DOM, DB |
| F04-AC10 | Painel após o cancelamento do mesmo cenário → confirmados 0, pendentes 0, check-ins 0, vagas 0, receita 0, estornados 2. | HTTP, DOM, DB |
| F04-AC11 | O organizador B não acessa o painel nem executa check-in em evento de A por URL ou endpoint direto: 404 sem dados. Nenhum `checkedIn` é alterado. | HTTP, DB |
| F04-AC12 | A receita usa o `priceCents` gravado no ingresso: alterar o preço do evento depois das compras não muda a receita. | DB, DOM |

### F05 — Partner API

**Objetivo.** Permitir que parceiros listem eventos, comprem e consultem ingressos por um **contrato HTTP fixo**, usando as mesmas regras de domínio da vitrine.

**Escopo — inclui:**
- as três rotas abaixo;
- autenticação por `X-Api-Key` (com chave armazenada como hash);
- mapeamento dos erros de domínio para os status e corpos exatos.

**Escopo — não inclui:**
- cadastro ou rotação de chaves pela interface (a chave vem da seed);
- rate limiting, webhooks e paginação.

**Contrato fixo.** Não alterar caminhos, nomes de campos, status HTTP nem códigos de erro.

| Método | Rota | Sucesso | Erros |
|---|---|---|---|
| GET | `/api/partner/events` | 200: eventos `published` e não cancelados, cada um com `id`, `name`, `startsAt`, `priceCents` e `availableSeats` | 401 |
| POST | `/api/partner/events/{eventId}/purchases` | 202 `{"ticketId":"…","code":"…","status":"pending"}` | 401, 422, 404, 409 |
| GET | `/api/partner/tickets/{ticketId}` | 200 com `ticketId`, `code`, `eventId`, `status` e `checkedIn` | 401, 404 |

| Situação | Status | Corpo exato |
|---|---|---|
| `X-Api-Key` ausente ou inválida (em **todas** as rotas) | 401 | `{"error":"unauthorized"}` |
| Corpo inválido (`buyerEmail` inválido ou `cardNumber` sem exatamente 16 dígitos) | 422 | `{"error":"invalid_request"}` |
| Evento inexistente, `draft` ou cancelado | 404 | `{"error":"event_not_available"}` |
| Sem vaga | 409 | `{"error":"sold_out"}` |
| Ingresso inexistente | 404 | `{"error":"ticket_not_found"}` |

**Ordem de validação da compra:** autenticação → corpo (422) → evento (404) → vaga (409) → 202.

**Provides:**
- `P-F05-1` — as três rotas HTTP acima, exatamente como especificado.

**Consumes:**
- F02: `listPublic`, `computeAvailableSeats` (`P-F02-1`, `P-F02-2`);
- F03: `PurchaseService.purchase` com `channel = 'partner'`, e `TicketService.getById` (`P-F03-1`, `P-F03-2`);
- B0: tabela `partner_api_keys` e chave seed.

**Regras relacionadas:** R02, R05, R06, R07, R09, R11 (via estados), mais o contrato fixo da API.

**Critérios de aceite:**

| ID | Critério | Camadas |
|---|---|---|
| F05-AC01 | As três rotas, sem header, com chave vazia ou com chave inválida → 401 `{"error":"unauthorized"}`. São 9 combinações testadas. | API |
| F05-AC02 | `GET /api/partner/events` com chave válida lista somente eventos `published` e não cancelados, com exatamente os campos `id`, `name`, `startsAt`, `priceCents` e `availableSeats`. `draft` e `cancelled` não aparecem. | API, DB |
| F05-AC03 | `availableSeats` da API é igual ao valor de `computeAvailableSeats` e ao do painel (F04) para o mesmo evento, com `pending` e `declined` presentes. | API, DOM, DB |
| F05-AC04 | `POST …/purchases` válido → 202 com exatamente `ticketId`, `code` e `status: "pending"`. O ingresso no banco tem `channel = partner`. | API, DB |
| F05-AC05 | Corpo inválido → 422 `{"error":"invalid_request"}`, nos casos de e-mail inválido, cartão com 15, 17 ou não numérico, e campos ausentes. Nenhum ingresso criado. | API, DB |
| F05-AC06 | Evento inexistente, `draft` ou cancelado → 404 `{"error":"event_not_available"}`. | API |
| F05-AC07 | **Precedência:** corpo inválido em evento inexistente → 422, e não 404. Corpo válido em evento esgotado e cancelado → 404, e não 409. | API |
| F05-AC08 | Evento esgotado → 409 `{"error":"sold_out"}`. | API, DB |
| F05-AC09 | `GET /api/partner/tickets/{id}` retorna `ticketId`, `code`, `eventId`, `status` e `checkedIn` para ingresso do canal `partner` **e** do canal `web`. | API, DB |
| F05-AC10 | Ingresso inexistente (UUID válido ou id malformado) → 404 `{"error":"ticket_not_found"}`. | API |
| F05-AC11 | A rota de compra chama `PurchaseService.purchase`, verificável por inspeção do código e por teste. Não existe lógica de lotação no módulo `partner-api`. | DOM |
| F05-AC12 | A chave de parceiro não está em texto puro no banco. | DB |

### F06 — Event Tickets

**Objetivo.** Dar ao organizador a lista dos ingressos de cada evento seu, na própria página de gestão, para conferir compras, status, check-ins e o preço pago em cada ingresso.

**Escopo — inclui:**
- seção "Ingressos" na página de gestão `/organizer/events/:id` (R04);
- todos os ingressos do evento, de **ambos os canais** (`web` e `partner`), com código, canal, e-mail do comprador, status, check-in, preço histórico e data da compra;
- filtro por status pelo parâmetro `ticketStatus` da própria página de gestão.

**Escopo — não inclui:**
- alterar qualquer ingresso (a feature é **somente leitura**);
- exportação (CSV, PDF), paginação, busca por texto e ordenação configurável;
- exibir dados de pagamento (cartão, `card_last4`) ou identificadores internos (`buyer_user_id`, chave de parceiro).

**Provides:**
- `P-F06-1` — `EventTicketsQuery.listForEvent(ownerId, eventId, status?)` → linhas de ingresso do evento, já filtradas pelo dono na consulta.
- `P-F06-2` — seção "Ingressos" na página de gestão, com marcadores `data-event-ticket` estáveis.

**Consumes:**
- F01: guarda do prefixo `/organizer` (`requireRole('organizer')`) e `request.auth` (`P-F01-1`, `P-F01-2`);
- F02: `EventPages.addManagementSection` e a prova de posse da página de gestão (`P-F02-4`, `getForOwner`);
- F03: modelo `Ticket` — status, `priceCents`, `channel`, `checkedIn`, `code`, `createdAt` (`P-F03-6`).

**Regras relacionadas:** R03 (preço histórico exibido), R04, R09 (código do ingresso), R13.

**Critérios de aceite:**

| ID | Critério | Camadas |
|---|---|---|
| F06-AC01 | A página de gestão do evento de A mostra a seção "Ingressos" com **todos** os ingressos do evento, dos canais `web` e `partner`, cada um com código, canal, e-mail do comprador, status, check-in, preço pago e data da compra, em ordem de criação. | UI, HTTP, DB |
| F06-AC02 | A lista contém somente ingressos daquele evento. Ingressos de outro evento, inclusive de outro evento do mesmo organizador, não aparecem. Evento sem ingressos mostra o estado vazio. | HTTP, DB |
| F06-AC03 | O preço exibido é o `priceCents` **gravado no ingresso**: alterar o preço do evento depois das compras não muda os valores da lista. | HTTP, DB |
| F06-AC04 | `?ticketStatus=<status>` (um dos 5 status) mostra só os ingressos com esse status. Valor ausente, `all` ou inválido mostra todos. O total exibido (`data-ticket-count`) é igual ao número de linhas. | HTTP, DB |
| F06-AC05 | A lista é consistente com o painel de F04 no mesmo evento: linhas `confirmed` = Confirmados, `pending` = Pendentes, `refunded` = Estornados, `confirmed` com check-in = Check-ins. | HTTP, DB |
| F06-AC06 | Depois do cancelamento do evento, a lista mostra os antigos `confirmed` como `refunded` e os antigos `pending` como `cancelled`, preservando o check-in de quem já tinha entrado (A15). | HTTP, DB |
| F06-AC07 | O organizador B recebe 404 genérico, sem nenhum código nem e-mail, ao abrir a gestão do evento de A (com ou sem `ticketStatus`). Participante → 403. Visitante → login. | HTTP |
| F06-AC08 | Todos os valores vindos do banco são escapados no HTML. Um `buyer_email` com `<script>` gravado por SQL aparece escapado. | HTTP |
| F06-AC09 | A seção não exibe número ou final de cartão, `buyer_user_id` nem identificador da chave de parceiro. | HTTP, inspeção |
| F06-AC10 | O módulo é somente leitura: não executa `INSERT`, `UPDATE` nem `DELETE`, e não importa as transições de F03. | Inspeção |

### F07 — Showcase Search

**Objetivo.** Permitir que qualquer visitante encontre eventos da vitrine por texto, por período e apenas entre os que ainda têm vagas, usando exatamente as regras de visibilidade (R02) e de vagas (R05) da vitrine.

**Escopo — inclui:**
- página pública `GET /search` com formulário (`q`, `from`, `to`, `available`) e lista de resultados;
- busca de texto no nome e no local, sem diferenciar maiúsculas, minúsculas e acentos;
- filtro por período pela data local do início (`America/Sao_Paulo`, A16), com limites inclusivos;
- filtro "somente com vagas" (`availableSeats > 0`);
- link "Buscar" no menu de navegação.

**Escopo — não inclui:**
- alterar a vitrine `/` ou o detalhe do evento (continuam de F02);
- busca na API de parceiros (contrato fixo), paginação, ordenação configurável, busca por preço;
- índice de texto no banco ou nova consulta SQL: a fonte é `EventService.listPublic()`.

**Provides:**
- `P-F07-1` — função pura `filterEvents(events, criteria)` e validação `parseSearchCriteria(query)`.
- `P-F07-2` — rota `GET /search` com marcadores `data-search-*` estáveis.

**Consumes:**
- F02: `EventService.listPublic()` (R02 e R05 já aplicados) e o formato da vitrine (`P-F02-1`, `P-F02-2`);
- B0: `layout`, `html` (escape) e o fuso A16.

**Regras relacionadas:** R02, R05.

**Critérios de aceite:**

| ID | Critério | Camadas |
|---|---|---|
| F07-AC01 | `GET /search` sem filtros lista exatamente os eventos da vitrine `/`, na mesma ordem, para visitante, participante e organizador (200). | UI, HTTP |
| F07-AC02 | Eventos `draft` e `cancelled` nunca aparecem, mesmo que o texto buscado corresponda ao nome deles (R02). | HTTP, DB |
| F07-AC03 | `q` encontra o texto no nome **ou** no local, ignorando maiúsculas, minúsculas, acentos e espaços nas pontas. `q` vazio não filtra. | HTTP, DOM |
| F07-AC04 | `from` e `to` (`AAAA-MM-DD`) filtram pela data local do início em `America/Sao_Paulo`, com limites inclusivos. Um evento às 23:30 locais do dia D (02:30 UTC de D+1) entra em `to=D` e não entra em `from=D+1`. | HTTP, DOM |
| F07-AC05 | `available=1` exclui eventos esgotados. Ingressos `pending` ocupam vaga, e uma recusa do gateway devolve o evento ao resultado (R05). | HTTP, DB, GW |
| F07-AC06 | O `availableSeats` de cada resultado é igual ao da vitrine, ao da API de parceiros e ao do painel para o mesmo evento. | HTTP, API, DB |
| F07-AC07 | Filtros combinados se somam (E lógico). | HTTP, DOM |
| F07-AC08 | Parâmetros inválidos → 422, com o formulário preservado, o campo marcado com `data-search-error` e nenhuma lista: data inexistente ou fora do formato, `from` depois de `to`, `q` com mais de 100 caracteres. | HTTP |
| F07-AC09 | O texto buscado é exibido escapado (`q=<script>` não vira tag). | HTTP |
| F07-AC10 | O módulo não acessa o banco diretamente nem reimplementa R05: só chama `listPublic()`. | Inspeção |
| F07-AC11 | O menu de navegação mostra o link "Buscar" (`/search`) para todos os papéis. | UI, HTTP |

---

## 7. Grafo de dependências

```mermaid
graph LR
  B0[B0 Fundação<br/>arquitetura, schema, harness, seed]
  F01[F01 Identity & Access]
  F02[F02 Event Management]
  F03[F03 Purchase & Ticket Lifecycle]
  F04[F04 Check-in & Dashboard]
  F05[F05 Partner API]

  B0 --> F01 & F02 & F03 & F04 & F05
  F01 -- "E1: AuthContext, requireRole (contrato)" --> F02
  F01 -- "E2: AuthContext participante" --> F03
  F02 -- "E3: evento, R05, onEventCancelled, preço" --> F03
  F01 -- "E4: requireRole organizer" --> F04
  F02 -- "E5: getForOwner, R05, página de gestão" --> F04
  F03 -- "E6: Ticket (status, priceCents, checkedIn)" --> F04
  F02 -- "E7: listPublic, R05" --> F05
  F03 -- "E8: PurchaseService, TicketService" --> F05
  F06[F06 Event Tickets]
  F07[F07 Showcase Search]
  F02 -- "E9: página de gestão, posse" --> F06
  F03 -- "E10: Ticket (status, priceCents, canal, checkedIn)" --> F06
  F01 -- "E11: requireRole organizer" --> F06
  F02 -- "E12: listPublic, R05" --> F07
```

A seta `A → B` significa "**B consome A**". Não há ciclos. O cancelamento é iniciado por F02, mas a cascata dos ingressos é registrada por F03 no gancho `onEventCancelled`. Assim, F02 não depende de F03.

| Aresta | Consumidor | Provedor | O que é consumido |
|---|---|---|---|
| E0 | F01–F05 | B0 | Esquema, harness, seed, contratos TypeScript congelados |
| E1 | F02 | F01 | `P-F01-1`, `P-F01-2` |
| E2 | F03 | F01 | `P-F01-1`, `P-F01-2` |
| E3 | F03 | F02 | `P-F02-1`, `P-F02-2`, `P-F02-3`, `P-F02-5` |
| E4 | F04 | F01 | `P-F01-1`, `P-F01-2` |
| E5 | F04 | F02 | `P-F02-1`, `P-F02-2`, `P-F02-4` |
| E6 | F04 | F03 | `P-F03-6` |
| E7 | F05 | F02 | `P-F02-1`, `P-F02-2` |
| E8 | F05 | F03 | `P-F03-1`, `P-F03-2` |
| E9 | F06 | F02 | `P-F02-4` (`addManagementSection`), posse provada por `getForOwner` |
| E10 | F06 | F03 | `P-F03-6` (leitura da tabela `tickets`) |
| E11 | F06 | F01 | `P-F01-1`, `P-F01-2` (guarda do prefixo `/organizer`) |
| E12 | F07 | F02 | `P-F02-1` (`listPublic`), `P-F02-2` (R05 já aplicado) |

F06 e F07 não dependem uma da outra, nem de F04 ou F05 como código. F06 lê ingressos criados por F03 **e** por F05 (canal `partner`), e sua consistência com o painel de F04 (F06-AC05) é verificada na `main`, onde F04 e F05 já estão.

---

## 8. Waves de implementação

| Wave | Features | Paralela? | Pré-condição na `main` |
|---|---|:-:|---|
| 0 | B0 (Sessões 2–3) | — | — |
| **1** | **F01 ∥ F02** | ✅ (2 branches, 2 PRs) | B0 mergeada, com contratos `AuthContext` e `requireRole` congelados em `docs/architecture/` |
| 2 | F03 | ❌ | F01 e F02 mergeadas e com avaliação independente aprovada |
| **3** | **F04 ∥ F05** | ✅ (2 branches, 2 PRs) | F03 mergeada e com avaliação aprovada |
| **4** | **F06 ∥ F07** | ✅ (2 branches da **mesma** base na `main`, 2 PRs para a `main`) | F01–F05 mergeadas e aprovadas; PRD v1.2, specs, planos e contratos de F06/F07 mergeados na `main` (Sessão 12) |
| Integração | E2E-01…E2E-16 na `main` | — | Todas as features mergeadas |

### 8.1 Regras de paralelismo

- **Wave 1 (F01 ∥ F02).** F02 depende do **contrato** de F01 (E1), não da sua implementação. A assinatura de `AuthContext` e das guardas é congelada em B0. F02 testa com um contexto de teste, ou uma sessão de fixture, que obedece ao mesmo contrato. O critério X01 é verificado após o merge das duas.
- **Wave 3 (F04 ∥ F05).** As duas consomem somente contratos já mergeados: `P-F02-1`, `P-F02-2` e `P-F02-4` de F02; `P-F03-1`, `P-F03-2` e `P-F03-6` de F03. Nenhuma das duas altera F02 ou F03.
- **Posse de arquivos** (para evitar conflitos):

  | Feature | Diretórios de sua posse |
  |---|---|
  | F01 | `src/modules/identity/**` |
  | F02 | `src/modules/events/**` |
  | F03 | `src/modules/tickets/**`, `src/modules/payments/**` |
  | F04 | `src/modules/checkin/**`, `src/modules/dashboard/**` |
  | F05 | `src/modules/partner-api/**` |
  | F06 | `src/modules/event-tickets/**`, `tests/**/event-tickets/**` |
  | F07 | `src/modules/showcase-search/**`, `tests/**/showcase-search/**` e **uma** linha do menu em `src/shared/http/html.ts` (exceção autorizada em §8.2) |

  Os arquivos compartilhados (`src/shared/**`, migrations, registro de rotas e `docs/architecture/**`) só mudam por **PR de contrato** coordenado. Nunca mudam dentro de um PR de feature paralela sem registro no PR.
- Uma incompatibilidade de contrato descoberta durante uma wave **é registrada e escalada** ao coordenador. O agente não altera o contrato unilateralmente.

### 8.2 Wave 4 (F06 ∥ F07) — por que existe e regras próprias

**Motivo (registro honesto).** As Waves 1 e 3 foram planejadas como paralelas, mas não cumpriram o RNF10 na prática: F01 e F02 saíram da mesma base (`5334df1`), mas foram integradas por **merge local, sem PR**; e F05 foi construída **sobre** F04 (merge-base `ab0e4fb`), com a PR #1 apontando para `feat/F03-purchases`. O histórico dessas waves é mantido como está. A Wave 4 é a wave que demonstra o RNF10.

**Regras:**

1. As duas branches (`feat/F06-event-tickets` e `feat/F07-showcase-search`) são criadas do **mesmo commit** da `main`, o commit que contém este PRD v1.2 e os artefatos de F06/F07. O hash é registrado nas duas PRs.
2. Cada branch é implementada em **worktree própria**, por uma **sessão de agente própria**, ao mesmo tempo. Os commits das duas branches devem se sobrepor no tempo.
3. Nenhuma das duas faz merge, rebase ou cherry-pick da outra antes de sua PR ser aberta.
4. Cada feature é integrada por **sua própria PR com `base: main`**, título `[F06] Event Tickets` / `[F07] Showcase Search`, descrição completa (AGENTS.md §8), sem squash.
5. **Arquivo comum previsto:** `src/app.ts`, onde cada feature adiciona a criação e o registro do seu módulo. A segunda PR a ser mergeada resolve o conflito trazendo a `main` atualizada para a sua branch (merge, sem reescrever os commits da feature) e roda os gates de novo.
6. **Exceção autorizada:** F07 altera **uma** linha do menu em `src/shared/http/html.ts` (link "Buscar"). A alteração é declarada no item 4 da descrição da PR. F06 não toca nesse arquivo.
7. Nenhuma das duas altera `src/modules/events/**`, `src/modules/tickets/**`, `src/shared/contracts/**` nem migrations. Uma necessidade nesses arquivos vira PR de contrato e interrompe a feature.

---

## 9. Critérios cross-feature (um conjunto por aresta)

Cada critério `Xnn` DEVE aparecer em pelo menos um `contract.md` das features envolvidas (Sessão 4).

| ID | Aresta | Critério | Camadas | Verificado em |
|---|---|---|---|---|
| X00a | E0 | Em um clone limpo, `up` sobe tudo. As credenciais seed (A, B, participante) fazem login, e a chave seed é aceita pela API. | Harness, UI, API, DB | Integração |
| X00b | E0 | A seed executada 2× não duplica usuários nem a chave, e `up → down → up` funciona. | Harness, DB | Integração |
| X01 | E1 | Organizador A, logado **pela implementação real de F01**, cria e publica evento por F02. O `ownerId` gravado é o id de A. | UI, HTTP, DB | F02 (após o merge da Wave 1) |
| X02 | E1 | Visitante e participante, autenticados pela implementação real de F01, recebem a negação definida (login/401 e 403) nas rotas de gestão de F02. O organizador B recebe 404 sem dados no evento de A. | HTTP | F01 e F02 |
| X03 | E2 | O participante logado compra pela vitrine. O ingresso grava `buyerUserId` dele e aparece só no "Meus ingressos" dele. O participante seed não vê ingressos comprados pela API com outro e-mail. | UI, HTTP, DB | F03 |
| X04 | E3 | Evento `draft`, ou `published` e depois `cancelled` em F02 → compra recusada por F03 (`EventNotAvailable`). | HTTP, DOM, DB | F03 |
| X05 | E3 | Uma compra feita por F03 faz a vitrine de F02 mostrar 1 vaga a menos, e F02 passa a rejeitar a redução da lotação abaixo das vagas ocupadas com ingressos **reais** de F03 (não fixtures). | UI, HTTP, DB | F02 e F03 |
| X06 | E3 | Alterar o preço em F02 entre duas compras de F03 preserva o `priceCents` histórico de cada ingresso. | HTTP, DB | F03 |
| X07 | E3 | `EventService.cancel` (F02) aciona o handler de F03: `confirmed → refunded` e `pending → cancelled` em ≤ 10 s. Se o handler falhar, o evento não é cancelado. | DOM, DB | F03 |
| X08 | E4 | O participante e o organizador B não acessam o painel nem o check-in de evento de A (endpoint e URL direta). | HTTP | F04 |
| X09 | E5 | O painel e o check-in aparecem na página de gestão de F02 (mesma URL do evento). As vagas do painel são iguais às da vitrine. | UI, HTTP | F04 |
| X10 | E5 | Depois do cancelamento por F02, o check-in responde `Evento cancelado` e o painel mostra vagas 0. | HTTP, DB | F04 |
| X11 | E6 | Ingresso `confirmed` pelo **worker real** de F03 (final `0001`) → check-in `Entrada liberada`. Ingresso ainda `pending` (final `0003`) → `Ingresso não confirmado`. | GW, HTTP, DB | F04 |
| X12 | E6 | A receita do painel é igual à Σ `priceCents` dos `confirmed` gravados por F03, com preços diferentes ao longo do tempo. Estornados não contam. | DOM, DB | F04 |
| X13 | E7 | `GET /api/partner/events` mostra exatamente os eventos visíveis na vitrine de F02, com `availableSeats` igual ao da vitrine e do painel. | API, UI, DB | F05 |
| X14 | E8 | Uma compra via API entra na mesma lotação da vitrine. Com lotação 2: 1 compra web + 1 compra API → a terceira (qualquer canal) é `sold_out`/`SoldOut`. | API, HTTP, DB | F05 |
| X15 | E8 | Um ingresso comprado pela vitrine é consultável por `GET /api/partner/tickets/{id}`. O status consultado reflete o gateway e o cancelamento. | API, DB | F05 |
| X16 | E9 | A seção "Ingressos" aparece na página de gestão de F02 (mesma URL `/organizer/events/:id`, R04), junto do painel e do check-in, e o 404 de evento alheio continua byte a byte igual ao de evento inexistente. | UI, HTTP | F06 |
| X17 | E10 | Ingressos criados pelos caminhos **reais** de F03 (vitrine) e de F05 (API) aparecem na lista com o canal correto. A lista acompanha o worker real (`0001` → `confirmed`, `0002` → `declined`), o check-in de F04 e a cascata de cancelamento. | GW, HTTP, API, DB | F06 |
| X18 | E11 | Participante e visitante, autenticados pela implementação real de F01, não veem a lista (403 e login), e o organizador B recebe 404 sem dados. | HTTP | F06 |
| X19 | E12 | Publicar um evento em F02 faz ele aparecer em `/search`; cancelá-lo faz ele sumir. Uma compra real (F03) que esgota o evento o remove de `/search?available=1`, e o `availableSeats` da busca é igual ao da vitrine. | UI, HTTP, DB | F07 |

### 9.1 Cenários integrados ponta a ponta (na `main`)

Estes cenários atravessam frontend, domínio, banco, gateway e API. São executados na Sessão 10, a partir de um clone limpo. Um relatório de feature **não** substitui estes cenários.

| ID | Cenário | Camadas |
|---|---|---|
| E2E-01 | Ambiente e seed: clone limpo → `up` → login de A, B e participante → chave de parceiro válida. | Harness, UI, API |
| E2E-02 | Rascunho e publicação: A cria evento (`draft`, invisível na vitrine e na API) → publica → visível nas duas. | UI, HTTP, API, DB |
| E2E-03 | Validação de data: criar ou editar com início no passado é rejeitado na UI e por HTTP direto. | UI, HTTP |
| E2E-04 | Compra pela vitrine com final `0001`: resposta `pending` imediata → `confirmed` em 2–5 s em "Meus ingressos" → painel: confirmados +1, receita + preço. | UI, DOM, DB, GW |
| E2E-05 | Compra pela API com final `0002`: 202 `pending` → `declined` → a vaga volta na vitrine, na API e no painel. | API, GW, DB, UI |
| E2E-06 | Lotação e preço: A altera o preço entre compras (receita usa os preços históricos) e tenta reduzir a lotação abaixo das ocupadas (rejeitado). | UI, HTTP, DB |
| E2E-07 | **Cancelamento × resposta tardia:** compras com finais `0001` (já `confirmed`), `0003` e `0004` (`pending`), por web e API → A cancela → em ≤ 10 s: `refunded` / `cancelled` / `cancelled` → aguardar > 40 s **no modo padrão** → os estados não mudam → painel: confirmados 0, pendentes 0, vagas 0, receita 0, estornados 1. | UI, API, GW, DB |
| E2E-08 | Check-in: as cinco mensagens exatas, com ingressos de **ambos os canais**, inclusive após o cancelamento. | UI, HTTP, DB |
| E2E-09 | Isolamento: B tenta, por URL direta, a página de gestão, o painel, o check-in, a edição e o cancelamento de evento de A → 404 sem dados, e o evento fica inalterado. O participante tenta a área do organizador → negado. | HTTP, DB |
| E2E-10 | **Concorrência:** 30 compras simultâneas, lotação 5, em **2 eventos novos** (uma rodada web e uma rodada API, ou ambas mistas) → 5 aceitas e 25 recusadas em cada. | HTTP, API, DB |
| E2E-11 | API — autenticação e erros: 401, 422, 404 `event_not_available`, 409, 404 `ticket_not_found`, 202, com os corpos exatos. | API |
| E2E-12 | Painel consolidado: o estado final de um evento com ingressos web + API bate com uma contagem direta no banco. | DB, DOM, UI |
| E2E-13 | `down` encerra containers e processos (portas livres) → `up` de novo → a seed não duplica e os logins funcionam. | Harness |
| E2E-14 | Gates passam na `main`. | Harness |
| E2E-15 | Lista de ingressos (F06): evento com compras web e API, uma recusa, um check-in e o cancelamento → a lista e o painel batem com uma contagem direta no banco em cada etapa. | UI, API, GW, DB |
| E2E-16 | Busca (F07): `/search` sem filtros é igual à vitrine; publicar, esgotar e cancelar um evento muda o resultado de `q` e `available=1` como esperado. | UI, HTTP, DB |

---

## 10. Fora de escopo

- Gateway de pagamento real, chaves reais, estorno financeiro real e conciliação.
- Compra de mais de um ingresso por requisição, carrinho, cupons e meia-entrada.
- Cadastro público, convite e gestão de organizadores. Organizadores existem somente pela seed.
- Recuperação de senha, verificação de e-mail, 2FA e login social.
- Envio de e-mail, notificações, QR code e PDF do ingresso.
- Exclusão de eventos, reabertura de evento cancelado e despublicação (A05).
- Transferência, cancelamento ou reembolso de ingresso pelo participante.
- Check-in offline e desfazer check-in.
- Gestão de chaves de parceiro pela interface, rate limiting, paginação, webhooks e versionamento da API.
- Microserviços, filas externas (Kafka, RabbitMQ, Redis), deploy em nuvem, observabilidade avançada e internacionalização.
- Regras sobre eventos cujo início já passou após a publicação (A06).

---

## 11. Matriz de rastreabilidade R01–R13

| Regra | Critérios de feature | Cross-feature | E2E |
|---|---|---|---|
| R01 | F02-AC01, F02-AC02, F02-AC03 | X01 | E2E-02, E2E-03 |
| R02 | F02-AC01, F02-AC04, F02-AC05, F03-AC04, F05-AC02, F05-AC06, F07-AC01, F07-AC02 | X04, X13, X19 | E2E-02, E2E-16 |
| R03 | F02-AC06, F02-AC07, F03-AC09, F06-AC03 | X05, X06 | E2E-06 |
| R04 | F02-AC09, F06-AC01 | X09, X16 | E2E-08, E2E-09, E2E-15 |
| R05 | F02-AC11, F03-AC05, F04-AC09, F04-AC10, F05-AC03, F07-AC05, F07-AC06, F07-AC10 | X05, X09, X13, X14, X19 | E2E-05, E2E-12, E2E-16 |
| R06 | F03-AC01, F03-AC02, F03-AC03, F05-AC04 | X14 | E2E-04, E2E-05 |
| R07 | **F03-AC06** (concorrência), F03-AC05, F05-AC08 | X14 | **E2E-10** |
| R08 | F03-AC07, F03-AC08, F03-AC15, F03-AC16 | X11, X17 | E2E-04, E2E-05, E2E-15 |
| R09 | F03-AC10, F03-AC11, F03-AC17, F05-AC09, F01-AC01, F06-AC01, F06-AC02 | X03, X15, X17 | E2E-04, E2E-15 |
| R10 | F04-AC01 a F04-AC08 | X10, X11 | E2E-08 |
| R11 | F02-AC05, F02-AC12, F03-AC12, **F03-AC13** (resposta tardia), F03-AC14, F06-AC06 | X07, X10, X15, X17 | **E2E-07**, E2E-15 |
| R12 | F04-AC09, F04-AC10, **F04-AC12** (preço histórico), F03-AC09, F06-AC05 | X12 | E2E-04, E2E-07, E2E-12, E2E-15 |
| R13 | F01-AC06, F01-AC07, F01-AC08, F02-AC08, **F02-AC10** (URL direta), F03-AC17, F04-AC11, F06-AC07, F06-AC09 | X02, X08, X16, X18 | **E2E-09**, E2E-15 |
| API fixa | F05-AC01 a F05-AC12 | X13, X14, X15 | E2E-11 |
| Autenticação e entrega (RNF) | F01-AC01 a F01-AC05, F05-AC12 | X00a, X00b | E2E-01, E2E-13, E2E-14 |
| Qualidade e limites de módulo (F06/F07) | F06-AC04, F06-AC08, F06-AC10, F07-AC03, F07-AC04, F07-AC07, F07-AC08, F07-AC09, F07-AC11 | X16, X19 | E2E-15, E2E-16 |

Todas as regras têm ao menos um critério de feature, um critério cross-feature e um cenário E2E.

---

## 12. Auditoria do PRD contra os requisitos do desafio

A auditoria foi feita em 2026-12-15, contra as seções 1, 4 (Sessão 1) e 6 (Checklist) de `diretrizes.md`.

| Requisito | Onde está | Situação |
|---|---|---|
| Visão e objetivo do MVP | §1 | ✅ |
| Atores e permissões | §2 | ✅ |
| Glossário e estados do ingresso | §3 | ✅ |
| ≥ 5 features com IDs estáveis | §5, §6 (F01–F07) | ✅ |
| Objetivo, escopo, Provides, Consumes, regras e AC por feature | §6 | ✅ |
| Grafo de dependências | §7 | ✅ |
| Waves com ≥ 1 wave paralela | §8 (Waves 1 e 3 planejadas; **Wave 4** executada com PRs, §8.2) | ✅ no plano · RNF10 a comprovar pelas PRs de F06/F07 |
| Critério cross-feature para **cada** aresta | §9 (E0–E12 → X00a–X19) | ✅ |
| Fora de escopo | §10 | ✅ |
| Rastreabilidade R01–R13 | §11 | ✅ |
| Cenários que atravessam UI, domínio, banco, gateway e API | §9.1 | ✅ |
| R07 com prova de concorrência | F03-AC06, E2E-10, F04-AC08 | ✅ |
| R11 com resposta tardia | F03-AC13, F03-AC14, E2E-07 | ✅ |
| R12 com preço armazenado | F04-AC09, F04-AC12, X12 | ✅ |
| R13 no servidor e por URL direta | F01-AC06/07, F02-AC10, F04-AC11, E2E-09 | ✅ |
| Contrato fixo da API preservado | F05 (tabelas copiadas de `diretrizes.md`) | ✅ |
| Seed: 2 organizadores, participante, chave | RNF04, X00a/b | ✅ |
| Comando único, down, gates, Docker/PostgreSQL | RNF01–RNF03, RNF06 | ✅ |
| Gateway simulado padrão, tempos do brief | RNF05, RNF08, tabela de F03 | ✅ |
| Avaliação independente e estado do projeto | RNF09, RNF11 | ✅ (a executar nas Sessões 9–11) |

### 12.1 Lacunas encontradas e corrigidas nesta revisão

| # | Lacuna | Correção |
|---|---|---|
| L1 | F02 (Wave 1) precisaria cancelar ingressos de F03 (Wave 2), o que criaria um ciclo F02 ↔ F03. | Criado o gancho `onEventCancelled` (`P-F02-3`). F03 registra a cascata, e o grafo fica sem ciclos (§7). |
| L2 | F01 e F02 estão na mesma wave, mas F02 consome F01. | A dependência é declarada como **de contrato**, congelado em B0 (§8.1), e o critério X01 é verificado após o merge. |
| L3 | Faltava prova de check-in concorrente (o mesmo ingresso liberado duas vezes). | Adicionado F04-AC08. |
| L4 | Faltava a precedência entre condições de R10 e entre erros da API. | Adicionados F04-AC07 e F05-AC07. |
| L5 | Faltava a corrida entre cancelamento e worker, além do caso "tardio" simples. | Adicionado F03-AC14. |
| L6 | Faltava a consistência de `availableSeats` entre vitrine, painel e API. | Adicionados F05-AC03 e X13. |
| L7 | A dependência de B0 (harness e seed) não tinha critério cross-feature. | Adicionados X00a e X00b. |
| L8 | A resiliência do outbox (job persistido após reinício) não era verificada. | Adicionado F03-AC15. |
| L9 | A verificação mecânica de IDs mostrou critérios fora da matriz §11: F02-AC08, F03-AC03, F03-AC15, F03-AC17, X00a/b, E2E-01/13/14. | Incluídos nas linhas R06, R08, R09 e R13, e criada a linha "Autenticação e entrega (RNF)". |
| L10 | (Sessão 12, feedback da correção) O RNF10 não foi cumprido: Wave 1 integrada sem PR e F05 construída sobre F04. | Criadas F06 e F07 e a Wave 4 (§8.2), com branches da mesma base na `main` e uma PR por feature. Todos os novos IDs (F06-AC01…10, F07-AC01…11, X16…X19, E2E-15/16) estão em §11. |

### 12.2 Lacunas que este PRD não consegue fechar sozinho

- **P01** — ✅ **Resolvida na Sessão 3:** o brief está contido em `diretrizes.md`. As ambiguidades de §13 continuam válidas, porque o próprio texto do brief não as resolve. Texto original da pendência: o brief original não está no repositório. Esta auditoria compara o PRD com `diretrizes.md`, um roteiro derivado. A seção "Fluxo do avaliador" do brief e eventuais mensagens da vitrine não puderam ser conferidas. **Ação:** adicionar o brief em `docs/brief.md` e reauditar §4, §6 (F04, F05) e §9.1.

---

## 13. Ambiguidades e decisões provisórias

As decisões abaixo foram tomadas para destravar a arquitetura. Elas **não** criam requisitos novos e devem ser revistas contra o brief original (P01).

| ID | Ambiguidade | Decisão provisória |
|---|---|---|
| A01 / D01 | O visitante pode comprar pela vitrine? | Não. A compra pela vitrine exige participante logado, o que é necessário para "Meus ingressos" (R09). O `buyerEmail` é preenchido com o e-mail da conta e validado no servidor. |
| A02 / D02 | O organizador pode comprar? | Não, a compra é ação de participante. |
| A03 / D03 | Status HTTP ao acessar evento de outro organizador. | 404 idêntico ao de evento inexistente: não revela a existência do evento (R13). |
| A04 / D04 | É possível cancelar evento em `draft`? | Sim. A transição é irreversível e não há ingressos para cascatear. |
| A05 | Despublicar (`published → draft`)? | Fora de escopo (não previsto no roteiro). |
| A06 | Evento publicado cujo início já passou continua vendendo? | Não tratado no roteiro. O PRD não impõe regra. A Sessão 2 deve registrar o comportamento adotado. |
| A07 | A lista de `GET /api/partner/events` inclui eventos esgotados? | Inclui, com `availableSeats: 0`. "Com vagas disponíveis" foi lido como o campo retornado. **Confirmar no brief.** |
| A08 | Formato do envelope da listagem da API (array puro ou objeto). | A definir na Sessão 2, conforme o brief. Este PRD não fixa o envelope. |
| A09 | Ingressos comprados via API com o e-mail do participante aparecem em "Meus ingressos"? | Não. "Meus ingressos" lista por `buyerUserId` (canal web). Confirmar no brief. |
| A10 | Mensagens de erro da vitrine (compra recusada, esgotado, formulários). | Não especificadas no roteiro. A Sessão 2 define textos, sem alterar as mensagens fixas de R10 nem os códigos da API. |
| A11 | Normalização do código no check-in (maiúsculas e espaços). | Comparação exata após remover espaços nas pontas. Definir o formato do código na Sessão 2. |
| D05 | Resposta para papel errado na área do organizador. | 403 para participante autenticado, e login/401 para visitante. |

**Resoluções posteriores** (fonte: [decisions.md §3](architecture/decisions.md)), aplicadas nas specs da Sessão 4:

- **A06:** sem bloqueio. O evento continua vendável enquanto `published`.
- **A08:** array na raiz.
- **A11:** `trim` + maiúsculas antes da comparação. O código gerado é sempre maiúsculo (`CAT-…`), e a normalização só tolera diferença de caixa e espaços nas pontas.
- **A12–A16** foram registradas na arquitetura e não constam desta tabela:
  - A12: cartão estrito com 16 dígitos;
  - A13: consulta de ingresso não restrita ao parceiro comprador;
  - A14: JSON malformado → 422;
  - A15: `checkedIn` preservado no estorno;
  - A16: fuso `America/Sao_Paulo`.
