# shellcheck shell=bash
# Helpers dos contratos de avaliação (docs/features/README.md). Uso, a partir da RAIZ do repositório:
#   source scripts/eval/helpers.sh
# Requer: bash ou zsh, curl, node, docker compose; sistema já iniciado com `npm run up`.
# Funciona em Linux, macOS e Git Bash. Nenhuma função altera código — só exercita o sistema.

: "${BASE:=http://127.0.0.1:3000}"
: "${KEY:=ck_local_catraca_parceiro_demo_2026}"
: "${EVAL_TMP:=$(mktemp -d 2>/dev/null || echo /tmp/catraca-eval)}"
mkdir -p "$EVAL_TMP"
export BASE KEY EVAL_TMP
JAR_A="$EVAL_TMP/org-a.jar"; JAR_B="$EVAL_TMP/org-b.jar"; JAR_P="$EVAL_TMP/participante.jar"; JAR_V="$EVAL_TMP/visitante.jar"
: >"$JAR_V"

# --- banco -------------------------------------------------------------------------------------
# sql "SELECT ..."  → linhas separadas por | (psql -tA) no banco da aplicação (catraca)
sql() { docker compose exec -T db psql -U catraca -d catraca -tA -v ON_ERROR_STOP=1 -c "$1"; }
seed_user_id() { sql "SELECT id FROM users WHERE email = '$1'"; }

# --- datas -------------------------------------------------------------------------------------
# future [dias] / past [dias] → ISO 8601 UTC (ex.: 2027-01-14T18:00:00.000Z)
future() { node -e 'console.log(new Date(Date.now() + Number(process.argv[1]) * 864e5).toISOString())' "${1:-30}"; }
past() { node -e 'console.log(new Date(Date.now() - Number(process.argv[1]) * 864e5).toISOString())' "${1:-1}"; }

# --- HTTP genérico -----------------------------------------------------------------------------
# code <curl args...> → só o status HTTP
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
# location <curl args...> → status e cabeçalho Location ("303 /organizer/events/<id>")
location() { curl -s -o /dev/null -D - "$@" | tr -d '\r' | awk 'NR==1{s=$2} tolower($1)=="location:"{l=$2} END{print s, l}'; }
# attr <html> <atributo> → valores de atributo data-* encontrados (um por linha)
attr() { grep -o "$2=\"[^\"]*\"" <<<"$1" | sed -E "s/^$2=\"(.*)\"$/\1/"; }

# --- sessões (F01) -----------------------------------------------------------------------------
# login <jar> <email> <senha> → status (esperado 303) e grava o cookie no jar
login() { : >"$1"; code -c "$1" -X POST "$BASE/login" --data-urlencode "email=$2" --data-urlencode "password=$3"; }
login_seed() {
  echo "A=$(login "$JAR_A" organizador.a@catraca.local catraca-org-a)" \
    "B=$(login "$JAR_B" organizador.b@catraca.local catraca-org-b)" \
    "P=$(login "$JAR_P" participante@catraca.local catraca-participante)"
}

# --- eventos (F02) -----------------------------------------------------------------------------
# mkevent <jar> <nome> <startsAt> <lotação> <preço em reais, ex. 150.00> → id do evento (vazio se falhar)
mkevent() {
  location -b "$1" -X POST "$BASE/organizer/events" --data-urlencode "name=$2" --data-urlencode "venue=Teatro Avaliação" \
    --data-urlencode "startsAt=$3" --data-urlencode "capacity=$4" --data-urlencode "price=$5" |
    awk '$1=="303"{n=split($2,p,"/"); print p[n]}'
}
# editevent <jar> <id> <nome> <startsAt> <lotação> <preço> → status (303 ok; 422/404/409 erro)
editevent() {
  code -b "$1" -X POST "$BASE/organizer/events/$2" --data-urlencode "name=$3" --data-urlencode "venue=Teatro Avaliação" \
    --data-urlencode "startsAt=$4" --data-urlencode "capacity=$5" --data-urlencode "price=$6"
}
publish() { code -b "$1" -X POST "$BASE/organizer/events/$2/publish"; }
cancel_event() { code -b "$1" -X POST "$BASE/organizer/events/$2/cancel"; }
# pubevent <capacidade> [preço] → cria como A, publica e imprime o id
pubevent() { local id; id=$(mkevent "$JAR_A" "Evento $(date +%s%N)" "$(future 30)" "$1" "${2:-100.00}"); publish "$JAR_A" "$id" >/dev/null; echo "$id"; }
# fixture_tickets <eventId> <status> <qtd> [priceCents] → insere ingressos direto no banco (Wave 1, sem F03)
fixture_tickets() {
  sql "INSERT INTO tickets (event_id, code, status, price_cents, channel, buyer_email, buyer_user_id)
       SELECT '$1', 'FX-' || substr(md5(random()::text), 1, 10), '$2', ${4:-10000}, 'web', 'participante@catraca.local',
              (SELECT id FROM users WHERE email = 'participante@catraca.local')
       FROM generate_series(1, $3)" >/dev/null
}

# --- compras (F03 / F05) -----------------------------------------------------------------------
# buy_web <jar> <eventId> <cartão> [email] → "<status> <ticketId>" (303 + highlight=<id> em sucesso)
buy_web() {
  location -b "$1" -X POST "$BASE/events/$2/purchase" --data-urlencode "cardNumber=$3" \
    --data-urlencode "buyerEmail=${4:-participante@catraca.local}" |
    awk '{id=""; if (match($2, /highlight=[0-9a-f-]+/)) id=substr($2, RSTART+10, RLENGTH-10); print $1, id}'
}
# buy_api <eventId> <cartão> [email] → corpo JSON e, na última linha, o status HTTP
buy_api() {
  curl -s -w '\n%{http_code}' -X POST "$BASE/api/partner/events/$1/purchases" -H "X-Api-Key: $KEY" \
    -H 'Content-Type: application/json' -d "{\"buyerEmail\":\"${3:-cliente@example.com}\",\"cardNumber\":\"$2\"}"
}
ticket_api() { curl -s -w '\n%{http_code}' -H "X-Api-Key: $KEY" "$BASE/api/partner/tickets/$1"; }
ticket_status() { sql "SELECT status FROM tickets WHERE id = '$1'"; }
# wait_status <ticketId> <status> <timeout_s> → imprime segundos até atingir o status, ou TIMEOUT
wait_status() {
  local t=0
  while [ "$t" -le "$3" ]; do
    [ "$(ticket_status "$1")" = "$2" ] && { echo "${t}s"; return 0; }
    sleep 1; t=$((t + 1))
  done
  echo TIMEOUT; return 1
}

# --- check-in e painel (F04) -------------------------------------------------------------------
# checkin <jar> <eventId> <código> → "<status> <outcome> | <mensagem>"
checkin() {
  local body status
  body=$(curl -s -w '\n%{http_code}' -b "$1" -X POST "$BASE/organizer/events/$2/checkin" --data-urlencode "code=$3")
  status=$(tail -n1 <<<"$body")
  echo "$status $(attr "$body" data-checkin-result) | $(grep -o '<p data-checkin-result="[^"]*"[^>]*>[^<]*' <<<"$body" | sed 's/.*>//')"
}
# metrics <jar> <eventId> → "confirmed=.. pending=.. checkIns=.. availableSeats=.. revenueCents=.. refunded=.."
metrics() {
  local page out="" m v
  page=$(curl -s -b "$1" "$BASE/organizer/events/$2")
  for m in confirmed pending checkIns availableSeats refunded; do
    v=$(grep -o "data-metric=\"$m\"[^>]*>[^<]*" <<<"$page" | sed 's/.*>//' | tr -d ' ')
    out="$out$m=$v "
  done
  v=$(grep -o 'data-metric="revenueCents"[^>]*' <<<"$page" | grep -o 'data-value="[0-9]*"' | grep -o '[0-9]*')
  echo "${out}revenueCents=$v"
}
# invariante R11: deve imprimir 0
invariant_r11() { sql "SELECT count(*) FROM tickets t JOIN events e ON e.id = t.event_id WHERE e.status = 'cancelled' AND t.status IN ('pending','confirmed')"; }

echo "[eval] helpers carregados — BASE=$BASE EVAL_TMP=$EVAL_TMP"
