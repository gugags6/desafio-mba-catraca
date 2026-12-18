# Avaliação de integração na `main` — 2026-12-17

- Escopo: fluxo completo de ponta a ponta depois da Wave 4 (F06 ∥ F07), cenários E2E-01…E2E-16 do [PRD §9.1](../PRD.md), regras R01–R13, API fixa e verificação por git do RNF10 (Wave 4, PRD §8.2)
- Branch: `main` · Commit: `7944704eaee4603669b68f17c0d667924a62bcf4` (`origin/main` no GitHub: merge da PR #4, que inclui o merge da PR #3)
- Ferramenta: Claude Code · Modelo: Claude Opus 5.5 (`claude-opus-5-5`) · Data: 2026-12-17, das 20:42 às 20:58 (-03:00, horário local da máquina)
- Ambiente: Microsoft Windows 11 Home Single Language 10.0.26200 · Git Bash (GNU bash 5.3.20) · Node v24.18.0 · Docker 28.3.0 · Docker Compose v2.38.1-desktop.1 · **`GATEWAY_DELAY_SCALE=1` (tempos reais)** · `WORKER_ENABLED=true`
- Avaliador: QA de integração. Nenhum relatório de feature foi aceito como substituto, e nenhum código ou documento foi alterado (o clone terminou com `git status --porcelain` vazio, no mesmo `HEAD`).

## Método

1. Ambiente do repositório de trabalho derrubado com `npm run down -- --purge` (volume `catraca_pgdata` removido). O projeto Compose tem nome fixo (`catraca`), então isso garante que o clone começa sem volume.
2. **Clone limpo** do GitHub em pasta nova: `git clone --branch main https://github.com/gugags6/desafio-mba-catraca.git A:/catraca-integ-2026-12-17`. `git rev-parse HEAD` = `7944704eaee4603669b68f17c0d667924a62bcf4`. Sem `.env`, `node_modules` ou volume.
3. Subida com o comando único do README (`npm run up`), a partir do clone, sem alterar o `.env` gerado do `.env.example`.
4. Scripts de avaliação escritos **fora do clone** (`…/scratchpad/integ/s01.sh … s10.sh`, `common.sh`), com `EVAL_TMP` também fora do clone. Eles usam apenas `scripts/eval/helpers.sh` do próprio clone, `curl`, `node` e `psql` (via `docker compose exec`). Cada bloco com estado rodou como um único processo bash.
5. **Adaptação desta máquina:** logo depois de `source scripts/eval/helpers.sh`, `curl() { /c/Windows/System32/curl.exe "$@"; }`. O `curl` do Git Bash (`/ucrt64/bin/curl`) envia acentos em cp1252, e isso quebraria as buscas com "São João" e nomes acentuados. Todos os helpers chamam essa função (`type curl` → `curl is a function`).
6. Verificação pelo comportamento observável: HTTP (formulários como o navegador envia), DOM (atributos `data-*`), API JSON e banco. As contagens "banco" foram escritas pelo avaliador em SQL direto, seguindo `dashboard-and-pricing.md` §2, sem reutilizar código da aplicação.
7. Os helpers locais dos contratos F06 (§2) e F07 (§2) foram usados como estão. Os itens F06-C01…C07 e F07-C01…C09, C11 e C12 foram reaproveitados e ampliados com comparações painel × banco e vagas em busca × vitrine × API × painel × banco.

## Resumo

| # | Verificação (prompt) | Cenário PRD | Regras | Veredito |
|---|---|---|---|---|
| 1 | Ambiente e seed (clone limpo, comando único) | E2E-01 | X00a | PASS |
| 2 | Rascunho e publicação (vitrine, busca e API) | E2E-02 | R02, R04 | PASS |
| 3 | Validação de data (criar e editar) | E2E-03 | R01 | PASS |
| 4 | Compra pela vitrine (0001) | E2E-04 | R06, R08, R09 | PASS |
| 5 | Compra pela API (0002) | E2E-05 | R06, API | PASS |
| 6 | Reserva de vaga por `pending` | E2E-04/05 | R05, R06 | PASS |
| 7 | Recusa e liberação de vaga | E2E-05 | R08, R05 | PASS |
| 8 | Lotação e alteração de preço | E2E-06 | R03 | PASS |
| 9 | Receita histórica | E2E-06, E2E-12 | R03, R12 | PASS |
| 10 | Check-in e 5 mensagens exatas (ambos os canais) | E2E-08 | R10 | PASS |
| 11 | Isolamento entre organizadores (inclui a lista de F06) | E2E-09 | R13, X16, X18 | PASS |
| 12 | Cancelamento (irreversível, some da vitrine, busca e API) | E2E-07 | R02, R11 | PASS |
| 13 | Estorno e cancelamento de pendentes (≤ 10 s) | E2E-07 | R11 | PASS |
| 14 | Resposta tardia do gateway (> 40 s, modo padrão, 0003/0004) | E2E-07 | R11 | PASS |
| 15 | Painel consolidado (web + API = banco) | E2E-12 | R12 | PASS |
| 16 | Concorrência: 30 compras, lotação 5, eventos novos | E2E-10 | R07 | PASS (4 rodadas) |
| 17 | API: autenticação e erros com corpos exatos | E2E-11 | API | PASS |
| 18 | Lista de ingressos (F06) = painel = banco em cada etapa | E2E-15 | R04, R08, R09, R11, R12, X16, X17, X18 | PASS |
| 19 | Busca (F07): sem filtros = vitrine; publicar/esgotar/cancelar; vagas iguais; menu | E2E-16 | R02, R05, X19 | PASS |
| 20 | Wave 4 na `main` por git (merge-base, intercalação, merge commits) | RNF10, §8.2 | — | PASS (com ressalva de processo, ver Observação 1) |
| 21 | `down` e novo `up` (seed idempotente) | E2E-13 | X00b | PASS |
| 22 | Gates na `main` (clone) | E2E-14 | — | PASS |

## Evidências

Identificadores: **W** = `cfd9f712-14ff-48cd-aec4-aa766864e368` (evento principal), **K** = `98693c25-750e-4ee5-ab33-79ed68d48f4e` (cancelamento × resposta tardia), **C** = `a3317977-eae0-4ab1-b117-701a49ecfad7` (check-in), **E** = `efee89fd-8761-49f8-be59-0d7b72e496d6` (cenário F06, execução de referência).

### 1. Ambiente e seed (E2E-01) — PASS

```
$ npm run down -- --purge        (em A:/desafio-mba-catraca)
  Volume catraca_pgdata  Removed  ✓ nenhum container do projeto  ✓ porta 3000 livre  ✓ porta 5433 livre
$ git clone --branch main https://github.com/gugags6/desafio-mba-catraca.git A:/catraca-integ-2026-12-17
$ git rev-parse HEAD
7944704eaee4603669b68f17c0d667924a62bcf4
$ ls -a        # .env.example presente; sem .env, sem node_modules
$ npm run up          → up_exit=0 em 14 s
  ✓ Node 24.18.0  ✓ Docker e Docker Compose disponíveis  ✓ .env criado a partir de .env.example
  added 108 packages in 4s
  Volume "catraca_pgdata"  Created  ✓ PostgreSQL saudável em 127.0.0.1:5433
  [migrate] aplicadas: 0001_users_sessions.sql, 0002_events.sql, 0003_partner_api_keys.sql, 0004_tickets.sql, 0005_payment_jobs.sql | já existentes: 0
  [seed] organizer   organizador.a@catraca.local — criado
  [seed] organizer   organizador.b@catraca.local — criado
  [seed] participant participante@catraca.local — criado
  [seed] chave de parceiro "Parceiro Demo" — criado
  ✓ aplicação saudável (PID 62228, logs em .run/app.log)
  Catraca no ar 🎟️ … Gateway: simulado (GATEWAY_DELAY_SCALE=1)
type curl: curl is a function
health: {"status":"ok","db":"ok"}
login_seed: A=303 B=303 P=303
chave seed: 200
seed: organizer:organizador.a@catraca.local organizer:organizador.b@catraca.local participant:participante@catraca.local|1
hash da chave (sha256 hex, sem texto puro): 1
eventos=0 ingressos=0
vitrine: 200 busca: 200
```

### 2. Rascunho e publicação (E2E-02) — PASS

```
W=cfd9f712-14ff-48cd-aec4-aa766864e368
draft: status=draft owner_A=true vitrine_lista=0 busca_lista=0 vitrine_url=404 api_lista=0 compra_api={"error":"event_not_available"} 404
publicar=303
publicado: status=published vitrine_lista=1 busca_lista=1 vitrine_url=200 api_lista=1 gestão_url=200
```

### 3. Validação de data (E2E-03) — PASS

```
form new: 200 campo=<input name="startsAt" type="datetime-local" value="" required>
criar_passado=422 msg=<p class="field-error" data-field-error="startsAt">A data de início deve estar no futuro.
eventos antes=1 depois=1
editar_para_passado=422 editar_para_agora=422 json_direto=422
evento W inalterado          (nome, starts_at, capacity, price_cents, updated_at)
editar_futuro_ok=303
```

### 4. Compra pela vitrine, final 0001 (E2E-04) — PASS · e 6. Reserva por `pending`

```
resposta=303 a5e3a4b4-021f-4922-be10-a16318599127 tempo_ms=267 status_db_imediato=pending
meus_ingressos_imediato: data-ticket-code="CAT-Q08K-CYW7" data-ticket-status="pending"
wait confirmed: 2s
meus_ingressos_depois: data-ticket-code="CAT-Q08K-CYW7" data-ticket-status="confirmed"
painel: confirmed=1 pending=0 checkIns=0 availableSeats=9 refunded=0 revenueCents=10000
banco : confirmed=1 pending=0 checkIns=0 availableSeats=9 refunded=0 revenueCents=10000
atraso real do gateway (status_changed_at − created_at): web|confirmed|3.7
```

A resposta chega em 267 ms sem esperar o gateway; a confirmação vem em 3,7 s (faixa 2–5 s).

### 5. Compra pela API, final 0002 (E2E-05) — PASS · e 7. Recusa e liberação de vaga

```
antes: vitrine=9 busca=9 api=9 painel=9
resposta: {"ticketId":"7d720814-be78-4c69-b51a-719fe3b5e3bc","code":"CAT-D3QB-ZFQT","status":"pending"} 202
pending ocupa vaga: status=pending vitrine=8 api=8 painel=8 | confirmed=1 pending=1 checkIns=0 availableSeats=8 refunded=0 revenueCents=10000
wait declined: 0s
após recusa: vitrine=9 api=9 painel=9 consulta_api={"ticketId":"7d720814-…","code":"CAT-D3QB-ZFQT","eventId":"cfd9f712-…","status":"declined","checkedIn":false} 200
atraso real do gateway: partner|declined|4.3
```

### 8. Lotação e alteração de preço (E2E-06) — PASS · e 9. Receita histórica

```
preço→150,00: 303
web 0001 #2: 303 823c68a5-afd9-4b24-814f-f6c0190d500e wait: 3s   (atraso real 4.3 s)
preços dos ingressos: 10000:confirmed:web 10000:declined:partner 15000:confirmed:web preço_evento=15000
painel: confirmed=2 pending=0 checkIns=0 availableSeats=8 refunded=0 revenueCents=25000
banco : confirmed=2 pending=0 checkIns=0 availableSeats=8 refunded=0 revenueCents=25000
reduzir_lotação_para_1=422 msg=A lotação não pode ser menor que as vagas já ocupadas (2). capacidade=10
reduzir_lotação_para_2=303 capacidade=2 vitrine=0 api=0 painel=0 busca_available=0
restaurar_lotação_10=303 vagas: vitrine=8 api=8 painel=8
```

Receita 10000 + 15000 = 25000 (não 2 × 15000). Com lotação = ocupadas, o evento também some de `/search?available=1` (integração F02 × F07).

### 12–14. Cancelamento, estorno e pendentes, resposta tardia (E2E-07) — PASS

```
K=98693c25-750e-4ee5-ab33-79ed68d48f4e
web 0001 confirmed em: 3s
antes: K1=confirmed K3(api 0003)=pending K4(web 0004)=pending K4b(api 0004)=pending painel: confirmed=1 pending=3 checkIns=0 availableSeats=6 refunded=0 revenueCents=8000
cancelar=303 cancel_ms=145 logo após: K1=refunded K3(api 0003)=cancelled K4(web 0004)=cancelled K4b(api 0004)=cancelled ms_desde_cancel=2973
api: K1 "status":"refunded" K3 "status":"cancelled" K4 "status":"cancelled"
meus ingressos: K1 data-ticket-status="refunded" | K4 data-ticket-status="cancelled"
visibilidade: vitrine_lista=0 busca_lista=0 vitrine_url=404 api_lista=0 compra_api={"error":"event_not_available"} 404 compra_web=404
irreversível: publicar=409 editar=409 cancelar=409
painel logo após: confirmed=0 pending=0 checkIns=0 availableSeats=0 refunded=1 revenueCents=0
jobs logo após: 0001:done,0003:queued,0004:queued,0004:queued
aguardando 45 s (modo padrão, 0003/0004 respondem em 30–40 s)… início 20:45:45
após 45 s (20:46:30): K1=refunded K3(api 0003)=cancelled K4(web 0004)=cancelled K4b(api 0004)=cancelled jobs=0001:done,0003:discarded,0004:discarded,0004:discarded
painel após 45 s: confirmed=0 pending=0 checkIns=0 availableSeats=0 refunded=1 revenueCents=0
banco  após 45 s: confirmed=0 pending=0 checkIns=0 availableSeats=0 refunded=1 revenueCents=0
status_changed_at depois do cancel? 0
invariante R11 global: 0
```

`ms_desde_cancel=2973` inclui as quatro leituras do banco feitas depois do 303 (cada `docker compose exec psql` leva ~0,7 s). O estado final já estava na primeira leitura, bem abaixo de 10 s. Os resultados tardios de 0003 e 0004 (web e API) ficaram `discarded` e nada mudou.

### 10. Check-in e mensagens exatas, ambos os canais (E2E-08) — PASS

```
C=a3317977-eae0-4ab1-b117-701a49ecfad7   (web 0001, api 0001, api 0003, web 0002)
esperas: web0001 1s api0001 1s web0002 0s api0003=pending
1 inexistente          200 invalid | Ingresso inválido para este evento
2 de outro evento (W)  200 invalid | Ingresso inválido para este evento
3 pendente (api)       200 notConfirmed | Ingresso não confirmado
4 recusado (web)       200 notConfirmed | Ingresso não confirmado
5 confirmado (web)     200 ok | Entrada liberada
6 repetido (web)       200 alreadyUsed | Ingresso já utilizado
7 confirmado (api, '  cat-cp6k-y2j3 ') 200 ok | Entrada liberada
8 repetido (api)       200 alreadyUsed | Ingresso já utilizado
painel: confirmed=2 pending=1 checkIns=2 availableSeats=7 refunded=0 revenueCents=20000 | banco: (idêntico)
api TCa "checkedIn":true | meus ingressos TCw: data-checked-in="true"
cancelar C=303
9 refunded+usado (web)  200 cancelled | Evento cancelado
10 refunded+usado (api) 200 cancelled | Evento cancelado
11 pendente→cancelled   200 cancelled | Evento cancelado
12 recusado em cancelado 200 cancelled | Evento cancelado
13 inexistente          200 invalid | Ingresso inválido para este evento
14 de outro evento      200 invalid | Ingresso inválido para este evento
15 api em K cancelado   200 cancelled | Evento cancelado
16 código de C em W (W ativo) 200 invalid | Ingresso inválido para este evento
status C: web:refunded:true partner:refunded:true partner:cancelled:false web:declined:false
painel C: confirmed=0 pending=0 checkIns=0 availableSeats=0 refunded=2 revenueCents=0 | banco: (idêntico)
```

### 11. Isolamento entre organizadores (E2E-09) — PASS

```
404 B GET /organizer/events/W corpo=idêntico_ao_inexistente vazou=0
404 B GET /organizer/events/W?ticketStatus=confirmed corpo=idêntico_ao_inexistente vazou=0
404 B GET /organizer/events/W/edit corpo=idêntico_ao_inexistente vazou=0
404 B POST /organizer/events/W corpo=idêntico_ao_inexistente vazou=0
404 B POST /organizer/events/W/publish corpo=idêntico_ao_inexistente vazou=0
404 B POST /organizer/events/W/checkin corpo=idêntico_ao_inexistente vazou=0
404 B POST /organizer/events/W/cancel corpo=idêntico_ao_inexistente vazou=0
evento W e ingressos: intactos
lista de B contém W: 0
GET /organizer/events participante=403 visitante=303 /login?next=%2Forganizer%2Fevents
GET /organizer/events/new participante=403 visitante=303 /login?next=%2Forganizer%2Fevents%2Fnew
GET /organizer/events/<W> participante=403 visitante=303 /login?next=%2Forganizer%2Fevents%2F<W>
GET /organizer/events/<W>?ticketStatus=all participante=403 visitante=303 /login?next=%2Forganizer%2Fevents%2F<W>%3FticketStatus%3Dall
POST checkin participante=403 visitante=303 /login?next=%2Forganizer%2Fevents%2F<W>%2Fcheckin POST cancel participante=403
checked_in de TW2 após tentativas: f status W: published
snapshot final: intacto
```

`corpo=idêntico_ao_inexistente` é um `cmp` byte a byte da resposta de B para W com a resposta de B para `00000000-…`. `vazou=0` procura o nome de W, `data-metric`, `data-checkin-result`, `data-event-ticket`, `CAT-` e e-mails de compradores. O painel (F04) e a lista (F06) fazem parte da mesma página de gestão, então os dois primeiros 404 cobrem as duas seções.

### 15. Painel consolidado, web + API (E2E-12) — PASS

```
api0001 em W: 3s
checkin TWa (api): 200 ok | Entrada liberada | checkin TW1 (web): 200 ok | Entrada liberada
evento W (cfd9f712, published)
  painel: confirmed=3 pending=1 checkIns=2 availableSeats=6 refunded=0 revenueCents=40000
  banco : confirmed=3 pending=1 checkIns=2 availableSeats=6 refunded=0 revenueCents=40000
  canais: web:confirmed partner:declined web:confirmed partner:confirmed partner:pending
evento C (a3317977, cancelled)   painel = banco: confirmed=0 pending=0 checkIns=0 availableSeats=0 refunded=2 revenueCents=0
evento K (98693c25, cancelled)   painel = banco: confirmed=0 pending=0 checkIns=0 availableSeats=0 refunded=1 revenueCents=0
evento E (a147766c, cancelled)   painel = banco: confirmed=0 pending=0 checkIns=0 availableSeats=0 refunded=2 revenueCents=0
evento E (efee89fd, cancelled)   painel = banco: confirmed=0 pending=0 checkIns=0 availableSeats=0 refunded=2 revenueCents=0
W vagas: vitrine=6 busca=6 api=6 painel=6
W receita = soma histórica: 10000 + 15000 + 15000 = 40000
```

### 16. Concorrência: 30 compras simultâneas, lotação 5 (E2E-10) — PASS

30 requisições HTTP reais em paralelo por rodada (jobs em background do bash), cada rodada num evento novo; o cartão 0003 mantém os ingressos `pending` durante a medição.

```
rodada web evento=8d35e429-…: respostas=30 aceitas=5 recusadas=25 outras=0 distribuição= 5 303; 25 409; banco_ocupadas=5 banco_total=5 vagas: vitrine=0 api=0 painel=0 busca_available=0
rodada api evento=130d60fe-…: respostas=30 aceitas=5 recusadas=25 outras=0 distribuição= 5 202; 25 409; banco_ocupadas=5 banco_total=5 vagas: vitrine=0 api=0 painel=0 busca_available=0
rodada mix evento=8f03014c-…: respostas=30 aceitas=5 recusadas=25 outras=0 distribuição= 3 202; 2 303; 25 409; banco_ocupadas=5 banco_total=5 vagas: vitrine=0 api=0 painel=0 busca_available=0
rodada web evento=5108e794-…: respostas=30 aceitas=5 recusadas=25 outras=0 distribuição= 5 303; 25 409; banco_ocupadas=5 banco_total=5 vagas: vitrine=0 api=0 painel=0 busca_available=0
códigos únicos globais: true
```

### 17. API: autenticação e erros (E2E-11) — PASS

```
[sem header] list={"error":"unauthorized"} 401 buy={"error":"unauthorized"} 401 ticket={"error":"unauthorized"} 401
[X-Api-Key;] list={"error":"unauthorized"} 401 buy={"error":"unauthorized"} 401 ticket={"error":"unauthorized"} 401
[X-Api-Key: invalida] list={"error":"unauthorized"} 401 buy={"error":"unauthorized"} 401 ticket={"error":"unauthorized"} 401
422 email inválido: {"error":"invalid_request"} 422
422 cartão 15 dígitos: {"error":"invalid_request"} 422
422 cartão com letras: {"error":"invalid_request"} 422
422 JSON malformado: {"error":"invalid_request"} 422
422 campo ausente: {"error":"invalid_request"} 422
404 inexistente: {"error":"event_not_available"} 404 draft: {"error":"event_not_available"} 404 cancelado(K): {"error":"event_not_available"} 404
202 1ª compra lotação 1: {"ticketId":"8efad64c-286e-4590-a5c0-84faa992bf6b","code":"CAT-9R2M-2CVQ","status":"pending"} 202
409 2ª compra: {"error":"sold_out"} 409 | web 3ª: 409
404 ticket inexistente: {"error":"ticket_not_found"} 404 malformado: {"error":"ticket_not_found"} 404
200 ticket web pela API: {"ticketId":"a5e3a4b4-…","code":"CAT-Q08K-CYW7","eventId":"cfd9f712-…","status":"confirmed","checkedIn":false} 200
200 lista chaves: true availableSeats,id,name,priceCents,startsAt 12
invariante R11 global: 0  códigos únicos: true
segredos no log: 0 | colunas de cartão: payment_jobs.card_last4
```

`segredos no log: 0` = grep em `.run/app.log` pela chave do parceiro, pelas três senhas da seed e por números `411111111111000x`. A única coluna com "card" no schema é `payment_jobs.card_last4`.

### 18. Lista de ingressos de F06 (E2E-15) — PASS

Contrato F06-C01…C07 rodado num só processo, sem pausa, mais uma comparação em cada etapa: lista (`<tr data-event-ticket>`) × `SELECT` direto, painel (`data-metric`) × contagem SQL e vagas na vitrine e na API. Para evitar corrida com o worker, `stage` lê o banco **antes e depois** da página e repete se o banco mudou no meio.

```
E=efee89fd-8761-49f8-be59-0d7b72e496d6
[0 vazio] lista=banco count=0 linhas=0 db=0 | painel=banco | painel: confirmed=0 pending=0 checkIns=0 availableSeats=10 refunded=0 revenueCents=0 | … | vagas vitrine=10 api=10
[1 web 0001 recém-comprado] lista=banco count=1 linhas=1 db=1 | painel=banco | painel: confirmed=0 pending=1 checkIns=0 availableSeats=9 refunded=0 revenueCents=0 | lista: pending=1 | vagas vitrine=9 api=9
[2 T1 confirmed] lista=banco count=1 | painel=banco | painel: confirmed=1 pending=0 checkIns=0 availableSeats=9 refunded=0 revenueCents=10000 | vagas vitrine=9 api=9
editevent preço 150: 303
  (tentativa 1: o banco mudou durante a leitura — corrida com o worker; repetindo)
[3 duas compras API] lista=banco count=3 | painel=banco | painel: confirmed=2 pending=0 checkIns=0 availableSeats=8 refunded=0 revenueCents=25000 | vagas vitrine=8 api=8
[4 recusa (T2) e confirmação (T3)] lista=banco count=3 | painel=banco | painel: confirmed=2 pending=0 checkIns=0 availableSeats=8 refunded=0 revenueCents=25000 | vagas vitrine=8 api=8
checkin T1: 200 ok | Entrada liberada
[5 T4 pending + check-in T1] lista=banco count=4 | painel=banco | painel: confirmed=2 pending=1 checkIns=1 availableSeats=7 refunded=0 revenueCents=25000 | lista: confirmed=2 pending=1 checkIns=1 refunded=0 | vagas vitrine=7 api=7
-- C01 linhas sem código:
confirmed|web|true|10000
declined|partner|false|15000
confirmed|partner|false|15000
pending|web|false|15000
lista = banco
count=4
<tr data-event-ticket data-ticket-id data-ticket-code data-ticket-status data-ticket-channel data-checked-in data-price-cents>
-- C02
0
0
vazio count=0 marcador=1
-- C03
editevent preço 300: 303
preços inalterados
linhas com 30000: 0
-- C04
pending page=1 rows=1 db=1 outros=0
confirmed page=2 rows=2 db=2 outros=0
declined page=1 rows=1 db=1 outros=0
cancelled page=0 rows=0 db=0 outros=0
refunded page=0 rows=0 db=0 outros=0
filtro='all' count=data-ticket-count="4" data-ticket-filter="all"
filtro='xyz' count=data-ticket-count="4" data-ticket-filter="all"
filtro='' count=data-ticket-count="4" data-ticket-filter="all"
-- C05
[6 antes do cancelamento] lista=banco count=4 | painel=banco | painel: confirmed=2 pending=1 checkIns=1 availableSeats=7 refunded=0 revenueCents=25000 | lista: confirmed=2 pending=1 checkIns=1 refunded=0
-- C06
T4 antes=pending (30 s após a compra)
cancel: 303
refunded|web|true|10000
declined|partner|false|15000
refunded|partner|false|15000
cancelled|web|false|15000
lista = banco
[7 após cancelamento] lista=banco count=4 | painel=banco | painel: confirmed=0 pending=0 checkIns=0 availableSeats=0 refunded=2 revenueCents=0 | lista: refunded=2 | vagas vitrine=(fora da vitrine) api=ausente
-- C07
B=404 B_filtro=404 P=403 V=303 /login?next=%2Forganizer%2Fevents%2Fefee89fd-8761-49f8-be59-0d7b72e496d6
404 idêntico
0
data-checkin-form data-dashboard data-event-tickets-section
-- aguardando resposta tardia de T4 (0003) e reconferindo
T4 depois=cancelled job=discarded
[8 após resposta tardia] lista=banco count=4 | painel=banco | painel: confirmed=0 pending=0 checkIns=0 availableSeats=0 refunded=2 revenueCents=0
-- W (fluxo principal, web+API, sem cancelamento)
[W] lista=banco count=3 | painel=banco | painel: confirmed=2 pending=0 checkIns=0 availableSeats=8 refunded=0 revenueCents=25000 | vagas vitrine=8 api=8
```

Complemento (pendentes da API estáveis, porque 0001/0002 resolvem em 2–5 s, mais rápido que a leitura via `docker exec`):

```
E=61e5bad8-36c8-4292-9225-2d6bea4e7bf9 (lotação 6, API 0003 + API 0004 + web 0003)
[a 2 API pendentes + 1 web pendente] lista=banco count=3 | painel=banco | painel: confirmed=0 pending=3 checkIns=0 availableSeats=3 refunded=0 revenueCents=0 | vagas vitrine=3 api=3
pending|partner|false|7000  pending|partner|false|7000  pending|web|false|7000
cancel: 303
[b após cancelamento] lista=banco count=3 | painel=banco | painel: confirmed=0 pending=0 checkIns=0 availableSeats=0 refunded=0 revenueCents=0
cancelled|partner|false|7000  cancelled|partner|false|7000  cancelled|web|false|7000
```

Nota de método: uma primeira execução idêntica (evento `a147766c-…`) mostrou `LISTA≠BANCO`/`PAINEL≠BANCO` em duas etapas. Analisadas, as duas eram artefatos do script, não do produto: (a) na etapa 0 o `diff` comparava uma linha vazia de `echo ""` com saída vazia (`count=0 linhas=0 db=0`); (b) na etapa 3 o painel mostrou `pending=2` e o banco, lido ~1 s depois, `pending=1`, porque o worker resolveu T2 (0002) entre as duas leituras (o `wait_status` seguinte retornou `0s`). Por isso o `stage` foi corrigido (snapshot antes/depois) e o cenário foi refeito do zero (acima). Todas as demais etapas da primeira execução, inclusive C01–C07 e a saída esperada do contrato, já tinham batido.

### 19. Busca de F07 (E2E-16) — PASS

```
TOKEN=busca1797551537
== C01 sem filtros = vitrine (visitante, participante, organizador A)
status=200 igual n=5
status=200 igual n=5
status=200 igual n=5
vitrine no banco (published): 5
== C02
303303303303
nomes no banco: Festa São João busca1797551537 / Rascunho São João … / Cancelado São João … / Show busca1797551537
token: E1 E2
sao joao: E1
== C03  local: E2 | vazio=vitrine: igual
== C04  D=09: E1 | D=10: [] data-search-count="0" vazio=1 | from=10: E2 | to=10: E1
== C05 available=1 acompanha R05 e o gateway (compra real F03)
inicio: E1 E2
pending: E2  seatsE1=0 status=pending
wait declined: 2s
recusado: E1 E2
wait confirmed: 1s
confirmado (esgotado): E2  sem_filtro: E1 E2
compra API em E1 esgotado: {"error":"sold_out"} 409
== C06 availableSeats igual em busca, vitrine, API e painel
E2: busca=3 vitrine=3 api=3 painel=3 banco=availableSeats=3 status=pending,pending   (web 0003 + API 0003)
E1: busca=0 vitrine=0 api=0 painel=0 banco=availableSeats=0
-- todos os eventos publicados (busca × vitrine × API × painel × banco):
  cfd9f712 busca=8 vitrine=8 api=8 painel=8 banco=8
  4de1e887 busca=3 vitrine=3 api=3 painel=3 banco=3
  3f88b955 busca=5 vitrine=5 api=5 painel=5 banco=5
  64e8b881 busca=3 vitrine=3 api=3 painel=3 banco=3
  5314b310 busca=5 vitrine=5 api=5 painel=5 banco=5
  4d9a62fa busca=0 vitrine=0 api=0 painel=0 banco=0
  820242fb busca=3 vitrine=3 api=3 painel=3 banco=3
eventos publicados=7 divergentes=0
== C07  from11+vagas: E2 | to10+vagas: [] | sao joao+to10: E1
== C08/C09  data inexistente: 422 erros=from, articles=0 | from>to: 422 erros=to, articles=0 | q 101: 422 erros=q, articles=0
            escape: status=200 cru=0 escapado=1
== C11 link Buscar no menu (visitante, participante, A, B) em / e /search
1 1
1 1
1 1
1 1
gestão (A): 1 meus ingressos (P): 1
== C12 publicar e cancelar refletem na busca
publicar E3: 303
após publicar E3: E1 E3
cancelar E2: 303
após cancelar E2: E1 E3  | available=1: E3
E2 ingressos após cancelar: refunded,refunded
vitrine=busca: igual n=7 published_db=7
api lista = busca: igual
```

Os dois ingressos 0003 de E2 aparecem como `refunded` (e não `cancelled`) porque o gateway os aprovou antes do cancelamento. A linha do tempo no banco (UTC) confirma: comprados 23:52:37, `payment_jobs` `approve`/`done` em 23:53:07 (API) e 23:53:15 (web), evento cancelado em 23:53:18. Confirmado → `refunded` é o comportamento correto de R11.

### 20. Wave 4 na `main`, verificação por git (RNF10, PRD §8.2) — PASS (ressalva de processo na Observação 1)

```
$ git log --merges --format='%H %P | %ci | %s' -n 3
7944704… 5bf6d0c… dea15f1… | 2026-12-17 20:42:09 -0300 | Merge pull request #4 from gugags6/feat/F07-showcase-search
5bf6d0c… fae87e7… f8bdc30… | 2026-12-17 20:41:51 -0300 | Merge pull request #3 from gugags6/feat/F06-event-tickets
5017701… b6ca906… 287ee3f… | 2026-12-15 19:40:51 -0300 | Merge pull request #2 from gugags6/feat/F05-partner-api
pais: 5bf6d0c → (fae87e7, f8bdc30)  7944704 → (5bf6d0c, dea15f1)   ← merge commits de dois pais, não squash
merge-base(F06=f8bdc30, F07=dea15f1) = fae87e709a8ce2ec1db2d56b0c00c9521dd6baee
fae87e7 2026-12-17 19:17:49 -0300 docs: PRD v1.2 com F06 e F07 na Wave 4 paralela, specs, planos e contratos (Sessão 12)
merges dentro das branches (fae87e7..f8bdc30, fae87e7..dea15f1): nenhum
```

Commits das duas branches, ordenados pelo horário (committer = autor em todos):

```
19:47:40 F06 872e5b6 feat(F06): parseStatusFilter e rótulos de status e canal
19:48:00 F07 e853f6b feat(F07): parseSearchCriteria valida q, from, to e available
19:48:34 F07 99a0eb5 feat(F07): filterEvents por texto, data local e vagas
19:48:58 F06 30d70e2 feat(F06): EventTicketsQuery.listForEvent com filtro de dono
19:49:14 F07 273fbf7 feat(F07): página de busca com formulário, resultados e erros
19:51:10 F07 7ba1469 feat(F07): rota GET /search e registro em app.ts
19:51:39 F07 635397a feat(F07): link "Buscar" no menu de navegação
19:52:25 F07 a4fbea2 test(F07): busca acompanha publicar, comprar, recusar e cancelar
19:52:45 F07 57a11b1 test(F07): inspeção … não acessa o banco nem reimplementa R05
20:07:10 F06 21ab624 feat(F06): renderização da seção Ingressos
20:09:03 F06 7707bdc feat(F06): módulo event-tickets e registro da seção na gestão
20:09:59 F06 7904da5 test(F06): fluxo real web e partner com worker, check-in e cancelamento
20:10:23 F06 90f2869 test(F06): inspeção de somente leitura e módulos proibidos
20:31:10 F06 f8bdc30 docs(eval): avaliação independente de F06 (APROVADA)
20:40:41 F07 dea15f1 docs(eval): avaliação independente de F07 (APROVADA)
```

As janelas se sobrepõem (F06 19:47:40–20:31:10, F07 19:48:00–20:40:41) e os commits se intercalam (F06, F07, F07, F06, F07…). Posse de arquivos: fora das pastas próprias, F06 só tocou `src/app.ts`; F07 tocou `src/app.ts` e `src/shared/http/html.ts`, só com a linha `+    <a href="/search">Buscar</a>` (sem linhas `-`). A única interseção é `src/app.ts` (previsto em §8.2 regra 5), e o merge da PR #4 entrou sem commit de resolução na branch. Na `main`, `src/app.ts` registra os dois módulos (linhas 67 e 70).

PRs (API pública do GitHub):

```
PR #3 "Feat/f06 event tickets" state=closed merged=true base=main head=feat/F06-event-tickets head_sha=f8bdc30 merge_commit=5bf6d0c created=2026-12-17T23:24:08Z merged_at=2026-12-17T23:41:52Z body_len=0
PR #4 "Feat/f07 showcase search" state=closed merged=true base=main head=feat/F07-showcase-search head_sha=dea15f1 merge_commit=7944704 created=2026-12-17T23:24:20Z merged_at=2026-12-17T23:42:10Z body_len=0
```

### 21. `down` e novo `up` (E2E-13) — PASS

```
antes: usuários|chaves|eventos|ingressos = 3|1|20|53 pid_app=62228
$ npm run down          → down_exit=0
  ✓ aplicação encerrada  Container catraca-db-1 Stopped / Removed  Network catraca_default Removed
  ✓ nenhum container do projeto em execução  ✓ porta 3000 livre  ✓ porta 5433 livre
verificação independente: containers catraca: 0 | volume: 1 | porta 3000: 0 porta 5433: 0 (netstat LISTENING) | processo 62228 vivo: 0 | health: 000
$ npm run up            → up_exit=0
  ✓ PostgreSQL saudável em 127.0.0.1:5433
  [migrate] aplicadas: nenhuma | já existentes: 5
  [seed] … — já existia (×4)
  ✓ aplicação saudável (PID 21964)  Catraca no ar 🎟️
depois: 3|1|20|53
login_seed: A=303 B=303 P=303 chave: 200 health: {"status":"ok","db":"ok"}
invariante R11: 0 pendentes órfãos sem job: 0
painel W após restart: confirmed=4 pending=0 checkIns=2 availableSeats=6 refunded=0 revenueCents=55000 | banco: (idêntico)
$ npm run db:seed  (×2)  → [seed] … — já existia (×4) em cada execução
após 2 seeds extras: 3|1|20|53
```

(O pending de W da etapa 15, API 0003, foi aprovado pelo gateway durante o ciclo; por isso W passou a `confirmed=4`, receita 40000 + 15000 = 55000.)

### 22. Gates na `main` (E2E-14) — PASS

```
$ npm run gates        (no clone; app no ar; testes usam o banco isolado catraca_test)
gates_exit=0
Checked 145 files in 75ms. No fixes applied.
Typecheck (tsc --noEmit)
 RUN  v5.1.2 A:/catraca-integ-2026-12-17
 Test Files  62 passed (62)
      Tests  349 passed (349)
✓ Lint (Biome)  ✓ Typecheck (tsc --noEmit)  ✓ Testes (Vitest)  ✓ todos os gates passaram
```

Encerramento: `npm run down` (sem `--purge`) → `✓ aplicação encerrada`, `✓ nenhum container do projeto`, `✓ porta 3000 livre`, `✓ porta 5433 livre`. `git status --porcelain` no clone: vazio. `HEAD` = `7944704eaee4603669b68f17c0d667924a62bcf4`.

## Veredito geral: APROVADA

As 22 verificações estão PASS na `main` (`7944704`), a partir de um clone limpo e com o gateway nos tempos reais. Nenhuma regressão de integração foi encontrada entre F01–F07: a lista de ingressos (F06) e a busca (F07) acompanham compras dos dois canais, o worker real, o check-in, o cancelamento e as respostas tardias. As cinco fontes de vagas (busca, vitrine, API, painel e banco) coincidem em todos os eventos publicados. Pela verificação de git, a Wave 4 atende ao RNF10 (mesma base `fae87e7`, commits intercalados, duas PRs para a `main` integradas por merge commit). A ressalva de processo da Observação 1 fica fora das verificações pedidas.

## Falhas e bloqueios

- **Falhas:** nenhuma de produto. Os dois `≠` da primeira execução de E2E-15 eram artefatos do script do avaliador (explicados na §18) e o cenário foi refeito do zero com PASS.
- **Bloqueios:** nenhum.

## Observações (não são falhas de produto)

1. **PRs #3 e #4 fora do formato de §8.2 / AGENTS.md §8 (não conformidade de processo).** Os títulos são `Feat/f06 event tickets` e `Feat/f07 showcase search` (o PRD pede `[F06] Event Tickets` / `[F07] Showcase Search`), e as duas descrições estão **vazias** (`body_len=0`). Por isso o hash da base (`fae87e7`, regra 1) não aparece nas PRs, e a exceção do `html.ts` não está declarada no item 4 da descrição (regra 6). A topologia de git cumpre o RNF10, mas um corretor que leia as PRs não encontra a justificativa. Sugestão: editar título e descrição das PRs já mergeadas no GitHub (isso não altera commits).
2. **Branch padrão do GitHub** continua `feat/F03-purchases` (API: `"default_branch": "feat/F03-purchases"`). Quem clonar sem `--branch main` recebe uma branch sem F04–F07.
3. **Adaptação do `curl`:** veja §Método, item 5. Sem ela, buscas com acento enviadas pelo `curl` do Git Bash falham nesta máquina (problema do cliente, não do servidor).
4. **Latência das leituras do banco:** cada `sql` passa por `docker compose exec` (~0,7 s), o que torna estados de 2–5 s (0001/0002) difíceis de fotografar. Por isso as etapas com pendentes estáveis usaram 0003/0004.
5. **UI verificada por HTTP e DOM, sem navegador** (sem cliques, `required` do HTML ou confirmação do botão de cancelar).
6. **Só Windows:** RNF07 (Linux e macOS) continua sem verificação.
7. **Compose com nome fixo:** o clone compartilha o volume `catraca_pgdata` com o repositório de trabalho. O `down --purge` inicial foi necessário para um clone de fato limpo, e o `down` final (sem `--purge`) deixou o volume com os dados desta avaliação.
