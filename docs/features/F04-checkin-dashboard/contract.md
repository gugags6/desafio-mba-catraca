# F04 — Check-in & Dashboard · Contrato de avaliação

Para o avaliador independente. Siga [docs/features/README.md](../README.md) (P0, helpers, relatório).

## 1. Pré-requisitos

- P0 completo, **na `main`** com F01–F04 mergeadas. F05 pode ou não estar. Este contrato não depende dela.
- `source scripts/eval/helpers.sh && login_seed` → `A=303 B=303 P=303`.

## 2. Dados de preparação

Cenário principal **S**: evento de A com lotação 10, montado em C01. Ingressos do canal `partner` entram por SQL, com a chave seed.

```bash
partner_ticket() { # <eventId> <status> <priceCents> <code>
  sql "INSERT INTO tickets (event_id, code, status, price_cents, channel, buyer_email, partner_key_id)
       SELECT '$1', '$4', '$2', $3, 'partner', 'parceiro@example.com', id FROM partner_api_keys LIMIT 1" >/dev/null; }
code_of() { sql "SELECT code FROM tickets WHERE id = '$1'"; }
```

## 3. Itens verificáveis

### F04-C00 — Testes automatizados

```bash
npx vitest run --reporter=verbose > "$EVAL_TMP/vitest.txt" 2>&1; echo "exit=$?"
for id in F04-AC01 F04-AC02 F04-AC03 F04-AC04 F04-AC05 F04-AC06 F04-AC07 F04-AC08 F04-AC09 F04-AC10 F04-AC11 F04-AC12 X08 X09 X10 X11 X12; do
  grep -q "✓.*$id" "$EVAL_TMP/vitest.txt" || echo "SEM TESTE PASSANDO: $id"; done
```

**Esperado:** `exit=0` e nenhuma linha `SEM TESTE PASSANDO`.

### F04-C01 — Montagem do cenário S e check-in feliz (F04-AC06, X11 parte 1)

```bash
S=$(pubevent 10 100.00)
T1=$(buy_web "$JAR_P" "$S" 4111111111110001 | cut -d' ' -f2); wait_status "$T1" confirmed 8          # web, 10000, worker real
editevent "$JAR_A" "$S" "Cenario S" "$(future 30)" 10 150.00 >/dev/null
partner_ticket "$S" confirmed 15000 CAT-PART-0002      # t2 partner confirmed
partner_ticket "$S" pending   15000 CAT-PART-0003      # t3 pendente (sem job: fica pendente)
partner_ticket "$S" declined  15000 CAT-PART-0004      # t4 recusado
checkin "$JAR_A" "$S" "$(code_of "$T1")"
sql "SELECT checked_in, checked_in_at IS NOT NULL FROM tickets WHERE id = '$T1'"
```

**Esperado:**
- `wait_status` imprime ≤ `6s`;
- `200 ok | Entrada liberada`;
- `t|t`.

### F04-C02 — As cinco mensagens exatas (F04-AC01…AC05)

```bash
OTHER=$(pubevent 5); TO=$(buy_web "$JAR_P" "$OTHER" 4111111111110001 | cut -d' ' -f2); wait_status "$TO" confirmed 8 >/dev/null
echo "AC01 $(checkin "$JAR_A" "$S" CAT-NAOE-XIST)"
echo "AC02 $(checkin "$JAR_A" "$S" "$(code_of "$TO")")"
echo "AC04 $(checkin "$JAR_A" "$S" CAT-PART-0003)"
echo "AC04b $(checkin "$JAR_A" "$S" CAT-PART-0004)"
echo "AC05 $(checkin "$JAR_A" "$S" "$(code_of "$T1")")"
echo "AC06 $(checkin "$JAR_A" "$S" "  cat-part-0002 ")"
```

**Esperado**, linha a linha, com o texto exato:

```text
AC01 200 invalid | Ingresso inválido para este evento
AC02 200 invalid | Ingresso inválido para este evento
AC04 200 notConfirmed | Ingresso não confirmado
AC04b 200 notConfirmed | Ingresso não confirmado
AC05 200 alreadyUsed | Ingresso já utilizado
AC06 200 ok | Entrada liberada
```

A última linha também prova a normalização do código (A11).

### F04-C03 — Painel do cenário S (F04-AC09, F04-AC12, X09, X12)

```bash
editevent "$JAR_A" "$S" "Cenario S" "$(future 30)" 10 200.00 >/dev/null     # preço vigente sobe para 200,00
metrics "$JAR_A" "$S"
sql "SELECT sum(price_cents) FILTER (WHERE status='confirmed'), count(*) FILTER (WHERE status='confirmed' AND checked_in) FROM tickets WHERE event_id='$S'"
curl -s "$BASE/events/$S" | grep -o 'data-available-seats="[0-9]*"' | head -1
```

**Esperado:**
- `confirmed=2 pending=1 checkIns=2 availableSeats=7 refunded=0 revenueCents=25000`. Os check-ins são 2 porque t1 e t2 entraram em C01/C02. A receita é 10000 + 15000, **não** 2 × 20000.
- SQL `25000|2`, igual ao painel (X12).
- Vitrine `data-available-seats="7"`, igual ao painel (X09).

### F04-C04 — Check-in concorrente (F04-AC08)

```bash
C4=$(pubevent 5); T4=$(buy_web "$JAR_P" "$C4" 4111111111110001 | cut -d' ' -f2); wait_status "$T4" confirmed 8 >/dev/null; K=$(code_of "$T4")
: > "$EVAL_TMP/cc.txt"; for i in $(seq 1 10); do checkin "$JAR_A" "$C4" "$K" >> "$EVAL_TMP/cc.txt" & done; wait
sort "$EVAL_TMP/cc.txt" | uniq -c
```

**Esperado:** exatamente `1 200 ok | Entrada liberada` e `9 200 alreadyUsed | Ingresso já utilizado`.

### F04-C05 — Pendente real do worker não entra (X11 parte 2)

```bash
TP=$(buy_web "$JAR_P" "$C4" 4111111111110003 | cut -d' ' -f2)
checkin "$JAR_A" "$C4" "$(code_of "$TP")"
```

**Esperado:** `200 notConfirmed | Ingresso não confirmado` (o ingresso está `pending`, aguardando 30–40 s).

### F04-C06 — Após o cancelamento: mensagem 2, precedência e painel zerado (F04-AC03, F04-AC07, F04-AC10, X10)

```bash
cancel_event "$JAR_A" "$S" >/dev/null
echo "refunded+usado $(checkin "$JAR_A" "$S" "$(code_of "$T1")")"
echo "pendente→cancelled $(checkin "$JAR_A" "$S" CAT-PART-0003)"
echo "inexistente $(checkin "$JAR_A" "$S" CAT-NAOE-XIST)"
echo "precedência_outro_cancelado $(checkin "$JAR_A" "$C4" "$(code_of "$T1")")"
metrics "$JAR_A" "$S"
sql "SELECT status, count(*) FROM tickets WHERE event_id='$S' GROUP BY status ORDER BY status"
```

**Esperado:**

```text
refunded+usado 200 cancelled | Evento cancelado
pendente→cancelled 200 cancelled | Evento cancelado
inexistente 200 invalid | Ingresso inválido para este evento
precedência_outro_cancelado 200 invalid | Ingresso inválido para este evento
confirmed=0 pending=0 checkIns=0 availableSeats=0 refunded=2 revenueCents=0
```

SQL: `cancelled|1`, `declined|1`, `refunded|2`. Os dois `refunded` são t1 e t2, e t3 virou `cancelled`.

### F04-C07 — Isolamento: participante e organizador B (F04-AC11, X08)

```bash
K2=$(code_of "$TO"); before=$(sql "SELECT checked_in FROM tickets WHERE id='$TO'")
echo "B_checkin=$(code -b "$JAR_B" -X POST "$BASE/organizer/events/$OTHER/checkin" --data-urlencode "code=$K2") B_painel=$(code -b "$JAR_B" "$BASE/organizer/events/$OTHER")"
echo "P_checkin=$(code -b "$JAR_P" -X POST "$BASE/organizer/events/$OTHER/checkin" --data-urlencode "code=$K2") V_checkin=$(location -b "$JAR_V" -X POST "$BASE/organizer/events/$OTHER/checkin" --data-urlencode "code=$K2")"
curl -s -b "$JAR_B" -X POST "$BASE/organizer/events/$OTHER/checkin" --data-urlencode "code=$K2" | grep -cE 'data-metric|data-checkin-result'
echo "checked_in antes=$before depois=$(sql "SELECT checked_in FROM tickets WHERE id='$TO'")"
```

**Esperado:**
- `B_checkin=404 B_painel=404`;
- `P_checkin=403 V_checkin=303 /login?next=…`;
- `0`;
- `checked_in antes=f depois=f`.

### F04-C08 — Textos fixos e ausência de preço vigente no painel (inspeção)

```bash
grep -rnE "Ingresso inválido|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada" src/modules/checkin src/modules/dashboard || echo "textos só em CHECKIN_MESSAGES"
grep -rnE "events\.price_cents|e\.price_cents" src/modules/dashboard || echo "painel não usa preço vigente"
```

**Esperado:** as duas mensagens de "ok".

## 4. Evidência a guardar

Os comandos e as saídas completas, `$EVAL_TMP/cc.txt`, os trechos do `vitest.txt` e a saída de `npm run gates`.

## 5. Mapeamento PRD → itens

| Critério PRD | Itens |
|---|---|
| F04-AC01 | C00, C02, C06 |
| F04-AC02 | C00, C02 |
| F04-AC03 | C00, C06 |
| F04-AC04 | C00, C02 |
| F04-AC05 | C00, C02 |
| F04-AC06 | C00, C01, C02 |
| F04-AC07 | C00, C06 |
| F04-AC08 | C00, C04 |
| F04-AC09 | C00, C03 |
| F04-AC10 | C00, C06 |
| F04-AC11 | C00, C07 |
| F04-AC12 | C00, C03, C08 |
| X08 | C00, C07 |
| X09 | C00, C03 |
| X10 | C00, C06 |
| X11 | C00, C01, C05 |
| X12 | C00, C03, C08 |
