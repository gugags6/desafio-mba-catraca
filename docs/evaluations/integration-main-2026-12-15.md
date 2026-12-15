# Avaliação de integração na `main` — 2026-12-15

- Escopo: fluxo completo de ponta a ponta (Sessão 10), cenários E2E-01…E2E-14 do [PRD §9.1](../PRD.md), com as regras R01–R13 e a API fixa
- Branch: `main` · Commit: `5ed539bef0e47f3cbad565358f2897883f5c26a3` (`origin/main` no GitHub)
- Ferramenta: Claude Code · Modelo: Claude Opus 5.5 (`claude-opus-5-5`) · Data: 2026-12-15, das 20:10 às 20:31 (horário local da máquina)
- Ambiente: Microsoft Windows 11 Home Single Language 10.0.26200 · Git Bash (GNU bash 5.3.20) · Node v24.18.0 · Docker 28.3.0 · Docker Compose v2.38.1-desktop.1 · **`GATEWAY_DELAY_SCALE=1` (tempos reais)** · `WORKER_ENABLED=true`
- Avaliador: QA de integração. Nenhum relatório de feature foi aceito como substituto, e nenhum código foi alterado (o clone terminou com `git status --porcelain` vazio).

## Método

1. Ambiente do repositório de trabalho derrubado com `npm run down -- --purge`. O projeto Compose tem nome fixo (`catraca`), então isso garante que o clone começa sem volume.
2. **Clone limpo** do GitHub em uma pasta nova: `git clone --branch main https://github.com/gugags6/desafio-mba-catraca.git`. Sem `.env`, `node_modules` ou volume.
3. Subida com o comando único `npm run up`, a partir do clone. Os scripts de avaliação foram escritos fora do clone e usam apenas `scripts/eval/helpers.sh` do próprio clone, `curl`, `node` e `psql` (via `docker compose exec`).
4. Verificação pelo comportamento observável: HTTP (formulários, como o navegador envia), DOM (atributos `data-*` das páginas), API JSON e banco.

**Fonte do roteiro.** O repositório não tem uma seção "Fluxo do avaliador" (o brief original não está no repositório, PRD §12.2 P01). O roteiro seguido foi a lista do prompt da Sessão 10 (`diretrizes.md`), mapeada nos cenários E2E-01…14 do PRD §9.1 e no checklist §6 de `diretrizes.md`.

## Resumo

| # | Verificação (prompt) | Cenário PRD | Regras | Veredito |
|---|---|---|---|---|
| 1 | Ambiente e seed (clone limpo, comando único) | E2E-01 | X00a | PASS |
| 2 | Rascunho e publicação | E2E-02 | R02, R04 | PASS |
| 3 | Validação de data (criar e editar) | E2E-03 | R01 | PASS |
| 4 | Compra pela vitrine | E2E-04 | R06, R08, R09 | PASS |
| 5 | Compra pela API | E2E-05 | R06, API | PASS |
| 6 | Reserva de vaga por `pending` | E2E-04/05 | R05, R06 | PASS |
| 7 | Recusa e liberação de vaga | E2E-05 | R08, R05 | PASS |
| 8 | Lotação e alteração de preço | E2E-06 | R03 | PASS |
| 9 | Receita histórica | E2E-06, E2E-12 | R03, R12 | PASS |
| 10 | Check-in e mensagens exatas (ambos os canais) | E2E-08 | R10 | PASS |
| 11 | Isolamento entre organizadores | E2E-09 | R13 | PASS |
| 12 | Cancelamento (irreversível, some da vitrine e da API) | E2E-07 | R02, R11 | PASS |
| 13 | Estorno e cancelamento de pendentes (≤ 10 s) | E2E-07 | R11 | PASS |
| 14 | Resposta tardia do gateway (> 40 s, modo padrão) | E2E-07 | R11 | PASS |
| 15 | Painel (consolidado web + API = banco) | E2E-04…08, E2E-12 | R12 | PASS |
| 16 | Concorrência: 30 compras, lotação 5, eventos novos | E2E-10 | R07 | PASS (4 rodadas) |
| 17 | Autenticação e erros da API | E2E-11 | API | PASS |
| 18 | `down` e novo `up` (seed idempotente) | E2E-13 | X00b | PASS |
| 19 | Gates na `main` (clone) | E2E-14 | — | PASS |

## Evidências

Identificadores usados abaixo: **W** = `bf1c4f43-97b7-4a67-a452-e6d25e32d05c` (evento principal), **K** = `e8070967-fc82-4873-b4fc-bfa647efefdc` (cancelamento × resposta tardia), **C** = `eb77dfbc-7fa8-41cc-b33c-fed3601a0774` (check-in).

### 1. Ambiente e seed (E2E-01) — PASS

```
$ git clone --branch main https://github.com/gugags6/desafio-mba-catraca.git && cd catraca
$ git rev-parse HEAD
5ed539bef0e47f3cbad565358f2897883f5c26a3
$ ls -a        # sem .env, sem node_modules
$ npm run up          → up_exit=0 em 20 s
  ✓ Node 24.18.0
  ✓ Docker e Docker Compose disponíveis
  ✓ .env criado a partir de .env.example
  [catraca] Instalando dependências (npm ci)   added 108 packages in 6s
  Volume "catraca_pgdata"  Created
  ✓ PostgreSQL saudável em 127.0.0.1:5433
  [migrate] aplicadas: 0001_users_sessions.sql, 0002_events.sql, 0003_partner_api_keys.sql, 0004_tickets.sql, 0005_payment_jobs.sql | já existentes: 0
  [seed] organizer   organizador.a@catraca.local — criado
  [seed] organizer   organizador.b@catraca.local — criado
  [seed] participant participante@catraca.local — criado
  [seed] chave de parceiro "Parceiro Demo" — criado
  ✓ aplicação saudável (PID 41588, logs em .run/app.log)
  Catraca no ar 🎟️   …   Gateway: simulado (GATEWAY_DELAY_SCALE=1)
$ curl -s http://127.0.0.1:3000/health
{"status":"ok","db":"ok"}
login_seed: A=303 B=303 P=303
chave seed: 200
seed: organizer:organizador.a@catraca.local organizer:organizador.b@catraca.local participant:participante@catraca.local|1
hash da chave: t
```

### 2. Rascunho e publicação (E2E-02) — PASS

```
D=bf1c4f43-97b7-4a67-a452-e6d25e32d05c        (= W)
draft: status=draft vitrine_lista=0 vitrine_url=404 api_lista=0 compra_api={"error":"event_not_available"} 404
publicar=303
publicado: status=published vitrine_lista=1 vitrine_url=200 api_lista=1 gestão_url=200
```

### 3. Validação de data (E2E-03) — PASS

```
form GET /organizer/events/new: 200 campo_startsAt=<input name="startsAt" type="datetime-local" value="" required>
criar_passado=422
página 422: <p class="field-error" data-field-error="startsAt">A data de início deve estar no futuro.</p>
eventos antes=1 depois=1
editar_publicado_para_passado=422 editar_para_agora=422 json_direto=422
evento D inalterado
editar_futuro_ok=303
```

O POST de formulário é exatamente o que a UI envia. `json_direto` é o mesmo endpoint chamado com um corpo JSON fora do formulário, e também é recusado.

### 4. Compra pela vitrine, final 0001 (E2E-04) — PASS · e 6. Reserva por `pending`

```
resposta=303 c2098426-5cb9-433e-9b35-f51e67202918 tempo_ms=369 status_db_imediato=pending
meus_ingressos_imediato: data-ticket-code="CAT-2HF1-VPQ0" data-ticket-status="pending"
wait confirmed: 1s
meus_ingressos_depois: data-ticket-code="CAT-2HF1-VPQ0" data-ticket-status="confirmed"
painel: confirmed=1 pending=0 checkIns=0 availableSeats=9 refunded=0 revenueCents=10000
atraso real do gateway (status_changed_at − created_at): web|0001|confirmed|2.9
```

A resposta chega em 369 ms, sem esperar o gateway. O ingresso nasce `pending`, a confirmação vem em 2,9 s (faixa 2–5 s) e o painel soma +1 confirmado e +R$ 100,00 de receita.

### 5. Compra pela API, final 0002 (E2E-05) — PASS · e 7. Recusa e liberação de vaga

```
antes: vitrine=9 api=9 painel=9
resposta: {"ticketId":"aa149b7b-267e-4d00-b420-d735c4afb76d","code":"CAT-DXAB-EMXE","status":"pending"} 202
pending ocupa vaga: vitrine=8 api=8 painel=8 painel=confirmed=1 pending=1 checkIns=0 availableSeats=8 refunded=0 revenueCents=10000
wait declined: 0s
após recusa: vitrine=9 api=9 painel=9 consulta_api={"ticketId":"aa149b7b-…","code":"CAT-DXAB-EMXE","eventId":"bf1c4f43-…","status":"declined","checkedIn":false} 200
atraso real do gateway: partner|0002|declined|3.9
```

### 8. Lotação e alteração de preço (E2E-06) — PASS · e 9. Receita histórica

```
preço→150,00: 303
wait confirmed: 2s
preços dos ingressos: 10000:confirmed:web 10000:declined:partner 15000:confirmed:web preço_evento=15000
painel: confirmed=2 pending=0 checkIns=0 availableSeats=8 refunded=0 revenueCents=25000
reduzir_lotação_para_1=422 capacidade=10
reduzir_lotação_para_2=303 capacidade=2 vitrine=0 api=0 painel=0
restaurar_lotação_10=303
```

A receita é 10000 + 15000 = 25000. Não é 2 × 15000, ou seja, o preço novo não reescreve ingressos antigos. Reduzir a lotação abaixo das 2 vagas ocupadas é recusado. Reduzir até o limite é aceito, e então as três fontes mostram 0 vagas.

### 12–14. Cancelamento, estorno e cancelamento de pendentes, resposta tardia (E2E-07) — PASS

```
K=e8070967-fc82-4873-b4fc-bfa647efefdc
web 0001 confirmed em: 1s
antes: K1=confirmed K3(api 0003)=pending K4(web 0004)=pending painel: confirmed=1 pending=2 checkIns=0 availableSeats=7 refunded=0 revenueCents=8000
cancelar=303 cancel_ms=270 logo após: K1=refunded K3=cancelled K4=cancelled ms_desde_cancel=2770
api: K1 refunded K3 cancelled K4 cancelled
meus ingressos: K1 data-ticket-status="refunded" | K4 data-ticket-status="cancelled"
visibilidade: vitrine_lista=0 vitrine_url=404 api_lista=0 compra_api={"error":"event_not_available"} 404 compra_web=404
irreversível: publicar=409 editar=409 cancelar=409
painel logo após: confirmed=0 pending=0 checkIns=0 availableSeats=0 refunded=1 revenueCents=0
aguardando 45 s (modo padrão, 0003/0004 respondem em 30–40 s)…
após 45 s: K1=refunded K3=cancelled K4=cancelled jobs=0001:done,0003:discarded,0004:discarded
painel após 45 s: confirmed=0 pending=0 checkIns=0 availableSeats=0 refunded=1 revenueCents=0
invariante R11 global: 0
```

A cascata é imediata: o estado final já aparece na primeira leitura após o 303, bem abaixo de 10 s. Os resultados tardios de 0003 e 0004 foram descartados (`discarded`) e não alteraram nada.

### 10. Check-in e mensagens exatas, ambos os canais (E2E-08) — PASS

```
C=eb77dfbc-7fa8-41cc-b33c-fed3601a0774   (web 0001, api 0001, api 0003, web 0002)
esperas: web0001 1s api0001 0s web0002 0s
1 inexistente          200 invalid | Ingresso inválido para este evento
2 de outro evento (W)  200 invalid | Ingresso inválido para este evento
3 pendente (api)       200 notConfirmed | Ingresso não confirmado
4 recusado (web)       200 notConfirmed | Ingresso não confirmado
5 confirmado (web)     200 ok | Entrada liberada
6 repetido (web)       200 alreadyUsed | Ingresso já utilizado
7 confirmado (api, '  cat-7ct1-jdg4 ') 200 ok | Entrada liberada
8 repetido (api)       200 alreadyUsed | Ingresso já utilizado
painel: confirmed=2 pending=1 checkIns=2 availableSeats=7 refunded=0 revenueCents=10000 | api TCa checkedIn=true | meus ingressos TCw: data-checked-in="true"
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
painel C: confirmed=0 pending=0 checkIns=0 availableSeats=0 refunded=2 revenueCents=0
```

As cinco mensagens aparecem com o texto exato e na ordem de R10 (código → evento → cancelamento → confirmação → uso), com ingressos dos dois canais. O código é normalizado (minúsculas e espaços, caso 7). Um ingresso recusado em evento cancelado recebe "Evento cancelado", porque o cancelamento é verificado antes da confirmação (caso 12).

### 11. Isolamento entre organizadores (E2E-09) — PASS

```
404 B GET /organizer/events/<W> corpo=idêntico_ao_inexistente vazou=0
404 B GET /organizer/events/<W>/edit corpo=idêntico_ao_inexistente vazou=0
404 B POST /organizer/events/<W> corpo=idêntico_ao_inexistente vazou=0
404 B POST /organizer/events/<W>/publish corpo=idêntico_ao_inexistente vazou=0
404 B POST /organizer/events/<W>/cancel corpo=idêntico_ao_inexistente vazou=0
404 B POST /organizer/events/<W>/checkin corpo=idêntico_ao_inexistente vazou=0
evento W e ingressos: intactos
lista de B contém W: 0
GET /organizer/events participante=403 visitante=303 /login?next=%2Forganizer%2Fevents
GET /organizer/events/new participante=403 visitante=303 /login?next=%2Forganizer%2Fevents%2Fnew
GET /organizer/events/<W> participante=403 visitante=303 /login?next=%2Forganizer%2Fevents%2F<W>
POST checkin participante=403 visitante=303 /login?next=…%2Fcheckin POST cancel participante=403
checked_in de TW2 após tentativas: f status W: published
```

O painel faz parte da página de gestão `/organizer/events/<W>` (web-routes.md), então o primeiro 404 de B também cobre o painel. `vazou=0` confirma que nenhuma resposta tem o nome do evento, `data-metric` nem `data-checkin-result`. O snapshot compara nome, status, lotação, preço, data, `updated_at` e o status e `checked_in` de todos os ingressos de W.

### 15. Painel consolidado, web + API (E2E-12) — PASS

```
api0001 em W: 1s
checkin TWa (api): 200 ok | Entrada liberada | checkin TW1 (web): 200 ok | Entrada liberada
evento W
  painel: confirmed=3 pending=1 checkIns=2 availableSeats=6 refunded=0 revenueCents=40000
  banco : confirmed=3 pending=1 checkIns=2 availableSeats=6 refunded=0 revenueCents=40000
  canais: web:confirmed partner:declined web:confirmed partner:confirmed partner:pending
evento C (cancelado)
  painel: confirmed=0 pending=0 checkIns=0 availableSeats=0 refunded=2 revenueCents=0
  banco : confirmed=0 pending=0 checkIns=0 availableSeats=0 refunded=2 revenueCents=0
evento K (cancelado)
  painel: confirmed=0 pending=0 checkIns=0 availableSeats=0 refunded=1 revenueCents=0
  banco : confirmed=0 pending=0 checkIns=0 availableSeats=0 refunded=1 revenueCents=0
W vagas: vitrine=6 api=6 painel=6
```

A contagem do banco foi escrita pelo avaliador direto em SQL, seguindo as definições de `dashboard-and-pricing.md` §2. Ela não reutiliza código da aplicação. A receita de W é 10000 + 15000 + 15000 = 40000, com preços históricos.

### 16. Concorrência: 30 compras simultâneas, lotação 5 (E2E-10) — PASS

Cada rodada usa um evento novo e 30 requisições HTTP reais disparadas em paralelo (jobs em background do bash). O cartão 0003 mantém os ingressos `pending` durante a medição.

```
rodada web evento=59b088e5-…: respostas=30 aceitas=5 recusadas=25 outras=0 banco_ocupadas=5 banco_total=5 vagas: vitrine=0 api=0 painel=0
rodada api evento=3fdc1ba8-…: respostas=30 aceitas=5 recusadas=25 outras=0 banco_ocupadas=5 banco_total=5 vagas: vitrine=0 api=0 painel=0
rodada mix evento=962211eb-…: respostas=30 aceitas=5 recusadas=25 outras=0 banco_ocupadas=5 banco_total=5 vagas: vitrine=0 api=0 painel=0
rodada web evento=8a4e1e3f-…: respostas=30 aceitas=5 recusadas=25 outras=0 banco_ocupadas=5 banco_total=5 vagas: vitrine=0 api=0 painel=0
```

O mínimo exigido eram 2 eventos novos. Foram feitas 4 rodadas (web, API, mista 15/15 e web de novo), todas com 5 aceitas e 25 recusadas, sem nenhum ingresso a mais no banco.

### 17. API: autenticação e erros (E2E-11) — PASS

```
[sem header] list={"error":"unauthorized"} 401 buy={"error":"unauthorized"} 401 ticket={"error":"unauthorized"} 401
[X-Api-Key;] list={"error":"unauthorized"} 401 buy={"error":"unauthorized"} 401 ticket={"error":"unauthorized"} 401
[X-Api-Key: invalida] list={"error":"unauthorized"} 401 buy={"error":"unauthorized"} 401 ticket={"error":"unauthorized"} 401
422 email inválido: {"error":"invalid_request"} 422
422 cartão 15 dígitos: {"error":"invalid_request"} 422
422 JSON malformado: {"error":"invalid_request"} 422
404 inexistente: {"error":"event_not_available"} 404 draft: {"error":"event_not_available"} 404 cancelado(K): {"error":"event_not_available"} 404
202 1ª compra lotação 1: {"ticketId":"d33083d7-4ead-4e55-85d3-ef416a6233ec","code":"CAT-CAMH-39Q2","status":"pending"} 202
409 2ª compra: {"error":"sold_out"} 409 | web 3ª: 409
404 ticket inexistente: {"error":"ticket_not_found"} 404 malformado: {"error":"ticket_not_found"} 404
200 ticket web pela API: {"ticketId":"c2098426-…","code":"CAT-2HF1-VPQ0","eventId":"bf1c4f43-…","status":"confirmed","checkedIn":true} 200
200 lista chaves: true availableSeats,id,name,priceCents,startsAt 6
ids API = ids vitrine: iguais
invariante R11 global: 0  códigos únicos: t
segredos no log: 0 | card no banco: 0
```

`segredos no log: 0` foi obtido com um grep em `.run/app.log` pela chave do parceiro, pelas senhas da seed, por números de cartão `4111111111110…` e pelo cookie de sessão. `card no banco: 0` significa que nenhuma coluna de cartão existe além de `card_last4`.

### 18. `down` e novo `up` (E2E-13) — PASS

```
antes: usuários|chave|eventos|ingressos = 3|1|9|33 pid_app=41588
[seed] … — já existia   (×4, 1ª seed extra; a 2ª também rodou)
após 2 seeds extras: 3|1|9|33
$ npm run down          → down_exit=0
  ✓ aplicação encerrada
  Container catraca-db-1  Stopped / Removed
  ✓ nenhum container do projeto em execução
  ✓ porta 3000 livre
  ✓ porta 5433 livre
verificação independente: containers catraca: 0 | volume: 1 | porta 3000: 0 porta 5433: 0 (netstat LISTENING) | processo 41588 vivo: 0 | health: 000
$ npm run up            → up_exit=0
  [migrate] aplicadas: nenhuma | já existentes: 5
  [seed] … — já existia (×4)
  ✓ aplicação saudável (PID 49544)  Catraca no ar 🎟️
depois: 3|1|9|33
login_seed: A=303 B=303 P=303 chave: 200 health: {"status":"ok","db":"ok"}
invariante R11: 0 pendentes órfãos sem job: 0
```

### 19. Gates na `main` (E2E-14) — PASS

```
$ npm run gates        (no clone; app no ar; testes usam o banco isolado catraca_test)
gates_exit=0
Checked 121 files in 92ms. No fixes applied.
 RUN  v5.1.2 C:/…/e2e/catraca
 Test Files  49 passed (49)
      Tests  287 passed (287)
```

## Veredito geral: APROVADA

Os 19 passos de integração estão PASS na `main` (`5ed539b`), a partir de um clone limpo e com o gateway nos tempos reais. Nenhuma regressão de integração foi encontrada entre F01–F05: compras dos dois canais compartilham lotação, painel, check-in e cancelamento, e as três fontes de vagas (vitrine, API e painel) coincidem em todos os pontos medidos.

## Falhas e bloqueios

- **Falhas:** nenhuma. Como não houve falha, não há passos de reprodução nem ciclo de correção pendente (regras 5 e 6 do prompt).
- **Bloqueios:** nenhum.

## Observações (não são falhas de produto)

1. **"Fluxo do avaliador" ausente:** a seção citada no prompt não existe no repositório (PRD §12.2 P01). O roteiro usado está descrito em §Método. Se o brief original for adicionado, convém reconferir os cenários contra ele.
2. **README ausente:** a raiz do clone não tem `README.md`. Ele é entregável da Sessão 11, e o comando de subida foi tirado do AGENTS.md §3. Sem o README, o checklist "Clone limpo sobe com um comando… README contém todos os itens" ainda não pode ser marcado.
3. **UI verificada por HTTP e DOM, sem navegador:** os formulários foram enviados como o navegador envia, e as páginas foram lidas pelos atributos `data-*`. Não houve interação visual (cliques, `required` do HTML, confirmação do botão de cancelar).
4. **Só Windows:** RNF07 (Linux e macOS) continua sem verificação.
5. **Compose com nome fixo:** com `name: catraca`, dois clones na mesma máquina compartilham o volume `catraca_pgdata`. Para um "clone limpo" de verdade, foi preciso rodar `down --purge` no repositório de trabalho antes. Vale citar isso no README.
