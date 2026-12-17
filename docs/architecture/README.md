# Arquitetura — Catraca

| Campo | Valor |
|---|---|
| Versão | 1.0 (Sessão 2, 2026-12-15) |
| Entrada | [`docs/PRD.md`](../PRD.md) v1.0 |
| Status | **Congelada para a Wave 1.** Alterações exigem um PR de contrato (ver §5). |

## Mapa dos documentos

| # | Tema (pedido da Sessão 2) | Documento |
|---|---|---|
| 1 | Arquitetura geral e limites dos módulos | este arquivo |
| 2 | Modelo de dados e migrations iniciais | [data-model.md](data-model.md) |
| 3–4 | Estados do evento e do ingresso; matriz de transições | [states.md](states.md) |
| 5 | Contratos TypeScript entre módulos | [contracts.md](contracts.md) |
| 6 | Contrato da API de parceiros | [partner-api.md](partner-api.md) |
| — | Rotas web (vitrine, conta, gestão) | [web-routes.md](web-routes.md) |
| 7 | Autorização por proprietário, sessões e chaves | [security.md](security.md) |
| 8–10 | Concorrência, gateway assíncrono, cancelamento × respostas tardias | [concurrency-and-gateway.md](concurrency-and-gateway.md) |
| 11 | Painel e preço histórico | [dashboard-and-pricing.md](dashboard-and-pricing.md) |
| 12 | Estratégia de testes | [testing-strategy.md](testing-strategy.md) |
| — | ADRs e ambiguidades | [decisions.md](decisions.md) |

---

## 1. Visão geral

A Catraca é um **monólito modular** em TypeScript, executado como **um único processo Node.js**. Esse processo atende a interface web (HTML renderizado no servidor) e a API de parceiros, e executa o worker de pagamentos. O único estado persistente é um **PostgreSQL** em Docker.

```text
                ┌──────────────────────── processo Node (src/main.ts) ────────────────────────┐
 Navegador ───► │  HTTP (Fastify)                                                              │
  (HTML/forms)  │   ├─ web routes ──► identity · events · tickets · checkin · dashboard       │
 Parceiro ────► │   └─ /api/partner/* ──► partner-api ──┐                                      │
 (X-Api-Key)    │                                       ▼                                      │
                │                  ┌──────── serviços de domínio (sem HTTP) ────────┐          │
                │                  │ EventService · PurchaseService · TicketService │          │
                │                  │ CheckinService · DashboardService · Auth       │          │
                │                  └───────────────────────┬────────────────────────┘          │
                │  PaymentWorker (loop de polling) ────────┤  applyGatewayResult (condicional)  │
                │   └─ GatewaySimulator (porta PaymentGateway)                                  │
                └──────────────────────────────────────────┼───────────────────────────────────┘
                                                           ▼
                                              PostgreSQL 17 (Docker, host:5433)
                                  users · sessions · events · tickets · payment_jobs · partner_api_keys
```

Princípios:

1. **Regras só no domínio.** Rotas web e de parceiros validam o formato, chamam o serviço e traduzem o resultado. Nenhuma regra de lotação, estado ou check-in vive em rotas.
2. **Garantias no banco.** Lotação, unicidade e transições são garantidas por transação, lock de linha, `UPDATE … WHERE` condicional e `CHECK`/`UNIQUE` no PostgreSQL. Nunca por estado em memória.
3. **Um serviço de compra.** `PurchaseService.purchase` é chamado pela vitrine (`channel: 'web'`) e pela API (`channel: 'partner'`).
4. **Ordem de locks fixa:** `events` → `tickets` → `payment_jobs`. Toda transação que toca mais de uma dessas tabelas segue essa ordem, o que evita deadlock (ver [concurrency-and-gateway.md](concurrency-and-gateway.md)).

## 2. Stack

| Camada | Escolha | Por quê (ADR em [decisions.md](decisions.md)) |
|---|---|---|
| Runtime | **Node.js ≥ 22.18** (LTS). Desenvolvido em 24.18 | Executa `.ts` nativamente (type stripping), sem etapa de build. Verificado nesta sessão com `node probe.ts`. ADR-01 |
| Linguagem | TypeScript, somente sintaxe apagável (`erasableSyntaxOnly`) | Compatível com o type stripping. `tsc --noEmit` faz o typecheck. ADR-01 |
| HTTP | **Fastify 5** + `@fastify/cookie` + `@fastify/formbody` | Hooks `onRequest` (auth antes do parse do corpo), `inject()` para testes, error handler customizável para os códigos fixos da API. ADR-02 |
| Banco | **PostgreSQL 17** (`postgres:17-alpine`) | Transações, `SELECT … FOR UPDATE`, `SKIP LOCKED`, `gen_random_uuid()`. |
| Acesso a dados | **`pg`** (node-postgres) com SQL explícito, sem ORM | Controle direto de transação, locks e `UPDATE` condicional, que são o núcleo das regras R07 e R11. ADR-03 |
| Migrations | Arquivos `.sql` numerados em `db/migrations/` + runner próprio (~60 linhas) com tabela `schema_migrations` e advisory lock | Transparente, sem dependência e idempotente. ADR-04 |
| Validação | **Zod 4** | Esquemas compartilhados entre web e API. |
| Frontend | HTML renderizado no servidor (template strings com escape obrigatório) e formulários `POST` | Menor superfície. Testável por HTTP. A autorização já fica 100% no servidor. ADR-05 |
| Senhas | `node:crypto` `scrypt` (sal por usuário) | Hash seguro e sem dependência nativa. ADR-06 |
| Testes | **Vitest** | Suporte nativo a TS. ADR-07 |
| Lint/format | **Biome** | Um binário só, rápido. ADR-08 |

As versões exatas são fixadas no `package.json` da Sessão 3. Versões disponíveis no npm em 2026-12-15: fastify 5.12, pg 8.23, zod 4.6, vitest 5.1, typescript 7.0, @biomejs/biome 2.6.

## 3. Módulos e limites

```text
src/
├── main.ts                    # composição: cria pool, serviços, servidor HTTP e worker
├── shared/                    # B0 — só muda por PR de contrato
│   ├── contracts/             # tipos e interfaces de contracts.md (fonte única)
│   ├── db/                    # pool, withTransaction(), tipos Tx
│   ├── http/                  # html(), escape, layout, página 404 genérica
│   ├── errors.ts              # DomainError e subclasses
│   └── config.ts              # leitura e validação de env
└── modules/
    ├── identity/   (F01)      # AuthService, sessões, guardas, rotas /signup /login /logout
    ├── events/     (F02)      # EventService, seats, registro onEventCancelled, vitrine, gestão
    ├── tickets/    (F03)      # PurchaseService, TicketService, cascata de cancelamento, "Meus ingressos"
    ├── payments/   (F03)      # PaymentGateway (porta), GatewaySimulator, PaymentWorker
    ├── checkin/    (F04)      # CheckinService + formulário na página de gestão
    ├── dashboard/  (F04)      # DashboardService + bloco do painel na página de gestão
    ├── partner-api/(F05)      # 3 rotas, auth por X-Api-Key, mapeamento de erros
    ├── event-tickets/ (F06)   # lista de ingressos do evento na página de gestão (somente leitura)
    └── showcase-search/ (F07) # GET /search sobre listPublic() (somente leitura, sem SQL)
```

| Módulo | Pode importar | Não pode importar |
|---|---|---|
| `shared` | nada de `modules/` | qualquer módulo |
| `identity` | `shared` | outros módulos |
| `events` | `shared`, tipos de `identity` via `shared/contracts` | `tickets`, `payments`, `checkin`, `dashboard`, `partner-api` |
| `tickets` | `shared`, `events` (somente a API pública do módulo) | `checkin`, `dashboard`, `partner-api` |
| `payments` | `shared`, `tickets` (`applyGatewayResult`) | rotas de qualquer módulo |
| `checkin`, `dashboard` | `shared`, `events`, `tickets` | `partner-api`, entre si |
| `partner-api` | `shared`, `events`, `tickets` | `identity`, `checkin`, `dashboard` |
| `event-tickets` (F06) | `shared`, `events` (somente `index.ts`) | `tickets`, `payments`, `checkin`, `dashboard`, `partner-api`, `showcase-search` |
| `showcase-search` (F07) | `shared`, `events` (somente `index.ts`) | todos os demais módulos |

Regras:

- Cada módulo expõe **um único `index.ts`** com sua API pública. Importar arquivos internos de outro módulo é proibido. Isso é verificado no lint (regra de import restrito do Biome) e em revisão.
- As interfaces entre módulos estão em `src/shared/contracts/`, o espelho executável de [contracts.md](contracts.md), criado na Sessão 3.
- O registro de rotas e a composição ficam em `src/main.ts`, que é arquivo de B0. Cada módulo exporta `registerXRoutes(app, deps)`, e `main.ts` só chama essas funções. Esse arquivo recebe uma linha por feature, com o conflito de merge previsto e resolvido pelo coordenador.

## 4. Fluxos principais (resumo)

| Fluxo | Caminho |
|---|---|
| Compra (web) | `POST /events/:id/purchase` → `requireRole('participant')` → `PurchaseService.purchase({channel:'web'})` → tx: lock do evento, verificação de vagas, `INSERT` do ticket e do job → 303 para `/my-tickets` |
| Compra (parceiro) | `POST /api/partner/events/:id/purchases` → auth por chave (`onRequest`) → Zod (422) → `PurchaseService.purchase({channel:'partner'})` → 202 |
| Pagamento | `PaymentWorker` busca jobs vencidos (`SKIP LOCKED`) → `applyGatewayResult` condicional → job `done` ou `discarded` |
| Cancelamento | `EventService.cancel` → tx: lock do evento, `status='cancelled'`, handlers `onEventCancelled` (F03: refund/cancel dos tickets) → commit |
| Check-in | `CheckinService.checkIn` → tx: lock do evento (`FOR SHARE`) e do ticket (`FOR UPDATE`) → avalia R10 na ordem → `UPDATE checked_in` |
| Painel | `DashboardService.getMetrics` → um `SELECT` agregado com `FILTER` |

## 5. Governança de contratos

- Os artefatos congelados são: `docs/architecture/**`, `src/shared/**`, `db/migrations/**` já mergeadas e o contrato da API de parceiros.
- Para alterá-los:
  1. abrir um PR de contrato separado, com o motivo;
  2. atualizar o documento correspondente e `CLAUDE.md`;
  3. avisar as features afetadas.
- Uma migration mergeada nunca é editada. Toda mudança entra como migration nova.
- Agentes implementadores que encontram incompatibilidade **registram uma proposta no PR e param**. Não alteram o contrato por conta própria.
