# F06 — Event Tickets · Contrato de avaliação

Para o avaliador independente. Siga [docs/features/README.md](../README.md) (P0, helpers, relatório).

## 1. Pré-requisitos

- P0 completo, **na `main`** com F01–F06 mergeadas. F07 pode ou não estar. Este contrato não depende dela.
- `source scripts/eval/helpers.sh && login_seed` → `A=303 B=303 P=303`.
- Gateway com tempos reais. **C01 a C06 rodam em sequência, sem pausa**: o ingresso `T4` (final `0003`) precisa continuar `pending` até o cancelamento em C06 (30–40 s após a compra). Se `T4` deixar de ser `pending` antes de C06, refaça de C01 com evento novo e registre o fato.

## 2. Dados de preparação

Helpers locais deste contrato (cole no mesmo shell, depois dos helpers comuns):

```bash
# página de gestão, com filtro opcional
tickets_page() { curl -s -b "$1" "$BASE/organizer/events/$2${3:+?ticketStatus=$3}"; }
# linhas da seção: code|status|channel|checkedIn|priceCents (ordem da página)
ticket_rows() {
  tickets_page "$@" | grep -o '<tr data-event-ticket [^>]*>' |
    sed -E 's/.*data-ticket-code="([^"]*)".*data-ticket-status="([^"]*)".*data-ticket-channel="([^"]*)".*data-checked-in="([^"]*)".*data-price-cents="([^"]*)".*/\1|\2|\3|\4|\5/'
}
ticket_count() { tickets_page "$@" | grep -o 'data-ticket-count="[0-9]*"' | grep -o '[0-9]*'; }
# as mesmas colunas direto do banco, na ordem de criação
db_rows() {
  sql "SELECT code||'|'||status||'|'||channel||'|'||CASE WHEN checked_in THEN 'true' ELSE 'false' END||'|'||price_cents
       FROM tickets WHERE event_id = '$1' ${2:+AND status = '$2'} ORDER BY created_at, id"
}
api_id() { buy_api "$@" | head -1 | sed -E 's/.*"ticketId":"([^"]*)".*/\1/'; }
code_of() { sql "SELECT code FROM tickets WHERE id = '$1'"; }
```

Cenário principal **E** (lotação 10), montado em C01: `T1` web `0001` a R$ 100,00 → preço muda para R$ 150,00 → `T2` API `0002`, `T3` API `0001`, `T4` web `0003`.

## 3. Itens verificáveis

### F06-C00 — Testes automatizados

```bash
npx vitest run --reporter=verbose > "$EVAL_TMP/vitest.txt" 2>&1; echo "exit=$?"
for id in F06-AC01 F06-AC02 F06-AC03 F06-AC04 F06-AC05 F06-AC06 F06-AC07 F06-AC08 F06-AC09 F06-AC10 X16 X17 X18; do
  grep -q "✓.*$id" "$EVAL_TMP/vitest.txt" || echo "SEM TESTE PASSANDO: $id"; done
```

**Esperado:** `exit=0` e nenhuma linha `SEM TESTE PASSANDO`.

### F06-C01 — Lista completa dos dois canais, pelo caminho real (F06-AC01, X17)

```bash
E=$(pubevent 10 100.00)
T1=$(buy_web "$JAR_P" "$E" 4111111111110001 | cut -d' ' -f2); wait_status "$T1" confirmed 8
editevent "$JAR_A" "$E" "Cenario F06" "$(future 30)" 10 150.00; echo
T2=$(api_id "$E" 4111111111110002); T3=$(api_id "$E" 4111111111110001)
wait_status "$T2" declined 8; wait_status "$T3" confirmed 8
T4=$(buy_web "$JAR_P" "$E" 4111111111110003 | cut -d' ' -f2)
checkin "$JAR_A" "$E" "$(code_of "$T1")"
ticket_rows "$JAR_A" "$E" | sed -E 's/^[^|]*\|//'
diff <(ticket_rows "$JAR_A" "$E") <(db_rows "$E") && echo "lista = banco"
echo "count=$(ticket_count "$JAR_A" "$E")"
tickets_page "$JAR_A" "$E" | grep -o '<tr data-event-ticket [^>]*>' | head -1
```

**Esperado:**
- `editevent` → `303`; os três `wait_status` imprimem ≤ `6s`; o check-in → `200 ok | Entrada liberada`;
- linhas sem o código, nesta ordem:

```text
confirmed|web|true|10000
declined|partner|false|15000
confirmed|partner|false|15000
pending|web|false|15000
```

- `lista = banco` e `count=4`;
- a primeira `<tr>` tem os atributos na ordem `data-event-ticket data-ticket-id data-ticket-code data-ticket-status data-ticket-channel data-checked-in data-price-cents`.

### F06-C02 — Somente ingressos do evento; estado vazio (F06-AC02)

```bash
O=$(pubevent 5); fixture_tickets "$O" confirmed 2
for c in $(sql "SELECT code FROM tickets WHERE event_id='$O'"); do ticket_rows "$JAR_A" "$E" | grep -c "^$c|"; done
Z=$(pubevent 5); echo "vazio count=$(ticket_count "$JAR_A" "$Z") marcador=$(tickets_page "$JAR_A" "$Z" | grep -c 'data-event-tickets-empty')"
```

**Esperado:** `0` e `0` (os códigos de O não aparecem em E), e `vazio count=0 marcador=1`.

### F06-C03 — Preço histórico (F06-AC03)

```bash
before=$(ticket_rows "$JAR_A" "$E")
editevent "$JAR_A" "$E" "Cenario F06" "$(future 30)" 10 300.00; echo
diff <(echo "$before") <(ticket_rows "$JAR_A" "$E") && echo "preços inalterados"
grep -c '30000' <<<"$(ticket_rows "$JAR_A" "$E")"
```

**Esperado:** `303`, `preços inalterados` e `0`.

### F06-C04 — Filtro por status (F06-AC04)

```bash
for s in pending confirmed declined cancelled refunded; do
  echo "$s page=$(ticket_count "$JAR_A" "$E" "$s") rows=$(ticket_rows "$JAR_A" "$E" "$s" | wc -l | tr -d ' ') db=$(db_rows "$E" "$s" | grep -c .) outros=$(ticket_rows "$JAR_A" "$E" "$s" | grep -vc "|$s|")"
done
for f in all xyz ''; do echo "filtro='$f' count=$(curl -s -b "$JAR_A" "$BASE/organizer/events/$E?ticketStatus=$f" | grep -o 'data-ticket-count="[0-9]*" data-ticket-filter="[a-z]*"')"; done
```

**Esperado:**

```text
pending page=1 rows=1 db=1 outros=0
confirmed page=2 rows=2 db=2 outros=0
declined page=1 rows=1 db=1 outros=0
cancelled page=0 rows=0 db=0 outros=0
refunded page=0 rows=0 db=0 outros=0
filtro='all' count=data-ticket-count="4" data-ticket-filter="all"
filtro='xyz' count=data-ticket-count="4" data-ticket-filter="all"
filtro='' count=data-ticket-count="4" data-ticket-filter="all"
```

### F06-C05 — Consistência com o painel (F06-AC05)

```bash
metrics "$JAR_A" "$E"
r=$(ticket_rows "$JAR_A" "$E")
echo "lista confirmed=$(grep -c '|confirmed|' <<<"$r") pending=$(grep -c '|pending|' <<<"$r") checkIns=$(grep -c '|confirmed|[a-z]*|true|' <<<"$r") refunded=$(grep -c '|refunded|' <<<"$r")"
```

**Esperado:** `confirmed=2 pending=1 checkIns=1 availableSeats=7 refunded=0 revenueCents=25000` e `lista confirmed=2 pending=1 checkIns=1 refunded=0`.

### F06-C06 — Após o cancelamento (F06-AC06, X17)

```bash
echo "T4 antes=$(ticket_status "$T4")"
cancel_event "$JAR_A" "$E"; echo
ticket_rows "$JAR_A" "$E" | sed -E 's/^[^|]*\|//'
diff <(ticket_rows "$JAR_A" "$E") <(db_rows "$E") && echo "lista = banco"
metrics "$JAR_A" "$E"
```

**Esperado:**
- `T4 antes=pending` e `303`;
- linhas, nesta ordem:

```text
refunded|web|true|10000
declined|partner|false|15000
refunded|partner|false|15000
cancelled|web|false|15000
```

- `lista = banco`;
- `confirmed=0 pending=0 checkIns=0 availableSeats=0 refunded=2 revenueCents=0`.

### F06-C07 — Isolamento e 404 idêntico (F06-AC07, X16, X18)

```bash
echo "B=$(code -b "$JAR_B" "$BASE/organizer/events/$E") B_filtro=$(code -b "$JAR_B" "$BASE/organizer/events/$E?ticketStatus=confirmed") P=$(code -b "$JAR_P" "$BASE/organizer/events/$E") V=$(location -b "$JAR_V" "$BASE/organizer/events/$E")"
curl -s -b "$JAR_B" "$BASE/organizer/events/$E" > "$EVAL_TMP/b.html"
curl -s -b "$JAR_B" "$BASE/organizer/events/00000000-0000-0000-0000-000000000000" > "$EVAL_TMP/nx.html"
cmp -s "$EVAL_TMP/b.html" "$EVAL_TMP/nx.html" && echo "404 idêntico"
grep -cE "CAT-|data-event-ticket|participante@catraca|cliente@example" "$EVAL_TMP/b.html"
tickets_page "$JAR_A" "$E" | grep -oE 'data-dashboard|data-checkin-form|data-event-tickets-section' | sort -u
```

**Esperado:**
- `B=404 B_filtro=404 P=403 V=303 /login?next=…`;
- `404 idêntico`;
- `0` (nenhum código nem e-mail de comprador de E; a página 404 genérica usa o menu de visitante);
- as três seções: `data-checkin-form`, `data-dashboard`, `data-event-tickets-section`.

### F06-C08 — Escape de HTML (F06-AC08)

```bash
X=$(pubevent 5)
sql "INSERT INTO tickets (event_id, code, status, price_cents, channel, buyer_email, partner_key_id)
     SELECT '$X', 'CAT-XSS-0001', 'confirmed', 10000, 'partner', '<script>alert(1)</script>@x.com', id FROM partner_api_keys LIMIT 1" >/dev/null
p=$(tickets_page "$JAR_A" "$X")
echo "cru=$(grep -c '<script>alert' <<<"$p") escapado=$(grep -c '&lt;script&gt;alert' <<<"$p")"
```

**Esperado:** `cru=0` e `escapado` ≥ `1`.

### F06-C09 — Sem dados sensíveis e somente leitura (F06-AC09, F06-AC10)

```bash
p=$(tickets_page "$JAR_A" "$E")
uid=$(seed_user_id participante@catraca.local); kid=$(sql "SELECT id FROM partner_api_keys LIMIT 1")
echo "cartao=$(grep -cE '411111111111|card_?last_?4|cardLast4' <<<"$p") buyer_user_id=$(grep -c "$uid" <<<"$p") partner_key_id=$(grep -c "$kid" <<<"$p")"
grep -rnE "INSERT|UPDATE|DELETE|withTransaction" src/modules/event-tickets || echo "somente leitura"
grep -rnE "markCheckedIn|applyGatewayResult|cancelEventTickets|modules/(tickets|checkin|dashboard|partner-api)" src/modules/event-tickets || echo "sem transições nem módulos proibidos"
grep -rnE "events\.price_cents|e\.price_cents" src/modules/event-tickets || echo "não usa preço vigente"
```

**Esperado:** `cartao=0 buyer_user_id=0 partner_key_id=0`, `somente leitura`, `sem transições nem módulos proibidos` e `não usa preço vigente`.

## 4. Evidência a guardar

Os comandos e as saídas completas, `$EVAL_TMP/b.html`, `$EVAL_TMP/nx.html`, os trechos do `vitest.txt` e a saída de `npm run gates`.

## 5. Mapeamento PRD → itens

| Critério PRD | Itens |
|---|---|
| F06-AC01 | C00, C01 |
| F06-AC02 | C00, C02 |
| F06-AC03 | C00, C01, C03 |
| F06-AC04 | C00, C04 |
| F06-AC05 | C00, C05 |
| F06-AC06 | C00, C06 |
| F06-AC07 | C00, C07 |
| F06-AC08 | C00, C08 |
| F06-AC09 | C00, C09 |
| F06-AC10 | C00, C09 |
| X16 | C00, C07 |
| X17 | C00, C01, C06 |
| X18 | C00, C07 |
