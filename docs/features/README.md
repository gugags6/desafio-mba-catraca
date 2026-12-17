# Features — specs, planos e contratos

| Feature | Pasta | Wave | Depende de (mergeado na `main`) |
|---|---|---|---|
| F01 Identity & Access | [F01-identity/](F01-identity/) | 1 (∥ F02) | B0 |
| F02 Event Management | [F02-events/](F02-events/) | 1 (∥ F01) | B0 + **contrato** de F01 (implementação simulada em teste) |
| F03 Purchase & Ticket Lifecycle | [F03-purchases/](F03-purchases/) | 2 | F01, F02 |
| F04 Check-in & Dashboard | [F04-checkin-dashboard/](F04-checkin-dashboard/) | 3 (∥ F05) | F01, F02, F03 |
| F05 Partner API | [F05-partner-api/](F05-partner-api/) | 3 (∥ F04) | F02, F03 |
| F06 Event Tickets | [F06-event-tickets/](F06-event-tickets/) | 4 (∥ F07) | F01, F02, F03 (F04 e F05 na `main` para F06-AC05 e X17) |
| F07 Showcase Search | [F07-showcase-search/](F07-showcase-search/) | 4 (∥ F06) | F02 (F03, F04 e F05 na `main` para F07-AC05/AC06 e X19) |

Cada pasta contém:

| Arquivo | Público | Conteúdo |
|---|---|---|
| `spec.md` | Implementador e revisor | Objetivo e limites, regras, contratos consumidos e fornecidos, decisões, erros e bordas, segurança |
| `plan.md` | Implementador | Etapas pequenas e ordenadas, arquivos, testes por etapa, dependências, conclusão |
| `contract.md` | **Avaliador independente** | Pré-requisitos, comandos exatos, dados, itens verificáveis, resultado esperado, evidência, mapa PRD → item |
| `evaluations/` | Avaliador | Relatórios imutáveis `<AAAA-MM-DD>-<commit7>.md` (Sessão 9) |

A fonte de verdade dos IDs é o [PRD](../PRD.md). Os contratos técnicos estão em [architecture/](../architecture/README.md).

---

## Convenções comuns a todos os contratos

### Quando e onde avaliar

- A avaliação acontece na **`main`, no commit em que a feature e todas as suas dependências já estão mergeadas**. Esse commit é registrado no relatório.
- Os critérios cross-feature (`Xnn`) só são avaliados quando as duas features da aresta estão na `main`.
- **O avaliador não altera código** nem corrige falhas. Se o ambiente impedir uma verificação, o item recebe **BLOCKED**, com a explicação.

### Pré-requisitos (P0) — valem para todo contrato

```bash
git checkout <commit-avaliado> && git status --porcelain   # árvore limpa: saída vazia
node --version        # >= 22.18
docker info --format '{{.ServerVersion}}'                  # daemon ativo
npm run down -- --purge && npm run up                      # banco ZERADO + seed; saída termina com "Catraca no ar"
npm run gates         # exit 0; guarde a saída
source scripts/eval/helpers.sh                             # bash/zsh, a partir da raiz do repo
```

- No Windows, use o Git Bash a partir de um diretório com a letra do drive em maiúscula (AGENTS.md §9).
- O gateway roda com os **tempos reais** (`GATEWAY_DELAY_SCALE=1`). Não altere o `.env`.

### Helpers (`scripts/eval/helpers.sh`)

| Helper | Retorno |
|---|---|
| `sql "<SQL>"` | Linhas `a\|b` do banco `catraca` |
| `future [d]`, `past [d]` | ISO 8601 UTC, d dias à frente ou atrás |
| `code <curl args>` | Status HTTP |
| `location <curl args>` | `"<status> <Location>"` |
| `attr "<html>" <data-attr>` | Valores do atributo |
| `login <jar> <email> <senha>` · `login_seed` | Status (esperado `303`). `login_seed` preenche `$JAR_A`, `$JAR_B` e `$JAR_P`. `$JAR_V` é o visitante (jar vazio). |
| `mkevent <jar> <nome> <startsAt> <lotação> <preço>` | ID do evento criado (vazio se recusado) |
| `editevent <jar> <id> <nome> <startsAt> <lotação> <preço>` | Status |
| `publish <jar> <id>` · `cancel_event <jar> <id>` | Status |
| `pubevent <lotação> [preço]` | Cria e publica um evento como A. Imprime o ID. |
| `fixture_tickets <eventId> <status> <qtd> [priceCents]` | Insere ingressos direto no banco (canal web) |
| `buy_web <jar> <eventId> <cartão> [email]` | `"<status> <ticketId>"` |
| `buy_api <eventId> <cartão> [email]` · `ticket_api <id>` | Corpo e, na última linha, o status |
| `ticket_status <id>` · `wait_status <id> <status> <timeout_s>` | Status atual · tempo até atingir o status |
| `checkin <jar> <eventId> <código>` | `"<status> <outcome> \| <mensagem>"` |
| `metrics <jar> <eventId>` | `confirmed=.. pending=.. checkIns=.. availableSeats=.. refunded=.. revenueCents=..` |
| `invariant_r11` | Contagem que deve ser `0` |

### Testes automatizados como evidência (item `C00` de todo contrato)

```bash
npx vitest run --reporter=verbose > "$EVAL_TMP/vitest.txt" 2>&1; echo "exit=$?"
for id in <lista de IDs do contrato>; do grep -q "✓.*$id" "$EVAL_TMP/vitest.txt" || echo "SEM TESTE PASSANDO: $id"; done
```

**Esperado:** `exit=0` e nenhuma linha `SEM TESTE PASSANDO`. A convenção de nomes vem de testing-strategy.md: o nome do teste começa pelo ID.

**Teste não substitui os itens HTTP/SQL do contrato.** Ele é evidência adicional. Os itens verificam o comportamento observável, de forma independente.

### Formato do relatório (`docs/features/<pasta>/evaluations/<AAAA-MM-DD>-<commit7>.md`)

```markdown
# Avaliação <Fnn> — <data>
- Feature: <Fnn nome> · Commit: <hash completo> · Branch: main
- Ferramenta: Claude Code · Modelo: <modelo efetivamente usado> · Data: <AAAA-MM-DD HH:MM TZ>
- Ambiente: <SO, Node, Docker, Compose>
- Avaliador: sessão independente, sem contexto da implementação

| Item | Critérios PRD | Veredito | Evidência (resumo) |
|---|---|---|---|
| F0x-C01 | F0x-AC01 | PASS / FAIL / BLOCKED | … |

## Evidências
### F0x-C01
$ <comando exato>
<saída real>

## Veredito geral: APROVADA | REPROVADA (aprovada só com TODOS os itens PASS)
## Falhas e bloqueios
```

- Relatórios anteriores **nunca** são editados. Uma reavaliação gera um arquivo novo.
- Os valores das evidências são colados **como saíram**. Não resuma números.

## Cobertura de critérios fora dos itens de feature

A auditoria cruzada da Sessão 4 (PRD → spec → plano → contrato) chegou a três números:

- **78 de 78** IDs `F0x-ACnn` e `Xnn` aparecem na spec, no plano e no mapeamento do contrato de alguma feature;
- todo `Xnn` está no contrato de **pelo menos uma das features da sua aresta** (E1–E8);
- X00a e X00b, da aresta E0, estão em F01-C10 e F05-C02.
- **Sessão 12 (Wave 4):** os 21 novos IDs de feature (F06-AC01…AC10, F07-AC01…AC11) e os 4 novos `Xnn` (X16–X18 em F06, aresta E9–E11; X19 em F07, aresta E12) aparecem na spec, no plano e no mapeamento do contrato da feature correspondente. E2E-15 e E2E-16 entram na próxima avaliação de integração.

Os critérios abaixo **não** são itens de contrato de feature, por natureza:

| Critério | Onde é verificado |
|---|---|
| RNF01–RNF07 (harness: `up`, `down`, `gates`, seed idempotente, gateway simulado, Compose, pré-requisitos) | Verificados em B0 (Sessão 3). Todo contrato os exercita no P0. F01-C10 repete RNF04 e o `up → down → up`. A execução em Linux e macOS (RNF07) **ainda não foi verificada**, porque só houve testes em Windows. |
| RNF08 (tempos reais do gateway no modo padrão) | F03-C07, executado com `GATEWAY_DELAY_SCALE=1` |
| RNF12 (hash de senha e de chave) | F01-C09, F05-C12 |
| RNF09, RNF10, RNF11, RNF13 (artefatos, wave paralela com PRs, avaliação independente, README) | Sessões 9–11 (processo), sem item de feature |
| E2E-01…E2E-14 (cenários integrados) | Avaliação de integração na `main` (Sessão 10), em `docs/evaluations/integration-main-<data>.md` |
