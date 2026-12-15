# Estratégia de testes

O objetivo é que **cada critério do PRD** (`Fnn-ACmm`, `Xnn`, `E2E-nn`) seja verificado por pelo menos um teste automatizado ou um passo de contrato executável. O nome do teste começa pelo ID do critério, para manter a rastreabilidade por `grep`:

```ts
it('F03-AC06 30 compras simultâneas, lotação 5 → 5 aceitas e 25 sold_out', …)
```

## 1. Níveis

| Nível | Pasta | O que testa | Banco | HTTP | Gateway | Em `gates`? |
|---|---|---|---|---|---|:-:|
| Unitário | `tests/unit/` | Funções puras: `computeAvailableSeats`, regras do simulador (final → resultado e faixa), validações Zod, geração de código, formatação | ❌ | ❌ | regras do simulador | ✅ |
| Integração | `tests/integration/` | Serviços e rotas contra o **PostgreSQL real** (`catraca_test`). Rotas via `app.inject()`. Inclui R13 (matriz de acesso), R10, R12, transições, cascata e outbox | ✅ | inject | `GATEWAY_DELAY_SCALE=0.01` e `worker.runOnce()` | ✅ |
| Concorrência | `tests/concurrency/` | R07 (30×5, 2 rodadas), check-in simultâneo, corrida cancelamento × worker, edição de lotação × compras | ✅ | **servidor real** em porta efêmera + `fetch` | escala 0.01 | ✅ |
| Fluxo do avaliador (E2E) | `tests/evaluator-flow/` | E2E-01…E2E-14 contra o sistema iniciado por `npm run up` (`BASE_URL`), com tempos **reais** do gateway | ✅ (`catraca`) | HTTP real | **escala 1 (padrão)** | ❌: `npm run test:e2e` (Sessão 10). Leva vários minutos por causa das esperas de 30–40 s |

O teste de health check (`GET /health`) é o primeiro teste de integração, criado na Sessão 3.

## 2. Infraestrutura de teste

- **Banco isolado:** o setup global do Vitest cria `catraca_test` (se não existir) e aplica as migrations. Cada arquivo de teste chama `resetDb()` (`TRUNCATE … RESTART IDENTITY CASCADE` de todas as tabelas, menos `schema_migrations`) e semeia o necessário com factories (`makeOrganizer`, `makePublishedEvent`, `insertTicket` …).
- **Execução serial entre arquivos:** `fileParallelism: false`. Os testes compartilham um banco, e o paralelismo que interessa é o **dentro** dos testes de concorrência, não entre arquivos.
- **Sessões em testes HTTP:** o helper `loginAs(app, user)` faz `POST /login` e devolve o cookie. Na Wave 1, F02 não tem F01 disponível: seus testes usam o helper de B0 `tests/helpers/auth.ts` (`installFakeAuth`, `fakeGuards`, `createUser`, header `x-test-user-id`), que reproduz a semântica de `AuthGuards` (ADR-17). A partir da Wave 2, os testes usam a autenticação real de F01.
- **Avaliação independente:** os contratos em `docs/features/*/contract.md` usam `scripts/eval/helpers.sh` (bash + curl + psql via `docker compose exec`) contra o ambiente de `npm run up`, e não o Vitest.
- **Relógio:** `Clock` injetável. Os testes de R01 usam datas relativas a `clock.now()`, e nenhum teste depende do horário real da máquina.
- **Gateway em testes:** `GATEWAY_DELAY_SCALE=0.01` (0001 → 20–50 ms; 0003 → 300–400 ms) e `WORKER_ENABLED=false`. O teste chama `worker.runOnce()` explicitamente, ou liga o worker quando quer observar o loop. Um teste unitário garante que, sem a variável, a escala é `1`.
- **Sem mocks de banco.** As garantias de R07, R11 e R10 vivem no PostgreSQL, e mocks esconderiam exatamente o que precisa ser provado.

## 3. Testes de concorrência (obrigatórios)

### 3.1 R07: 30 compras × lotação 5 (F03-AC06, E2E-10)

```ts
for (const round of [1, 2]) {                            // ≥ 2 rodadas, evento NOVO em cada
  const ev = await makePublishedEvent({ capacity: 5 });
  const reqs = Array.from({ length: 30 }, (_, i) =>
    fetch(`${baseUrl}/api/partner/events/${ev.id}/purchases`, {   // rodada web usa /events/:id/purchase com cookies
      method: 'POST', headers: { 'X-Api-Key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ buyerEmail: `b${i}@t.local`, cardNumber: '4111111111110001' }) }));
  const res = await Promise.all(reqs);                   // disparo SIMULTÂNEO, não sequencial
  expect(res.filter(r => r.status === 202)).toHaveLength(5);
  expect(res.filter(r => r.status === 409)).toHaveLength(25);
  expect(await countOccupied(ev.id)).toBe(5);
}
```

- O servidor roda com `app.listen({ port: 0 })`, com conexões e pool `pg` reais (`max = 10`).
- Há uma rodada pelo canal web, com 30 participantes logados, e uma pelo canal partner. Há também uma rodada **mista** (15 + 15) para X14.
- Um teste "sentinela" prova que o teste é capaz de detectar a falha. Ele executa a mesma carga contra uma função de compra ingênua (sem lock), definida **apenas no teste**, e espera mais de 5 aceitas. Se esse teste passar a ver só 5, o teste de concorrência perdeu o poder de detecção e deve ser revisto.

### 3.2 Outros testes de concorrência

| Teste | Critério | Procedimento | Esperado |
|---|---|---|---|
| Check-in duplo | F04-AC08 | 10 `POST …/checkin` simultâneos com o mesmo código `confirmed` | 1 `Entrada liberada`, 9 `Ingresso já utilizado` |
| Cancelamento × worker | F03-AC14 | 20 repetições: compra `0001` com escala 0, então `Promise.all([cancel(), worker.runOnce()])` | Invariante SQL = 0 e status ∈ {`cancelled`, `refunded`} |
| Lotação × compras | F02-AC06 / X05 | Reduzir a lotação para N enquanto há compras em paralelo | Nunca `occupied > capacity` |

## 4. Testes específicos de R11 (resposta tardia)

1. **Integração (rápido):** compra `0003` → `cancel()` → ticket `cancelled` → avançar (escala 0.01, aguardar `available_at`) → `worker.runOnce()` → ticket **continua `cancelled`**, job `discarded`. Repetir com `0004` e com um `0001` já `confirmed` (→ `refunded`, e o reprocessamento não muda nada).
2. **E2E (tempo real, E2E-07):** compra `0003` pelo sistema em modo padrão → cancelamento imediato → verificação em ≤ 10 s → espera de 45 s → status inalterado, via `GET /api/partner/tickets/:id` e "Meus ingressos".

## 5. Testes de autorização (R13)

Teste parametrizado gerado a partir da **lista de rotas registradas** no prefixo `/organizer`. O Fastify expõe as rotas com `app.printRoutes` ou pelo hook `onRoute`. Assim, uma rota nova entra no teste automaticamente. Cada rota é testada × {visitante, participante, organizador B} contra a matriz de security.md §1, com snapshot do evento no banco antes e depois.

## 6. Gates

```text
npm run gates  =  biome check .  &&  tsc --noEmit  &&  vitest run tests/unit tests/integration tests/concurrency
```

O banco de teste precisa estar no ar. O script `gates` da Sessão 3 sobe o container do Postgres se necessário, mas não inicia a aplicação. O resultado não pode depender de dados do `up`.

## 7. Mapa critério → nível

| Critérios | Nível principal |
|---|---|
| F01-AC01…08, F02-AC01…12, F03-AC01…05, 07…13, 15…17, F04-AC01…07, 09…12, F05-AC01…12 | Integração |
| F03-AC06, F03-AC14, F04-AC08 | Concorrência |
| F02-AC11 (função), regras do gateway (F03-AC07, parte unitária) | Unitário + integração |
| X01…X15 | Integração (após o merge das features envolvidas). Listados nos `contract.md` da Sessão 4 |
| X00a/b, E2E-01…14 | Fluxo do avaliador (Sessão 10) |
