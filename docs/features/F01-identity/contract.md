# F01 — Identity & Access · Contrato de avaliação

Para o avaliador independente. Siga [docs/features/README.md](../README.md) para pré-requisitos (P0), helpers e formato do relatório.

## 1. Pré-requisitos

- P0 completo, **na `main`** com F01 e F02 mergeadas. O item F01-C07 usa rotas de F02.
- `source scripts/eval/helpers.sh` carregado.

## 2. Dados de preparação

Apenas a seed: organizador A, organizador B e participante (P0 roda `down --purge` + `up`).

```bash
export NEW="novo.$(date +%s)@example.com"
```

## 3. Itens verificáveis

### F01-C00 — Testes automatizados (F01-AC01…08)

```bash
npx vitest run --reporter=verbose > "$EVAL_TMP/vitest.txt" 2>&1; echo "exit=$?"
for id in F01-AC01 F01-AC02 F01-AC03 F01-AC04 F01-AC05 F01-AC06 F01-AC07 F01-AC08; do grep -q "✓.*$id" "$EVAL_TMP/vitest.txt" || echo "SEM TESTE PASSANDO: $id"; done
```

**Esperado:** `exit=0` e nenhuma linha `SEM TESTE PASSANDO`.

### F01-C01 — Cadastro cria participante com senha em hash (F01-AC01)

```bash
location -c "$EVAL_TMP/new.jar" -X POST "$BASE/signup" --data-urlencode "name=Novo Usuário" --data-urlencode "email=$NEW" --data-urlencode "password=senha-forte-1"
sql "SELECT role, password_hash LIKE 'scrypt\$%' AS hashed, position('senha-forte-1' in password_hash) AS plain FROM users WHERE email = '$NEW'"
code -b "$EVAL_TMP/new.jar" "$BASE/organizer/events"   # sessão criada pelo cadastro: participante logado → 403 (não 303 /login)
```

**Esperado:**
- `303 /`;
- SQL `participant|t|0`;
- `403` na última chamada (sessão válida de participante).

### F01-C02 — E-mail duplicado (F01-AC02)

```bash
UPPER=$(tr '[:lower:]' '[:upper:]' <<<"$NEW")
code -X POST "$BASE/signup" --data-urlencode "name=Outro" --data-urlencode "email=$UPPER" --data-urlencode "password=senha-forte-2"
sql "SELECT count(*) FROM users WHERE lower(email) = lower('$NEW')"
```

**Esperado:** `409` e `1`.

### F01-C03 — Validação no backend, sem formulário (F01-AC03)

```bash
for body in "name=&email=x1@example.com&password=senha-forte-1" \
            "name=X&email=nao-e-email&password=senha-forte-1" \
            "name=X&email=x2@example.com&password=" \
            "name=X&email=x3@example.com&password=curta"; do
  echo "$(code -X POST "$BASE/signup" -H 'Content-Type: application/x-www-form-urlencoded' --data "$body") $body"; done
sql "SELECT count(*) FROM users WHERE email IN ('x1@example.com','x2@example.com','x3@example.com')"
```

**Esperado:** 4 linhas começando com `422` e SQL `0`.

### F01-C04 — Login das contas seed e senha errada (F01-AC04, X00a)

```bash
login_seed
code -X POST "$BASE/login" --data-urlencode "email=organizador.a@catraca.local" --data-urlencode "password=errada" -o "$EVAL_TMP/l1.html" -w '%{http_code}\n'
curl -s -X POST "$BASE/login" --data-urlencode "email=ninguem@catraca.local" --data-urlencode "password=errada" -o "$EVAL_TMP/l2.html" -w '%{http_code}\n'
grep -o 'E-mail ou senha inválidos.' "$EVAL_TMP/l1.html" "$EVAL_TMP/l2.html"
```

**Esperado:**
- `A=303 B=303 P=303`;
- as duas tentativas inválidas retornam `401`;
- a mesma mensagem aparece nos dois arquivos, sem distinguir e-mail inexistente de senha errada.

### F01-C05 — Logout invalida a sessão (F01-AC05)

```bash
cp "$JAR_A" "$EVAL_TMP/a-old.jar"
code -b "$JAR_A" -c "$JAR_A" -X POST "$BASE/logout"
location -b "$EVAL_TMP/a-old.jar" "$BASE/organizer/events"
sql "SELECT count(*) FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = 'organizador.a@catraca.local'"
login "$JAR_A" organizador.a@catraca.local catraca-org-a
```

**Esperado:**
- logout `303`;
- o cookie antigo recebe `303 /login?next=%2Forganizer%2Fevents`;
- SQL `0`;
- o re-login retorna `303`.

### F01-C06 — Visitante e participante bloqueados na área do organizador (F01-AC06, F01-AC07, X02 parte 1)

```bash
EV=$(mkevent "$JAR_A" "Evento Privado A" "$(future 20)" 10 50.00); echo "EV=$EV"
for url in /organizer/events /organizer/events/new /organizer/events/$EV /organizer/events/$EV/edit; do
  echo "GET $url visitante=$(location -b "$JAR_V" "$BASE$url") participante=$(code -b "$JAR_P" "$BASE$url")"; done
for url in /organizer/events /organizer/events/$EV /organizer/events/$EV/publish /organizer/events/$EV/cancel; do
  echo "POST $url visitante=$(code -b "$JAR_V" -X POST "$BASE$url") participante=$(code -b "$JAR_P" -X POST "$BASE$url")"; done
code -b "$JAR_V" -H 'Accept: application/json' "$BASE/organizer/events"; echo
curl -s -b "$JAR_P" "$BASE/organizer/events/$EV" | grep -c "Evento Privado A"
sql "SELECT status, name FROM events WHERE id = '$EV'"
```

**Esperado:**
- todo GET de visitante → `303 /login?next=…`; todo GET de participante → `403`;
- todo POST → visitante `303`, participante `403`;
- JSON de visitante → `401`;
- `grep -c` → `0`;
- SQL `draft|Evento Privado A` (nada alterado).

### F01-C07 — Guardas reais protegem as rotas de F02 (X01, X02 parte 2)

```bash
EV2=$(mkevent "$JAR_A" "Evento X01" "$(future 15)" 5 80.00)
sql "SELECT u.email FROM events e JOIN users u ON u.id = e.owner_id WHERE e.id = '$EV2'"
code -b "$JAR_B" "$BASE/organizer/events/$EV2"; echo
curl -s -b "$JAR_B" "$BASE/organizer/events/$EV2" | grep -c "Evento X01"
```

**Esperado:** o dono é `organizador.a@catraca.local`, B recebe `404` e o `grep -c` retorna `0`.

### F01-C08 — Não existe cadastro de organizador (F01-AC08)

```bash
E8="role.$(date +%s)@example.com"
code -X POST "$BASE/signup" --data-urlencode "name=Hacker" --data-urlencode "email=$E8" --data-urlencode "password=senha-forte-1" --data-urlencode "role=organizer"; echo
sql "SELECT role FROM users WHERE email = '$E8'"
for url in /organizer/signup /signup/organizer /organizers; do echo "$url $(code -X POST "$BASE$url")"; done
```

**Esperado:**
- `303` e SQL `participant`;
- as três rotas retornam `404`.

### F01-C09 — Segredos não aparecem no banco nem no log (RNF12)

```bash
sql "SELECT count(*) FROM sessions WHERE length(id) <> 64"
grep -cE 'senha-forte-1|catraca-org-a|catraca_session=' .run/app.log
```

**Esperado:** `0` e `0`. O `id` da sessão é o SHA-256 em hexadecimal (64 caracteres), e nenhuma senha ou cookie aparece no log.

### F01-C10 — Seed idempotente e `up → down → up` (X00a, X00b) · **execute por último**, porque reinicia o ambiente

```bash
seedcount() { sql "SELECT (SELECT count(*) FROM users WHERE email LIKE '%@catraca.local'), (SELECT count(*) FROM partner_api_keys WHERE name = 'Parceiro Demo')"; }
echo "antes: $(seedcount)"
npm run db:seed >/dev/null && npm run db:seed >/dev/null; echo "após 2 seeds: $(seedcount)"
npm run down >/dev/null && npm run up >/dev/null; echo "up_exit=$?"
echo "após down→up: $(seedcount)"
rm -f "$JAR_A" "$JAR_B" "$JAR_P"; login_seed
code -H "X-Api-Key: $KEY" "$BASE/api/partner/events"     # só se F05 estiver mergeada; senão anote "API ausente"
```

**Esperado:**
- `antes: 3|1` · `após 2 seeds: 3|1` · `up_exit=0` · `após down→up: 3|1`;
- `A=303 B=303 P=303`;
- `200` quando F05 estiver na `main`. Antes disso, o status é 404 e não conta como FAIL de F01. Nesse caso, a chave seed fica coberta por F05-C02.

O `down` sem `--purge` preserva o volume, e a seed não duplica nada.

## 4. Evidência a guardar

Para cada item: o comando exato e a saída completa, além de `$EVAL_TMP/vitest.txt` (trecho com `F01-AC`) e a saída de `npm run gates`.

## 5. Mapeamento PRD → itens

| Critério PRD | Itens |
|---|---|
| F01-AC01 | C00, C01 |
| F01-AC02 | C00, C02 |
| F01-AC03 | C00, C03 |
| F01-AC04 | C00, C04 |
| F01-AC05 | C00, C05 |
| F01-AC06 | C00, C06 |
| F01-AC07 | C00, C06 |
| F01-AC08 | C00, C08 |
| X00a (login seed; chave seed também em F05-C02) | C04, C10 |
| X00b (seed 2× sem duplicar; `up → down → up`) | C10 |
| X01 (organizador real cria evento como dono) | C07 |
| X02 (negação com F01 real nas rotas de F02) | C06, C07 |
| RNF12 | C01, C09 |
