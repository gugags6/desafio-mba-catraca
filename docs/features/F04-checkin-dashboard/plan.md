# F04 — Check-in & Dashboard · Plano

**Branch:** `feat/F04-checkin-dashboard` (worktree própria) · **Wave 3**, em paralelo com F05.

## Dependências que precisam estar mergeadas

- [ ] F01, F02 e F03 mergeadas e com avaliação independente aprovada.
- F05 **não** é necessária. Ingressos do canal `partner` são criados nos testes como fixtures SQL (`channel='partner'`, `partner_key_id` da seed). O caminho real é verificado em X14/X15 (F05) e em E2E-08/E2E-12.

## Etapas

| # | Etapa | Arquivos | Testes criados na etapa |
|---|---|---|---|
| 1 | Função pura de decisão R10: `decide(ticket, eventId, eventStatus)` → outcome, na ordem fixa | `src/modules/checkin/decide.ts` | `tests/unit/checkin/decide.test.ts`: F04-AC01…AC07 (tabela de todas as combinações, inclusive precedências) e textos iguais a `CHECKIN_MESSAGES` |
| 2 | `CheckinService` com a transação (dono `FOR SHARE` → código `FOR UPDATE` → `decide` → T5) | `src/modules/checkin/service.ts` | `tests/integration/checkin/service.test.ts`: F04-AC01…AC07 com o banco real, AC11 (B → `not_found`, `checked_in` intacto) |
| 3 | Rota e seção de check-in | `src/modules/checkin/routes.ts`, `index.ts` | `tests/integration/checkin/routes.test.ts`: `data-checkin-result` + mensagem exata via HTTP, X08 (participante 403, B 404), X10 |
| 4 | `DashboardService` (SQL agregada + `computeAvailableSeats`) | `src/modules/dashboard/service.ts` | `tests/integration/dashboard/service.test.ts`: F04-AC09 (cenário da dashboard-and-pricing.md §2), AC10 (após cancelar), AC12 (alterar preço não muda a receita), X12 |
| 5 | Seção "Painel" na gestão (`data-metric`) | `src/modules/dashboard/section.ts`, `index.ts` | `tests/integration/dashboard/routes.test.ts`: X09 (mesma URL; vagas iguais às da vitrine), X11 (ingresso confirmado pelo worker real de F03 com `runOnce` → `Entrada liberada`) |
| 6 | Check-in concorrente | `tests/concurrency/checkin-double.test.ts` | F04-AC08: 10 POST simultâneos (servidor real) → 1 `ok`, 9 `alreadyUsed` |
| 7 | Registro em `src/app.ts` (duas linhas) + gates + PR | `src/app.ts` | `npm run gates` verde |

Nomes começam pelo ID: `it('F04-AC07 código de outro evento cancelado → mensagem 1 (precedência)', …)`.

## Coordenação com F05 (paralela)

- F04 e F05 não compartilham arquivos de módulo. O único arquivo comum é `src/app.ts`, onde cada uma adiciona suas linhas. O conflito previsto é resolvido pelo coordenador.
- Nenhuma das duas altera `src/modules/events/**` ou `src/modules/tickets/**`. Uma necessidade nova nesses módulos vira **PR de contrato**.

## Critério de conclusão

1. F04-AC01…AC12, X08, X09, X10, X11 e X12 com testes nomeados e verdes.
2. `grep -rn "Ingresso inválido\|Evento cancelado\|Ingresso não confirmado\|Ingresso já utilizado\|Entrada liberada" src/modules/checkin` vazio: os textos só vêm de `CHECKIN_MESSAGES`.
3. `grep -rn "events.price_cents\|e.price_cents" src/modules/dashboard` vazio.
4. `npm run gates` verde e PR `[F04] Check-in & Dashboard` com evidências.
