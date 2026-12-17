# F07 — Showcase Search · Contrato de avaliação

Para o avaliador independente. Siga [docs/features/README.md](../README.md) (P0, helpers, relatório).

## 1. Pré-requisitos

- P0 completo, **na `main`** com F01–F05 e F07 mergeadas. F06 pode ou não estar. Este contrato não depende dela.
- `source scripts/eval/helpers.sh && login_seed` → `A=303 B=303 P=303`.
- Os itens rodam em sequência no mesmo shell (C05 e C06 dependem do estado deixado pelos anteriores).

## 2. Dados de preparação

Helpers locais deste contrato (cole no mesmo shell, depois dos helpers comuns):

```bash
TOKEN="busca$(date +%s)"; TOKEN_UP=$(echo "$TOKEN" | tr 'a-z' 'A-Z')
# mkevent_v <nome> <local> <startsAt> <lotação> <preço> → id (cria como A, em rascunho)
mkevent_v() {
  location -b "$JAR_A" -X POST "$BASE/organizer/events" --data-urlencode "name=$1" --data-urlencode "venue=$2" \
    --data-urlencode "startsAt=$3" --data-urlencode "capacity=$4" --data-urlencode "price=$5" |
    awk '$1=="303"{n=split($2,p,"/"); print p[n]}'
}
# ids dos resultados, na ordem da página; argumentos extras vão para o curl (ex.: --data-urlencode "q=…")
ids_of() { grep -o '<article data-event-id="[^"]*"' | sed -E 's/.*="([^"]*)"/\1/'; }
search_ids() { curl -s -G -b "${JAR:-$JAR_V}" "$BASE/search" "$@" | ids_of; }
# troca ids pelos rótulos E1…E4 (OUTRO para eventos que não são deste contrato)
lbl() { while read -r id; do case "$id" in "$E1") echo E1;; "$E2") echo E2;; "$E3") echo E3;; "$E4") echo E4;; *) echo OUTRO;; esac; done; }
s() { search_ids "$@" | lbl | tr '\n' ' '; echo; }
seats_in() { grep -o "data-event-id=\"$1\" data-available-seats=\"[0-9]*\"" | grep -o '[0-9]*"$' | tr -d '"'; }
```

Eventos (todos de A), criados em C02:

| Rótulo | Nome | Local | Início (UTC) | Data local (SP) | Lotação | Estado |
|---|---|---|---|---|---|---|
| E1 | `Festa São João $TOKEN` | Arena Norte | `2030-03-10T02:30:00.000Z` | 2030-03-09 23:30 | 1 | publicado |
| E2 | `Show $TOKEN` | `Galpão Zéfiro $TOKEN` | `2030-03-11T15:00:00.000Z` | 2030-03-11 12:00 | 5 | publicado |
| E3 | `Rascunho São João $TOKEN` | Arena Norte | `2030-03-10T12:00:00.000Z` | 2030-03-10 09:00 | 5 | rascunho (publicado em C12) |
| E4 | `Cancelado São João $TOKEN` | Arena Norte | `2030-03-10T13:00:00.000Z` | 2030-03-10 10:00 | 5 | publicado e cancelado |

## 3. Itens verificáveis

### F07-C00 — Testes automatizados

```bash
npx vitest run --reporter=verbose > "$EVAL_TMP/vitest.txt" 2>&1; echo "exit=$?"
for id in F07-AC01 F07-AC02 F07-AC03 F07-AC04 F07-AC05 F07-AC06 F07-AC07 F07-AC08 F07-AC09 F07-AC10 F07-AC11 X19; do
  grep -q "✓.*$id" "$EVAL_TMP/vitest.txt" || echo "SEM TESTE PASSANDO: $id"; done
```

**Esperado:** `exit=0` e nenhuma linha `SEM TESTE PASSANDO`.

### F07-C01 — Sem filtros = vitrine, para todos os papéis (F07-AC01)

```bash
for j in "$JAR_V" "$JAR_P" "$JAR_A"; do
  echo "status=$(code -b "$j" "$BASE/search") $(diff <(curl -s -b "$j" "$BASE/" | ids_of) <(curl -s -b "$j" "$BASE/search" | ids_of) >/dev/null && echo igual || echo DIFERENTE) n=$(curl -s -b "$j" "$BASE/search" | ids_of | wc -l | tr -d ' ')"
done
```

**Esperado:** três linhas `status=200 igual n=<N>`, com o mesmo `N` (N ≥ 0, o número de eventos da vitrine).

### F07-C02 — Rascunho e cancelado nunca aparecem; texto sem caixa e acento (F07-AC02, F07-AC03)

```bash
E1=$(mkevent_v "Festa São João $TOKEN" "Arena Norte" 2030-03-10T02:30:00.000Z 1 50.00); publish "$JAR_A" "$E1"
E2=$(mkevent_v "Show $TOKEN" "Galpão Zéfiro $TOKEN" 2030-03-11T15:00:00.000Z 5 80.00); publish "$JAR_A" "$E2"
E3=$(mkevent_v "Rascunho São João $TOKEN" "Arena Norte" 2030-03-10T12:00:00.000Z 5 50.00)
E4=$(mkevent_v "Cancelado São João $TOKEN" "Arena Norte" 2030-03-10T13:00:00.000Z 5 50.00); publish "$JAR_A" "$E4"; cancel_event "$JAR_A" "$E4"
echo; echo "token: $(s --data-urlencode "q=$TOKEN")"
echo "sao joao: $(s --data-urlencode "q=  SAO JOAO $TOKEN_UP ")"
```

**Esperado:** `303303303303` (três publicações e um cancelamento, sem quebra de linha), depois:

```text
token: E1 E2
sao joao: E1
```

E3 (`draft`) e E4 (`cancelled`) contêm "São João" e o token, mas não aparecem.

### F07-C03 — Busca pelo local (F07-AC03)

```bash
echo "local: $(s --data-urlencode "q=galpao ZEFIRO $TOKEN")"
echo "vazio=vitrine: $(diff <(curl -s "$BASE/" | ids_of) <(search_ids --data-urlencode 'q=   ') >/dev/null && echo igual)"
```

**Esperado:** `local: E2` e `vazio=vitrine: igual`.

### F07-C04 — Período pela data local, limites inclusivos (F07-AC04)

```bash
echo "D=09: $(s --data-urlencode "q=$TOKEN" --data-urlencode from=2030-03-09 --data-urlencode to=2030-03-09)"
p=$(curl -s -G "$BASE/search" --data-urlencode "q=$TOKEN" --data-urlencode from=2030-03-10 --data-urlencode to=2030-03-10)
echo "D=10: [$(ids_of <<<"$p" | lbl | tr '\n' ' ')] $(grep -o 'data-search-count="[0-9]*"' <<<"$p") vazio=$(grep -o 'data-search-empty' <<<"$p" | wc -l | tr -d ' ')"
echo "from=10: $(s --data-urlencode "q=$TOKEN" --data-urlencode from=2030-03-10)"
echo "to=10: $(s --data-urlencode "q=$TOKEN" --data-urlencode to=2030-03-10)"
```

**Esperado:**

```text
D=09: E1
D=10: [] data-search-count="0" vazio=1
from=10: E2
to=10: E1
```

E1 começa às 02:30 UTC de 10/03, que é 23:30 de 09/03 em São Paulo.

### F07-C05 — Somente com vagas acompanha R05 e o gateway (F07-AC05, X19)

```bash
echo "inicio: $(s --data-urlencode "q=$TOKEN" --data-urlencode available=1)"
T=$(buy_web "$JAR_P" "$E1" 4111111111110002 | cut -d' ' -f2)
echo "pending: $(s --data-urlencode "q=$TOKEN" --data-urlencode available=1) seatsE1=$(curl -s -G "$BASE/search" --data-urlencode "q=$TOKEN" | seats_in "$E1")"
wait_status "$T" declined 8
echo "recusado: $(s --data-urlencode "q=$TOKEN" --data-urlencode available=1)"
T5=$(buy_web "$JAR_P" "$E1" 4111111111110001 | cut -d' ' -f2); wait_status "$T5" confirmed 8
echo "confirmado: $(s --data-urlencode "q=$TOKEN" --data-urlencode available=1) sem_filtro: $(s --data-urlencode "q=$TOKEN")"
```

**Esperado:**

```text
inicio: E1 E2
pending: E2 seatsE1=0
<n>s
recusado: E1 E2
<n>s
confirmado: E2 sem_filtro: E1 E2
```

Os dois `wait_status` imprimem ≤ `6s`. Sem `available=1`, o evento esgotado continua listado.

### F07-C06 — Mesmo `availableSeats` em busca, vitrine, API e painel (F07-AC06)

```bash
TP=$(buy_web "$JAR_P" "$E2" 4111111111110003 | cut -d' ' -f2)
echo "busca=$(curl -s -G "$BASE/search" --data-urlencode "q=$TOKEN" | seats_in "$E2") vitrine=$(curl -s "$BASE/" | seats_in "$E2") api=$(curl -s -H "X-Api-Key: $KEY" "$BASE/api/partner/events" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d).find(e=>e.id===process.argv[1]).availableSeats))' "$E2") painel=$(metrics "$JAR_A" "$E2" | grep -o 'availableSeats=[0-9]*' | cut -d= -f2) status=$(ticket_status "$TP")"
```

**Esperado:** `busca=4 vitrine=4 api=4 painel=4 status=pending`.

### F07-C07 — Filtros combinados (F07-AC07)

```bash
echo "from11+vagas: $(s --data-urlencode "q=$TOKEN" --data-urlencode from=2030-03-11 --data-urlencode available=1)"
echo "to10+vagas: [$(s --data-urlencode "q=$TOKEN" --data-urlencode to=2030-03-10 --data-urlencode available=1)]"
echo "sao joao+to10: $(s --data-urlencode "q=sao joao $TOKEN" --data-urlencode to=2030-03-10)"
```

**Esperado:** `from11+vagas: E2`, `to10+vagas: []` (E1 está esgotado) e `sao joao+to10: E1`.

### F07-C08 — Parâmetros inválidos → 422 (F07-AC08)

```bash
s422() { local b; b=$(curl -s -w '\n%{http_code}' -G "$BASE/search" "$@")
  echo "$(tail -n1 <<<"$b") erros=$(attr "$b" data-search-error | tr '\n' ',') articles=$(grep -o '<article data-event-id' <<<"$b" | wc -l | tr -d ' ')"; }
echo "data inexistente: $(s422 --data-urlencode from=2030-02-30)"
echo "formato:          $(s422 --data-urlencode from=2030-3-1)"
echo "from>to:          $(s422 --data-urlencode from=2030-03-12 --data-urlencode to=2030-03-11)"
echo "q 101:            $(s422 --data-urlencode "q=$(printf 'a%.0s' $(seq 101))")"
echo "dois campos:      $(s422 --data-urlencode from=abc --data-urlencode to=xyz)"
echo "q 100:            $(s422 --data-urlencode "q=$(printf 'a%.0s' $(seq 100))")"
curl -s -G "$BASE/search" --data-urlencode from=2030-02-30 | grep -o 'value="2030-02-30"' | wc -l | tr -d ' '
```

**Esperado:**

```text
data inexistente: 422 erros=from, articles=0
formato:          422 erros=from, articles=0
from>to:          422 erros=to, articles=0
q 101:            422 erros=q, articles=0
dois campos:      422 erros=from,to, articles=0
q 100:            200 erros= articles=0
1
```

A última linha prova que o formulário preserva o valor enviado.

### F07-C09 — Texto buscado é escapado (F07-AC09)

```bash
b=$(curl -s -w '\n%{http_code}' -G "$BASE/search" --data-urlencode 'q=<script>alert(1)</script>')
echo "status=$(tail -n1 <<<"$b") cru=$(grep -o '<script>alert' <<<"$b" | wc -l | tr -d ' ') escapado=$(grep -o '&lt;script&gt;alert' <<<"$b" | wc -l | tr -d ' ')"
```

**Esperado:** `status=200 cru=0` e `escapado` ≥ `1`.

### F07-C10 — Sem banco e sem R05 próprio (F07-AC10, inspeção)

```bash
grep -rnE "SELECT|withTransaction|deps\.db|computeAvailableSeats|capacity|countOccupiedSeats" src/modules/showcase-search || echo "sem acesso ao banco nem fórmula de vagas"
grep -rn "listPublic" src/modules/showcase-search | wc -l | tr -d ' '
git log --format='%h %s' -n1 -- src/shared/http/html.ts
git show "$(git log --format=%H -n1 -- src/shared/http/html.ts)" -- src/shared/http/html.ts | grep -E '^[+-] ' 
```

**Esperado:**
- `sem acesso ao banco nem fórmula de vagas`;
- a contagem de `listPublic` é ≥ `1`;
- o último commit que tocou `src/shared/http/html.ts` tem `F07` na mensagem e altera **somente** a linha `+    <a href="/search">Buscar</a>` (nenhuma linha `-`).

### F07-C11 — Link "Buscar" no menu (F07-AC11)

```bash
for j in "$JAR_V" "$JAR_P" "$JAR_A"; do echo "$(curl -s -b "$j" "$BASE/" | grep -o '<a href="/search">Buscar</a>' | wc -l | tr -d ' ') $(curl -s -b "$j" "$BASE/search" | grep -o '<a href="/search">Buscar</a>' | wc -l | tr -d ' ')"; done
```

**Esperado:** três linhas `1 1`.

### F07-C12 — Publicar e cancelar em F02 refletem na busca (X19)

```bash
publish "$JAR_A" "$E3"; echo; echo "após publicar E3: $(s --data-urlencode "q=sao joao $TOKEN")"
cancel_event "$JAR_A" "$E2"; echo; echo "após cancelar E2: $(s --data-urlencode "q=$TOKEN")"
echo "vitrine=busca: $(diff <(curl -s "$BASE/" | ids_of) <(curl -s "$BASE/search" | ids_of) >/dev/null && echo igual)"
```

**Esperado:**

```text
303
após publicar E3: E1 E3
303
após cancelar E2: E1 E3
vitrine=busca: igual
```

## 4. Evidência a guardar

Os comandos e as saídas completas, os trechos do `vitest.txt` e a saída de `npm run gates`.

## 5. Mapeamento PRD → itens

| Critério PRD | Itens |
|---|---|
| F07-AC01 | C00, C01, C12 |
| F07-AC02 | C00, C02 |
| F07-AC03 | C00, C02, C03 |
| F07-AC04 | C00, C04 |
| F07-AC05 | C00, C05 |
| F07-AC06 | C00, C06 |
| F07-AC07 | C00, C07 |
| F07-AC08 | C00, C08 |
| F07-AC09 | C00, C09 |
| F07-AC10 | C00, C10 |
| F07-AC11 | C00, C11 |
| X19 | C00, C05, C06, C12 |
