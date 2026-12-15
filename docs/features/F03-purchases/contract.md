# F03 — Purchase & Ticket Lifecycle · Contrato de avaliação

Para o avaliador independente. Siga [docs/features/README.md](../README.md) (P0, helpers, relatório).

**Atenção:** o gateway roda com os **tempos reais**. Os itens C07, C13 e C15 levam cerca de 1 minuto cada.

## 1. Pré-requisitos

- P0 completo, **na `main`** com F01, F02 e F03 mergeadas.
- `source scripts/eval/helpers.sh && login_seed` → `A=303 B=303 P=303`.
- `curl` com suporte a jobs em background (bash). `xargs` não é necessário.

## 2. Dados de preparação

Seed + eventos criados nos itens com `pubevent <lotação> [preço]`. Cartões de teste:

| Cartão | Final | Comportamento esperado |
|---|---|---|
| `4111111111110001` | 0001 | aprova em 2–5 s |
| `4111111111110002` | 0002 | recusa em 2–5 s |
| `4111111111110003` | 0003 | aprova em 30–40 s |
| `4111111111110004` | 0004 | recusa em 30–40 s |
| `4111111111119999` | outro | recusa em 2–5 s |

## 3. Itens verificáveis

### F03-C00 — Testes automatizados

```bash
npx vitest run --reporter=verbose > "$EVAL_TMP/vitest.txt" 2>&1; echo "exit=$?"
for id in F03-AC01 F03-AC02 F03-AC03 F03-AC04 F03-AC05 F03-AC06 F03-AC07 F03-AC08 F03-AC09 F03-AC10 F03-AC11 \
          F03-AC12 F03-AC13 F03-AC14 F03-AC15 F03-AC16 F03-AC17 X03 X04 X05 X06 X07; do
  grep -q "✓.*$id" "$EVAL_TMP/vitest.txt" || echo "SEM TESTE PASSANDO: $id"; done
grep -E "✓.*F03-AC06" "$EVAL_TMP/vitest.txt"   # devem aparecer >= 2 rodadas
```

**Esperado:** `exit=0`, nenhuma linha `SEM TESTE PASSANDO` e pelo menos 2 linhas `F03-AC06` (rodadas).

### F03-C01 — Compra responde `pending` sem esperar o gateway (F03-AC01, F03-AC02)

```bash
E=$(pubevent 10 120.00)
t0=$(node -e 'console.log(Date.now())'); R=$(buy_web "$JAR_P" "$E" 4111111111110001); t1=$(node -e 'console.log(Date.now())')
echo "$R tempo_ms=$((t1 - t0))"; T=$(cut -d' ' -f2 <<<"$R")
sql "SELECT t.status, t.channel, (SELECT count(*) FROM payment_jobs j WHERE j.ticket_id = t.id) FROM tickets t WHERE t.id = '$T'"
sql "SELECT count(*) FROM tickets WHERE event_id = '$E'"
```

**Esperado:**
- `303 <uuid>` com `tempo_ms` < 2000 (o tempo inclui a inicialização do node, então o valor é conservador);
- SQL `pending|web|1`;
- `1` ingresso no evento (uma compra, um ingresso).

### F03-C02 — Validação antes de criar o ingresso (F03-AC03)

```bash
n0=$(sql "SELECT (SELECT count(*) FROM tickets) || '/' || (SELECT count(*) FROM payment_jobs)")
for c in 411111111111000 41111111111100011 4111abcd11110001 "4111 1111 1111 0001" ""; do echo "$(buy_web "$JAR_P" "$E" "$c" | cut -d' ' -f1) cartão='$c'"; done
echo "$(buy_web "$JAR_P" "$E" 4111111111110001 nao-email | cut -d' ' -f1) email=nao-email"
echo "antes=$n0 depois=$(sql "SELECT (SELECT count(*) FROM tickets) || '/' || (SELECT count(*) FROM payment_jobs)")"
```

**Esperado:** 6 linhas com `422` · `antes` = `depois`.

### F03-C03 — Evento indisponível (F03-AC04, X04)

```bash
D=$(mkevent "$JAR_A" "Rascunho C03" "$(future 30)" 5 10); C=$(pubevent 5); cancel_event "$JAR_A" "$C" >/dev/null
echo "draft=$(buy_web "$JAR_P" "$D" 4111111111110001) cancelado=$(buy_web "$JAR_P" "$C" 4111111111110001) inexistente=$(buy_web "$JAR_P" 00000000-0000-4000-8000-000000000000 4111111111110001) invalido=$(buy_web "$JAR_P" abc 4111111111110001)"
sql "SELECT count(*) FROM tickets WHERE event_id IN ('$D', '$C')"
```

**Esperado:** `draft=404 cancelado=404 inexistente=404 invalido=404` (sem ID) · `0`.

### F03-C04 — Pendente ocupa vaga; recusa libera (F03-AC05, F03-AC08)

```bash
E1=$(pubevent 1)
R1=$(buy_web "$JAR_P" "$E1" 4111111111110002); echo "1ª=$R1 2ª=$(buy_web "$JAR_P" "$E1" 4111111111110001 | cut -d' ' -f1)"
wait_status "$(cut -d' ' -f2 <<<"$R1")" declined 10
echo "3ª=$(buy_web "$JAR_P" "$E1" 4111111111110001 | cut -d' ' -f1)"
```

**Esperado:**
- `1ª=303 <id>`;
- `2ª=409` (a pendente ocupa a única vaga);
- `wait_status` imprime um tempo ≤ `6s`;
- `3ª=303` (a recusa liberou a vaga).

### F03-C05 — Vitrine reflete a ocupação; lotação não cai abaixo das ocupadas com ingressos reais (X05)

```bash
E5=$(pubevent 4); before=$(curl -s "$BASE/events/$E5" | grep -o 'data-available-seats="[0-9]*"' | head -1)
buy_web "$JAR_P" "$E5" 4111111111110003 >/dev/null; buy_web "$JAR_P" "$E5" 4111111111110003 >/dev/null
after=$(curl -s "$BASE/events/$E5" | grep -o 'data-available-seats="[0-9]*"' | head -1); echo "$before → $after"
echo "reduzir_para_1=$(editevent "$JAR_A" "$E5" E5 "$(future 30)" 1 100.00) reduzir_para_2=$(editevent "$JAR_A" "$E5" E5 "$(future 30)" 2 100.00)"
```

**Esperado:** `data-available-seats="4" → data-available-seats="2"` · `reduzir_para_1=422 reduzir_para_2=303`.

### F03-C06 — **Concorrência R07**: 30 compras simultâneas, lotação 5, 2 rodadas (F03-AC06)

```bash
for round in 1 2; do
  ER=$(pubevent 5); : > "$EVAL_TMP/r$round.txt"
  for i in $(seq 1 30); do buy_web "$JAR_P" "$ER" 4111111111110003 >> "$EVAL_TMP/r$round.txt" & done; wait
  echo "rodada $round evento=$ER: aceitas=$(grep -c '^303 ' "$EVAL_TMP/r$round.txt") sold_out=$(grep -c '^409' "$EVAL_TMP/r$round.txt") outros=$(grep -vcE '^(303 |409)' "$EVAL_TMP/r$round.txt") banco=$(sql "SELECT count(*) FROM tickets WHERE event_id='$ER' AND status IN ('pending','confirmed')")"
done
```

**Esperado**, em cada rodada: `aceitas=5 sold_out=25 outros=0 banco=5`. O cartão `0003` mantém os ingressos `pending` durante o teste, então as vagas só são ocupadas pela reserva. Repita mais uma vez se quiser reforçar a evidência. Todas as rodadas devem dar 5/25.

### F03-C07 — Gateway: resultado e atraso por final de cartão (F03-AC07)

```bash
E7=$(pubevent 20)
for c in 4111111111110001 4111111111110002 4111111111110003 4111111111110004 4111111111119999; do
  echo "$c $(buy_web "$JAR_P" "$E7" "$c" | cut -d' ' -f2)"; done > "$EVAL_TMP/c07.txt"
sleep 45
while read -r c t; do echo "$c $(sql "SELECT status || ' ' || round(extract(epoch FROM status_changed_at - created_at)::numeric, 1) FROM tickets WHERE id = '$t'")"; done < "$EVAL_TMP/c07.txt"
```

**Esperado** (status e segundos entre a compra e a mudança de status):

| Final | Status | Segundos |
|---|---|---|
| `…0001` | `confirmed` | entre 2.0 e 5.5 |
| `…0002` | `declined` | entre 2.0 e 5.5 |
| `…0003` | `confirmed` | entre 30.0 e 40.5 |
| `…0004` | `declined` | entre 30.0 e 40.5 |
| `…9999` | `declined` | entre 2.0 e 5.5 |

A folga de 0,5 s corresponde ao polling do worker (250 ms).

### F03-C08 — Preço histórico (F03-AC09, X06)

```bash
E8=$(pubevent 10 100.00); Ta=$(buy_web "$JAR_P" "$E8" 4111111111110001 | cut -d' ' -f2)
editevent "$JAR_A" "$E8" E8 "$(future 30)" 10 200.00 >/dev/null; Tb=$(buy_web "$JAR_P" "$E8" 4111111111110001 | cut -d' ' -f2)
sql "SELECT price_cents FROM tickets WHERE id IN ('$Ta','$Tb') ORDER BY created_at"; sql "SELECT price_cents FROM events WHERE id='$E8'"
```

**Esperado:** `10000` e `20000` (nesta ordem) · evento `20000`.

### F03-C09 — Código único (F03-AC10)

```bash
sql "SELECT count(*) = count(DISTINCT code), bool_and(code ~ '^CAT-[0-9A-Z]{4}-[0-9A-Z]{4}$') FROM tickets WHERE code LIKE 'CAT-%'"
sql "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'tickets_code_key'"
```

**Esperado:** `t|t` · `UNIQUE (code)`.

### F03-C10 — "Meus ingressos" (F03-AC11, X03)

```bash
PG=$(curl -s -b "$JAR_P" "$BASE/my-tickets")
echo "linhas=$(grep -c 'data-ticket-id=' <<<"$PG") status=$(attr "$PG" data-ticket-status | sort | uniq -c | tr '\n' ' ')"
grep -c "data-ticket-id=\"$Ta\"" <<<"$PG"; grep -o "data-ticket-code=\"CAT-[^\"]*\"" <<<"$PG" | head -2
sql "SELECT count(*) FROM tickets WHERE buyer_user_id = (SELECT id FROM users WHERE email='participante@catraca.local')"
OUT="outro.$(date +%s)@example.com"; code -c "$EVAL_TMP/o.jar" -X POST "$BASE/signup" --data-urlencode "name=Outro" --data-urlencode "email=$OUT" --data-urlencode "password=senha-forte-1"; echo
curl -s -b "$EVAL_TMP/o.jar" "$BASE/my-tickets" | grep -c 'data-ticket-id='
# X03: ingresso de canal partner com o e-mail do participante NÃO aparece (A09)
sql "INSERT INTO tickets (event_id, code, status, price_cents, channel, buyer_email, partner_key_id) SELECT '$E8', 'FX-PARTNER-1', 'pending', 100, 'partner', 'participante@catraca.local', id FROM partner_api_keys LIMIT 1" >/dev/null
curl -s -b "$JAR_P" "$BASE/my-tickets" | grep -c 'FX-PARTNER-1'
```

**Esperado:**
- `linhas` = o valor do SQL de `buyer_user_id`, com os status refletindo o gateway (`confirmed`, `declined`, `pending`…);
- `1` (o ingresso `$Ta` aparece) e códigos `CAT-…`;
- o cadastro do outro participante retorna `303`, e ele vê `0` ingressos;
- `0` para `FX-PARTNER-1`.

### F03-C11 — Cancelamento: cascata, ≤ 10 s, rollback (F03-AC12, X07)

```bash
E11=$(pubevent 10); Tc=$(buy_web "$JAR_P" "$E11" 4111111111110001 | cut -d' ' -f2); wait_status "$Tc" confirmed 8
Tp=$(buy_web "$JAR_P" "$E11" 4111111111110003 | cut -d' ' -f2); Td=$(buy_web "$JAR_P" "$E11" 4111111111110002 | cut -d' ' -f2); wait_status "$Td" declined 8
t0=$(node -e 'console.log(Date.now())'); cancel_event "$JAR_A" "$E11"; t1=$(node -e 'console.log(Date.now())'); echo " cancel_ms=$((t1-t0))"
sql "SELECT (SELECT status FROM tickets WHERE id='$Tc') || ' ' || (SELECT status FROM tickets WHERE id='$Tp') || ' ' || (SELECT status FROM tickets WHERE id='$Td')"
```

**Esperado:**
- os `wait_status` imprimem tempos ≤ `6s`;
- `303` e `cancel_ms` < 10000;
- `refunded cancelled declined`, já na primeira leitura logo após o `303`.

A parte "handler falha → nada muda" é verificada pelo teste `X07` em C00.

### F03-C12 — Transições proibidas (F03-AC16)

```bash
grep -rnE "REPEATABLE READ|SERIALIZABLE|setStatus" src/modules/tickets src/modules/payments || echo "nenhum"
grep -rn "UPDATE tickets" src/modules | grep -v "WHERE" || echo "todo UPDATE tickets tem WHERE"
grep -n "✓.*F03-AC16" "$EVAL_TMP/vitest.txt" | head -3
```

**Esperado:** `nenhum` · `todo UPDATE tickets tem WHERE` (inspecione as ocorrências; cada uma deve ter o estado de origem no `WHERE`) · teste F03-AC16 passando.

### F03-C13 — **Resposta tardia não sobrescreve o cancelamento (R11)** (F03-AC13)

```bash
E13=$(pubevent 10)
T3=$(buy_web "$JAR_P" "$E13" 4111111111110003 | cut -d' ' -f2); T4=$(buy_web "$JAR_P" "$E13" 4111111111110004 | cut -d' ' -f2)
cancel_event "$JAR_A" "$E13"; echo
echo "logo após: $(ticket_status "$T3") $(ticket_status "$T4")"
sleep 45
echo "após 45 s: $(ticket_status "$T3") $(ticket_status "$T4") jobs=$(sql "SELECT string_agg(status, ',' ORDER BY card_last4) FROM payment_jobs WHERE ticket_id IN ('$T3','$T4')") invariante=$(invariant_r11)"
```

**Esperado:** `303` · `logo após: cancelled cancelled` · `após 45 s: cancelled cancelled jobs=discarded,discarded invariante=0`.

### F03-C14 — Corrida cancelamento × worker (F03-AC14)

```bash
grep -E "✓.*F03-AC14" "$EVAL_TMP/vitest.txt"
echo "invariante global=$(invariant_r11)"
```

**Esperado:** o teste passa (20 repetições) e `invariante global=0`, considerando todos os eventos criados neste contrato.

### F03-C15 — Outbox sobrevive a reinício (F03-AC15)

```bash
E15=$(pubevent 5); T15=$(buy_web "$JAR_P" "$E15" 4111111111110003 | cut -d' ' -f2)
npm run down >/dev/null 2>&1 && npm run up >/dev/null 2>&1; echo "status após reinício: $(ticket_status "$T15")"
wait_status "$T15" confirmed 60; sql "SELECT status, attempts FROM payment_jobs WHERE ticket_id='$T15'"
login_seed
```

**Esperado:**
- `status após reinício: pending`;
- `wait_status` imprime um tempo, não `TIMEOUT`;
- `done|1`;
- `login_seed` volta a dar `303` (o reinício apaga as sessões só se o volume for apagado; aqui não é).

### F03-C16 — Visitante, organizador e canal web (F03-AC17)

```bash
E16=$(pubevent 5)
echo "visitante=$(location -b "$JAR_V" -X POST "$BASE/events/$E16/purchase" --data-urlencode cardNumber=4111111111110001 --data-urlencode buyerEmail=a@b.co)"
echo "organizador=$(buy_web "$JAR_A" "$E16" 4111111111110001)"
T16=$(buy_web "$JAR_P" "$E16" 4111111111110001 | cut -d' ' -f2)
sql "SELECT channel, buyer_user_id = (SELECT id FROM users WHERE email='participante@catraca.local'), partner_key_id IS NULL FROM tickets WHERE id='$T16'"
```

**Esperado:** `visitante=303 /login?next=%2Fevents%2F<E16>` · `organizador=403` · `web|t|t`.

## 4. Evidência a guardar

Os comandos e as saídas de todos os itens. Os arquivos `$EVAL_TMP/r1.txt`, `r2.txt` e `c07.txt`. Os trechos do `vitest.txt`. A saída de `npm run gates`. Em caso de falha, as últimas 50 linhas de `.run/app.log`.

## 5. Mapeamento PRD → itens

| Critério PRD | Itens | Critério PRD | Itens |
|---|---|---|---|
| F03-AC01 | C00, C01 | F03-AC10 | C00, C09 |
| F03-AC02 | C00, C01 | F03-AC11 | C00, C10 |
| F03-AC03 | C00, C02 | F03-AC12 | C00, C11 |
| F03-AC04 | C00, C03 | F03-AC13 | C00, C13 |
| F03-AC05 | C00, C04 | F03-AC14 | C00, C14 |
| F03-AC06 | C00, **C06** | F03-AC15 | C00, C15 |
| F03-AC07 | C00, C07 | F03-AC16 | C00, C12 |
| F03-AC08 | C00, C04 | F03-AC17 | C00, C16 |
| F03-AC09 | C00, C08 | | |
| X03 | C00, C10 | X06 | C00, C08 |
| X04 | C00, C03 | X07 | C00, C11 |
| X05 | C00, C05 | RNF08 (tempos no modo padrão) | C07 |
