# F02 — Event Management · Contrato de avaliação

Para o avaliador independente. Siga [docs/features/README.md](../README.md) (P0, helpers, relatório).

## 1. Pré-requisitos

- P0 completo, **na `main`** com F01 e F02 mergeadas. O login real é necessário.
- `source scripts/eval/helpers.sh && login_seed` → `A=303 B=303 P=303`.

## 2. Dados de preparação

Apenas a seed. Os eventos são criados pelos próprios itens. Os ingressos da Wave 1 são **fixtures SQL** (`fixture_tickets`), porque F03 ainda não existe.

```bash
NONE=00000000-0000-4000-8000-000000000000   # UUID inexistente
```

## 3. Itens verificáveis

### F02-C00 — Testes automatizados (F02-AC01…12)

```bash
npx vitest run --reporter=verbose > "$EVAL_TMP/vitest.txt" 2>&1; echo "exit=$?"
for id in F02-AC01 F02-AC02 F02-AC03 F02-AC04 F02-AC05 F02-AC06 F02-AC07 F02-AC08 F02-AC09 F02-AC10 F02-AC11 F02-AC12; do
  grep -q "✓.*$id" "$EVAL_TMP/vitest.txt" || echo "SEM TESTE PASSANDO: $id"; done
```

**Esperado:** `exit=0` e nenhuma linha `SEM TESTE PASSANDO`.

### F02-C01 — Criar evento → `draft`, dono correto, fora da vitrine (F02-AC01)

```bash
E1=$(mkevent "$JAR_A" "Show C01" "$(future 30)" 10 150.00); echo "E1=$E1"
sql "SELECT e.status, e.price_cents, e.capacity, u.email FROM events e JOIN users u ON u.id = e.owner_id WHERE e.id = '$E1'"
curl -s "$BASE/" | grep -c "data-event-id=\"$E1\""
code "$BASE/events/$E1"; echo
```

**Esperado:** `E1` não vazio · SQL `draft|15000|10|organizador.a@catraca.local` · `0` · `404`.

### F02-C02 — Validações de R01 no backend (F02-AC02)

```bash
n0=$(sql "SELECT count(*) FROM events")
for c in "name=&venue=V&startsAt=$(future 5)&capacity=10&price=10" \
         "name=N&venue=&startsAt=$(future 5)&capacity=10&price=10" \
         "name=N&venue=V&startsAt=&capacity=10&price=10" \
         "name=N&venue=V&startsAt=$(past 1)&capacity=10&price=10" \
         "name=N&venue=V&startsAt=$(past 0)&capacity=10&price=10" \
         "name=N&venue=V&startsAt=$(future 5)&capacity=1.5&price=10" \
         "name=N&venue=V&startsAt=$(future 5)&capacity=0&price=10" \
         "name=N&venue=V&startsAt=$(future 5)&capacity=10&price=0" \
         "name=N&venue=V&startsAt=$(future 5)&capacity=10&price=-1"; do
  echo "$(code -b "$JAR_A" -X POST "$BASE/organizer/events" -H 'Content-Type: application/x-www-form-urlencoded' --data "$c") $c"; done
echo "antes=$n0 depois=$(sql "SELECT count(*) FROM events")"
```

**Esperado:** 9 linhas com `422` · `antes` = `depois`.

### F02-C03 — Edição respeita R01 e persiste quando válida (F02-AC03)

```bash
editevent "$JAR_A" "$E1" "Show C01" "$(past 2)" 10 150.00; echo
editevent "$JAR_A" "$E1" "Show C01 editado" "$(future 40)" 12 175.50; echo
sql "SELECT name, capacity, price_cents, starts_at > now() FROM events WHERE id = '$E1'"
```

**Esperado:** `422` · `303` · `Show C01 editado|12|17550|t`.

### F02-C04 — Publicação → visível na vitrine; `draft` por URL direta → 404 (F02-AC04, X04 parte F02)

```bash
publish "$JAR_A" "$E1"; echo
curl -s "$BASE/" | grep -o "data-event-id=\"$E1\"[^>]*data-available-seats=\"[0-9]*\""
code "$BASE/events/$E1"; echo
D=$(mkevent "$JAR_A" "Rascunho C04" "$(future 30)" 5 10); code "$BASE/events/$D"; echo
sql "SELECT status FROM events WHERE id = '$E1'"
```

**Esperado:** `303` · `data-event-id="E1" … data-available-seats="12"` · `200` · `404` · `published`.

### F02-C05 — Cancelamento irreversível (F02-AC05)

```bash
E5=$(pubevent 5); cancel_event "$JAR_A" "$E5"; echo
curl -s "$BASE/" | grep -c "data-event-id=\"$E5\""; code "$BASE/events/$E5"; echo
echo "publicar=$(publish "$JAR_A" "$E5") editar=$(editevent "$JAR_A" "$E5" X "$(future 9)" 5 10) cancelar=$(cancel_event "$JAR_A" "$E5")"
sql "SELECT status, cancelled_at IS NOT NULL FROM events WHERE id = '$E5'"
```

**Esperado:** `303` · `0` · `404` · `publicar=409 editar=409 cancelar=409` · `cancelled|t`.

### F02-C06 — Lotação ≥ vagas ocupadas (F02-AC06)

```bash
E6=$(pubevent 10); fixture_tickets "$E6" pending 2; fixture_tickets "$E6" confirmed 1; fixture_tickets "$E6" declined 1
echo "para2=$(editevent "$JAR_A" "$E6" "E6" "$(future 30)" 2 100.00) para3=$(editevent "$JAR_A" "$E6" "E6" "$(future 30)" 3 100.00)"
sql "SELECT capacity FROM events WHERE id = '$E6'"
```

**Esperado:** `para2=422 para3=303` · `3`.

### F02-C07 — Preço novo não altera ingressos existentes (F02-AC07)

```bash
before=$(sql "SELECT string_agg(price_cents::text, ',' ORDER BY code) FROM tickets WHERE event_id = '$E6'")
editevent "$JAR_A" "$E6" "E6" "$(future 30)" 3 999.99; echo
after=$(sql "SELECT string_agg(price_cents::text, ',' ORDER BY code) FROM tickets WHERE event_id = '$E6'")
echo "antes=$before depois=$after preço_evento=$(sql "SELECT price_cents FROM events WHERE id = '$E6'")"
```

**Esperado:** `303` · `antes` = `depois` (`10000,10000,10000,10000`) · `preço_evento=99999`.

### F02-C08 — Lista do organizador mostra só eventos próprios (F02-AC08)

```bash
EB=$(mkevent "$JAR_B" "Evento do B" "$(future 30)" 5 10)
curl -s -b "$JAR_A" "$BASE/organizer/events" | grep -c "data-event-id=\"$EB\""
curl -s -b "$JAR_B" "$BASE/organizer/events" | grep -c "data-event-id=\"$E1\""
curl -s -b "$JAR_B" "$BASE/organizer/events" | grep -c "data-event-id=\"$EB\""
```

**Esperado:** `0` · `0` · `1`.

### F02-C09 — Página de gestão com URL própria (F02-AC09, R04)

```bash
P1=$(curl -s -b "$JAR_A" "$BASE/organizer/events/$E1"); P6=$(curl -s -b "$JAR_A" "$BASE/organizer/events/$E6")
echo "E1: $(attr "$P1" data-event-status) seats=$(attr "$P1" data-available-seats) | E6: $(attr "$P6" data-event-status) seats=$(attr "$P6" data-available-seats)"
grep -c "Show C01 editado" <<<"$P1"; grep -c "Show C01 editado" <<<"$P6"
```

**Esperado:** `E1: published seats=12 | E6: published seats=0` (lotação 3, ocupadas 3) · `1` · `0`.

### F02-C10 — Organizador B por URL direta: 404 idêntico, sem dados, banco intacto (F02-AC10, R13)

```bash
snap() { sql "SELECT name, status, capacity, price_cents, updated_at FROM events WHERE id = '$E1'"; }
s0=$(snap); curl -s -b "$JAR_B" "$BASE/organizer/events/$NONE" > "$EVAL_TMP/none.html"
for r in "GET /organizer/events/$E1" "GET /organizer/events/$E1/edit" "POST /organizer/events/$E1" \
         "POST /organizer/events/$E1/publish" "POST /organizer/events/$E1/cancel"; do
  set -- $r
  if [ "$1" = GET ]; then curl -s -b "$JAR_B" "$BASE$2" -o "$EVAL_TMP/b.html" -w "%{http_code} $r "
  else curl -s -b "$JAR_B" -X POST "$BASE$2" --data-urlencode "name=Hack" --data-urlencode "capacity=1" \
         -o "$EVAL_TMP/b.html" -w "%{http_code} $r "; fi
  cmp -s "$EVAL_TMP/b.html" "$EVAL_TMP/none.html" && echo "corpo=idêntico" || echo "corpo=DIFERENTE"; done
grep -c "Show C01" "$EVAL_TMP/b.html"; [ "$s0" = "$(snap)" ] && echo "banco=intacto" || echo "banco=ALTERADO"
```

**Esperado:** 5 linhas `404 … corpo=idêntico` · `0` · `banco=intacto`.

### F02-C11 — Vagas disponíveis (R05) (F02-AC11)

```bash
E11=$(pubevent 10); fixture_tickets "$E11" pending 2; fixture_tickets "$E11" confirmed 3
for s in declined cancelled refunded; do fixture_tickets "$E11" "$s" 1; done
curl -s "$BASE/events/$E11" | grep -o 'data-available-seats="[0-9]*"' | head -1
cancel_event "$JAR_A" "$E11" >/dev/null; curl -s -b "$JAR_A" "$BASE/organizer/events/$E11" | grep -o 'data-available-seats="[0-9]*"' | head -1
```

**Esperado:** `data-available-seats="5"` (10 − 2 − 3) · após o cancelamento, `data-available-seats="0"`.

### F02-C12 — Atomicidade do cancelamento com handlers (F02-AC12)

Este comportamento não é observável por HTTP na Wave 1, porque nenhum handler está registrado. Verifique o teste e o código:

```bash
grep -n "F02-AC12" -r tests | head -3
grep -n "✓.*F02-AC12" "$EVAL_TMP/vitest.txt"
grep -n "withTransaction" src/modules/events/service.ts | head
```

**Esperado:** o teste existe e passa. Ele prova que um handler que lança erro deixa o evento `published` e que o `cancel` executa os handlers dentro de `withTransaction`. A prova integrada com handler real é X07 (contrato de F03).

### F02-C13 — Integração com F01 real (X01, X02)

```bash
EX=$(mkevent "$JAR_A" "X01 real" "$(future 10)" 3 20); sql "SELECT u.email FROM events e JOIN users u ON u.id=e.owner_id WHERE e.id='$EX'"
echo "visitante=$(location -b "$JAR_V" "$BASE/organizer/events/$EX") participante=$(code -b "$JAR_P" "$BASE/organizer/events/$EX") orgB=$(code -b "$JAR_B" "$BASE/organizer/events/$EX")"
```

**Esperado:** `organizador.a@catraca.local` · `visitante=303 /login?next=%2Forganizer%2Fevents%2F<EX> participante=403 orgB=404`.

## 4. Evidência a guardar

Os comandos e as saídas completas de cada item, os trechos do `vitest.txt` com `F02-AC`, a saída de `npm run gates` e os arquivos `none.html` e `b.html` do item C10.

## 5. Mapeamento PRD → itens

| Critério PRD | Itens |
|---|---|
| F02-AC01 | C00, C01 |
| F02-AC02 | C00, C02 |
| F02-AC03 | C00, C03 |
| F02-AC04 | C00, C04 |
| F02-AC05 | C00, C05 |
| F02-AC06 | C00, C06 |
| F02-AC07 | C00, C07 |
| F02-AC08 | C00, C08 |
| F02-AC09 | C00, C09 |
| F02-AC10 | C00, C10 |
| F02-AC11 | C00, C11 |
| F02-AC12 | C00, C12 |
| X01 | C13 |
| X02 | C10, C13 |
| X04 (parte F02: `draft` e `cancelled` fora da vitrine) | C04, C05 (a compra recusada é verificada no contrato de F03) |
| X05, X07, X09, X10, X13 | Verificados nos contratos de F03, F04 e F05, que consomem F02 |
