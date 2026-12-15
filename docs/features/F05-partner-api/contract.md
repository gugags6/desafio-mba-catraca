# F05 — Partner API · Contrato de avaliação

Para o avaliador independente. Siga [docs/features/README.md](../README.md) (P0, helpers, relatório). Este é o contrato HTTP **fixo** do brief, e os corpos são comparados **byte a byte**.

## 1. Pré-requisitos

- P0 completo, **na `main`** com F01, F02, F03 e F05 mergeadas.
- `source scripts/eval/helpers.sh && login_seed` → `A=303 B=303 P=303`. A web é necessária para X14 e X15.
- `$KEY` = `ck_local_catraca_parceiro_demo_2026` (definida pelos helpers).

## 2. Dados de preparação

```bash
api() { curl -s -w '\n%{http_code}' "$@"; }                       # corpo + status na última linha
body() { sed '$d' <<<"$1"; }; st() { tail -n1 <<<"$1"; }
keys() { node -e 'const v=JSON.parse(require("fs").readFileSync(0,"utf8"));const o=Array.isArray(v)?v[0]:v;console.log(Object.keys(o).sort().join(","))'; }
NONE=00000000-0000-4000-8000-000000000000
```

## 3. Itens verificáveis

### F05-C00 — Testes automatizados

```bash
npx vitest run --reporter=verbose > "$EVAL_TMP/vitest.txt" 2>&1; echo "exit=$?"
for id in F05-AC01 F05-AC02 F05-AC03 F05-AC04 F05-AC05 F05-AC06 F05-AC07 F05-AC08 F05-AC09 F05-AC10 F05-AC11 F05-AC12 X13 X14 X15; do
  grep -q "✓.*$id" "$EVAL_TMP/vitest.txt" || echo "SEM TESTE PASSANDO: $id"; done
```

**Esperado:** `exit=0` e nenhuma linha `SEM TESTE PASSANDO`.

### F05-C01 — Autenticação em todas as rotas (F05-AC01)

```bash
E=$(pubevent 5)
REVOKED=ck_chave_revogada_avaliacao_123
sql "INSERT INTO partner_api_keys (name, key_hash, revoked_at) VALUES ('Revogada', encode(sha256('$REVOKED'::bytea), 'hex'), now())" >/dev/null
for h in "" "X-Api-Key;" "X-Api-Key: errada-123" "X-Api-Key: $REVOKED"; do
  a=$(api ${h:+-H "$h"} "$BASE/api/partner/events")
  b=$(api ${h:+-H "$h"} -X POST -H 'Content-Type: application/json' -d '{"buyerEmail":"a@b.co","cardNumber":"4111111111110001"}' "$BASE/api/partner/events/$E/purchases")
  c=$(api ${h:+-H "$h"} "$BASE/api/partner/tickets/$NONE")
  echo "[${h:-sem header}] $(st "$a") $(body "$a") | $(st "$b") $(body "$b") | $(st "$c") $(body "$c")"; done
echo "sem chave + JSON malformado: $(api -X POST -H 'Content-Type: application/json' -d '{oops' "$BASE/api/partner/events/$E/purchases" | tr '\n' ' ')"
```

**Esperado:**
- 4 linhas, cada uma `401 {"error":"unauthorized"} | 401 {"error":"unauthorized"} | 401 {"error":"unauthorized"}`. `X-Api-Key;` envia o header vazio.
- `sem chave + JSON malformado: {"error":"unauthorized"} 401` (a autenticação vem antes do corpo).

### F05-C02 — Listagem: só publicados e não cancelados, campos exatos (F05-AC02, X00a)

```bash
D=$(mkevent "$JAR_A" "Rascunho API" "$(future 30)" 5 10); X=$(pubevent 5); cancel_event "$JAR_A" "$X" >/dev/null
L=$(api -H "X-Api-Key: $KEY" "$BASE/api/partner/events"); echo "status=$(st "$L")"
body "$L" | keys
echo "publicado=$(body "$L" | grep -c "\"$E\"") draft=$(body "$L" | grep -c "\"$D\"") cancelado=$(body "$L" | grep -c "\"$X\"")"
body "$L" | node -e 'const v=JSON.parse(require("fs").readFileSync(0,"utf8"));console.log(Array.isArray(v), v.every(e=>typeof e.priceCents==="number"&&Number.isInteger(e.availableSeats)&&!isNaN(Date.parse(e.startsAt))))'
```

**Esperado:**
- `status=200` (a chave seed é aceita, X00a);
- `availableSeats,id,name,priceCents,startsAt`;
- `publicado=1 draft=0 cancelado=0`;
- `true true`.

### F05-C03 — `availableSeats` igual à vitrine e ao painel (F05-AC03, X13)

```bash
S3=$(pubevent 10); fixture_tickets "$S3" pending 2; fixture_tickets "$S3" confirmed 1; fixture_tickets "$S3" declined 3
apiSeats=$(api -H "X-Api-Key: $KEY" "$BASE/api/partner/events" | sed '$d' | node -e "const v=JSON.parse(require('fs').readFileSync(0,'utf8'));console.log(v.find(e=>e.id==='$S3').availableSeats)")
vitrine=$(curl -s "$BASE/events/$S3" | grep -o 'data-available-seats="[0-9]*"' | head -1 | grep -o '[0-9]*')
gestao=$(curl -s -b "$JAR_A" "$BASE/organizer/events/$S3" | grep -o 'data-available-seats="[0-9]*"' | head -1 | grep -o '[0-9]*')
curl -s "$BASE/" | grep -c "data-event-id=\"$S3\""
echo "api=$apiSeats vitrine=$vitrine gestão=$gestao"
metrics "$JAR_A" "$S3" | grep -o 'availableSeats=[0-9]*'     # só se F04 já estiver mergeada
api -H "X-Api-Key: $KEY" "$BASE/api/partner/events" | sed '$d' | node -e 'console.log(JSON.parse(require("fs").readFileSync(0,"utf8")).map(e=>e.id).sort().join("\n"))' > "$EVAL_TMP/api-ids.txt"
curl -s "$BASE/" | grep -o 'data-event-id="[^"]*"' | cut -d'"' -f2 | sort -u > "$EVAL_TMP/vitrine-ids.txt"
diff "$EVAL_TMP/api-ids.txt" "$EVAL_TMP/vitrine-ids.txt" && echo "mesmos eventos"
```

**Esperado:**
- `1` (o evento está na vitrine) · `api=7 vitrine=7 gestão=7`;
- `availableSeats=7` **se F04 estiver na `main`**. Se não estiver, a linha sai vazia: registre "painel F04 ausente, comparação adiada para a avaliação de F04/E2E". Não é FAIL. A comparação equivalente pelo lado de F04 está no contrato F04 C03 (métrica `availableSeats`).
- `mesmos eventos`: a API lista exatamente os eventos da vitrine (X13). A vitrine inclui esgotados (A07).

### F05-C04 — Compra aceita: 202 com campos exatos, canal `partner` (F05-AC04)

```bash
R=$(buy_api "$E" 4111111111110001 cliente@example.com); echo "status=$(st "$R")"; body "$R" | keys
TID=$(body "$R" | node -e 'console.log(JSON.parse(require("fs").readFileSync(0,"utf8")).ticketId)')
body "$R" | node -e 'const v=JSON.parse(require("fs").readFileSync(0,"utf8"));console.log(v.status, /^CAT-/.test(v.code))'
sql "SELECT channel, partner_key_id IS NOT NULL, buyer_user_id IS NULL, status FROM tickets WHERE id='$TID'"
```

**Esperado:** `status=202` · `code,status,ticketId` · `pending true` · `partner|t|t|pending`.

### F05-C05 — Corpo inválido → 422 exato, nada criado (F05-AC05)

```bash
n0=$(sql "SELECT count(*) FROM tickets")
p() { api -X POST -H "X-Api-Key: $KEY" "$@" "$BASE/api/partner/events/$E/purchases" | tr '\n' ' '; echo; }
p -H 'Content-Type: application/json' -d '{"buyerEmail":"nao-email","cardNumber":"4111111111110001"}'
p -H 'Content-Type: application/json' -d '{"buyerEmail":"a@b.co","cardNumber":"411111111111000"}'
p -H 'Content-Type: application/json' -d '{"buyerEmail":"a@b.co","cardNumber":"41111111111100011"}'
p -H 'Content-Type: application/json' -d '{"buyerEmail":"a@b.co","cardNumber":"4111abcd11110001"}'
p -H 'Content-Type: application/json' -d '{"buyerEmail":"a@b.co","cardNumber":4111111111110001}'
p -H 'Content-Type: application/json' -d '{"buyerEmail":"a@b.co"}'
p -H 'Content-Type: application/json' -d '{}'
p -H 'Content-Type: application/json' -d '{oops'
p -H 'Content-Type: text/plain' -d '{"buyerEmail":"a@b.co","cardNumber":"4111111111110001"}'
p
echo "antes=$n0 depois=$(sql "SELECT count(*) FROM tickets")"
```

**Esperado:** 10 linhas `{"error":"invalid_request"} 422` · `antes` = `depois`.

### F05-C06 — Evento indisponível → 404 exato (F05-AC06)

```bash
for ev in "$NONE" "$D" "$X" "nao-e-uuid"; do echo "$ev $(buy_api "$ev" 4111111111110001 | tr '\n' ' ')"; done
```

**Esperado:** 4 linhas terminando em `{"error":"event_not_available"} 404`.

### F05-C07 — Precedências (F05-AC07)

```bash
SO=$(pubevent 1); buy_api "$SO" 4111111111110003 >/dev/null; cancel_event "$JAR_A" "$SO" >/dev/null   # esgotado E cancelado
echo "corpo_invalido+inexistente: $(api -X POST -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' -d '{"buyerEmail":"x","cardNumber":"1"}' "$BASE/api/partner/events/$NONE/purchases" | tr '\n' ' ')"
echo "esgotado+cancelado: $(buy_api "$SO" 4111111111110001 | tr '\n' ' ')"
```

**Esperado:** `{"error":"invalid_request"} 422` · `{"error":"event_not_available"} 404`.

### F05-C08 — Esgotado → 409 exato (F05-AC08)

```bash
F=$(pubevent 1); echo "1ª $(buy_api "$F" 4111111111110003 | tail -n1)"; echo "2ª $(buy_api "$F" 4111111111110001 | tr '\n' ' ')"
```

**Esperado:** `1ª 202` · `2ª {"error":"sold_out"} 409`.

### F05-C09 — Consulta de ingresso dos dois canais, refletindo gateway e cancelamento (F05-AC09, X15)

```bash
G=$(pubevent 5); TW=$(buy_web "$JAR_P" "$G" 4111111111110001 | cut -d' ' -f2); TA=$(buy_api "$G" 4111111111110002 | sed '$d' | node -e 'console.log(JSON.parse(require("fs").readFileSync(0,"utf8")).ticketId)')
ticket_api "$TW" | sed '$d' | keys
echo "logo: web=$(ticket_api "$TW" | tr '\n' ' ') api=$(ticket_api "$TA" | tr '\n' ' ')"
sleep 7; echo "após 7 s: web=$(ticket_api "$TW" | sed '$d') api=$(ticket_api "$TA" | sed '$d')"
cancel_event "$JAR_A" "$G" >/dev/null; echo "após cancelar: web=$(ticket_api "$TW" | sed '$d')"
```

**Esperado:**
- `checkedIn,code,eventId,status,ticketId`;
- logo após a compra, os dois com `"status":"pending"` e `200`;
- após 7 s, web `"status":"confirmed","checkedIn":false` e api `"status":"declined"`;
- após cancelar, web `"status":"refunded"`;
- `eventId` = `$G` em todos.

### F05-C10 — Ingresso inexistente → 404 exato (F05-AC10)

```bash
for t in "$NONE" "nao-e-uuid"; do echo "$t $(ticket_api "$t" | tr '\n' ' ')"; done
```

**Esperado:** 2 linhas terminando em `{"error":"ticket_not_found"} 404`.

### F05-C11 — Mesmo serviço de compra da vitrine (F05-AC11, inspeção)

```bash
grep -rnE "INSERT INTO tickets|FOR UPDATE|count\(" src/modules/partner-api || echo "sem SQL de compra/lotação"
grep -rn "purchase(" src/modules/partner-api | head -3
```

**Esperado:** `sem SQL de compra/lotação` · pelo menos uma chamada a `….purchase(` com `channel: 'partner'`.

### F05-C12 — Chave só como hash (F05-AC12)

```bash
sql "SELECT count(*) FROM partner_api_keys WHERE key_hash = '$KEY' OR key_hash LIKE '%parceiro_demo%'"
sql "SELECT key_hash = encode(sha256('$KEY'::bytea), 'hex') FROM partner_api_keys WHERE name = 'Parceiro Demo'"
```

**Esperado:** `0` · `t`.

### F05-C13 — Lotação compartilhada entre canais (X14)

```bash
H=$(pubevent 2)
echo "web=$(buy_web "$JAR_P" "$H" 4111111111110003 | cut -d' ' -f1) api=$(buy_api "$H" 4111111111110003 | tail -n1)"
echo "3ª web=$(buy_web "$JAR_P" "$H" 4111111111110001 | cut -d' ' -f1) 3ª api=$(buy_api "$H" 4111111111110001 | tr '\n' ' ')"
M=$(pubevent 5); : > "$EVAL_TMP/mix.txt"
for i in $(seq 1 15); do (buy_web "$JAR_P" "$M" 4111111111110003 | awk '{print "web",$1}') >> "$EVAL_TMP/mix.txt" & (buy_api "$M" 4111111111110003 | tail -n1 | awk '{print "api",$1}') >> "$EVAL_TMP/mix.txt" & done; wait
echo "aceitas=$(grep -cE '^(web 303|api 202)$' "$EVAL_TMP/mix.txt") recusadas=$(grep -cE '^(web 409|api 409)$' "$EVAL_TMP/mix.txt") banco=$(sql "SELECT count(*) FROM tickets WHERE event_id='$M' AND status IN ('pending','confirmed')")"
```

**Esperado:**
- `web=303 api=202`;
- `3ª web=409 3ª api={"error":"sold_out"} 409`;
- `aceitas=5 recusadas=25 banco=5`.

## 4. Evidência a guardar

Os comandos e as saídas completas, com os corpos JSON exatos. Também `$EVAL_TMP/mix.txt`, os trechos do `vitest.txt` e a saída de `npm run gates`.

## 5. Mapeamento PRD → itens

| Critério PRD | Itens |
|---|---|
| F05-AC01 | C00, C01 |
| F05-AC02 | C00, C02 |
| F05-AC03 | C00, C03 |
| F05-AC04 | C00, C04 |
| F05-AC05 | C00, C05 |
| F05-AC06 | C00, C06 |
| F05-AC07 | C00, C01 (auth antes do corpo), C07 |
| F05-AC08 | C00, C08 |
| F05-AC09 | C00, C09 |
| F05-AC10 | C00, C10 |
| F05-AC11 | C00, C11 |
| F05-AC12 | C00, C12 |
| X00a (chave seed aceita) | C02 |
| X13 | C00, C03 |
| X14 | C00, C13 |
| X15 | C00, C09 |
| RNF12 | C12 |
