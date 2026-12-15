# F01 — Identity & Access · Plano

**Branch:** `feat/F01-identity` (worktree própria) · **Wave 1**, em paralelo com F02.

## Dependências que precisam estar mergeadas

- [x] B0 (Sessões 2–4): migrations, seed, `src/shared/**` (contratos, `passwordHasher`, `html`), `tests/helpers/**`.
- Nenhuma feature. F01 não depende de F02.

## Etapas

| # | Etapa | Arquivos | Testes criados na etapa |
|---|---|---|---|
| 1 | Validação de entrada (Zod): `signUpSchema` e `loginSchema` | `src/modules/identity/validation.ts` | `tests/unit/identity/validation.test.ts`: F01-AC03 (nome vazio, e-mail inválido, senha < 8), F01-AC08 (`role` ignorado) |
| 2 | Repositório: `insertParticipant`, `findByEmail`, `insertSession`, `findSession`, `deleteSession` (SQL explícito; `role` fixo em `'participant'`) | `src/modules/identity/repository.ts` | `tests/integration/identity/repository.test.ts`: e-mail normalizado, `23505` → `email_taken` |
| 3 | `AuthService` (`signUp`, `verifyCredentials` com scrypt falso, `create/resolve/destroySession` com SHA-256) | `src/modules/identity/service.ts` | `tests/integration/identity/service.test.ts`: F01-AC01 (hash ≠ texto, `verify` ok), F01-AC02, F01-AC04 (contas seed + senha errada → null) |
| 4 | Hook de sessão + guardas (mesma semântica de `tests/helpers/auth.ts`) | `src/modules/identity/guards.ts` | `tests/integration/identity/guards.test.ts`: visitante 303/401, participante 403, organizador passa |
| 5 | Rotas e páginas `/signup`, `/login` e `/logout` (Origin check, `next` seguro, cookie) | `src/modules/identity/routes.ts`, `pages.ts` | `tests/integration/identity/routes.test.ts`: F01-AC01…05, F01-AC08 via `app.inject` |
| 6 | `index.ts` (`createIdentityModule`) e registro em `src/app.ts` (**uma linha**) | `src/modules/identity/index.ts`, `src/app.ts` | `tests/integration/health.test.ts` continua verde |
| 7 | Teste de área do organizador com guardas **reais**, usando uma rota sonda registrada só no teste com o mesmo padrão de escopo `/organizer` | `tests/integration/identity/organizer-area.test.ts` | F01-AC06, F01-AC07 (página e JSON) |
| 8 | Concorrência de cadastro: 10 `POST /signup` simultâneos com o mesmo e-mail | `tests/concurrency/identity-signup.test.ts` | Exatamente 1 × 303, 9 × 409, 1 linha no banco |
| 9 | Credenciais seed contra o login real | `tests/integration/identity/seed-login.test.ts` | X00a: `runSeed` + `POST /login` das 3 contas seed → 303. X00b: `runSeed` 2× → 3 usuários e 1 chave. O `up → down → up` é verificado no contrato C10, fora do Vitest. |
| 10 | Gates + descrição de PR (AGENTS.md §8) | — | `npm run gates` verde |

Nomes de testes começam pelo ID: `it('F01-AC02 e-mail duplicado (case-insensitive) → 409 sem novo registro', …)`.

## Integração pós-merge (coordenador)

- `src/app.ts`: `const identity = createIdentityModule(deps); identity.register(app);`, **antes** das rotas de F02. Passar `identity.guards` para `registerEventRoutes`.
- Rodar X01 e X02 (F02 com guardas reais). Ver o contrato de F02.

## Critério de conclusão

1. F01-AC01…AC08 cobertos por testes com o ID no nome, todos verdes.
2. `npm run gates` verde na branch.
3. Nenhum arquivo alterado fora de `src/modules/identity/**`, `tests/**/identity*` e da linha de registro em `src/app.ts`.
4. PR `[F01] Identity & Access` aberto com evidências e sem se declarar aprovado.
