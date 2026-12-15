# F01 — Identity & Access · Spec

| Campo | Valor |
|---|---|
| PRD | §6 F01 (F01-AC01…AC08) · cross-feature X00a, X00b (seed e harness, com B0), X01, X02, X03, X08 |
| Wave | 1, em paralelo com F02 |
| Módulo | `src/modules/identity/**` (posse exclusiva) |
| Arquitetura | [contracts.md §2](../../architecture/contracts.md), [security.md §1–3](../../architecture/security.md), [web-routes.md §1](../../architecture/web-routes.md) |

## 1. Objetivo e limites

O objetivo é identificar quem usa a Catraca e fazer o servidor garantir que cada papel só alcance o que lhe é permitido. É a base de R13.

| Inclui | Não inclui |
|---|---|
| Cadastro de **participante** (nome, e-mail, senha) | Cadastro de organizador. Organizadores existem só pela seed (B0). |
| Login e logout de participante e organizador | Recuperação de senha, verificação de e-mail, 2FA, login social |
| Sessões persistidas (`sessions`), cookie `catraca_session` | Filtro de dono de evento (F02 e F04 aplicam com `request.auth`) |
| Hook global que preenche `request.auth` | Chave de parceiro e autenticação da API (F05) |
| Guardas `requireAuth` e `requireRole(role)` | Rate limiting de login |
| Páginas `/signup` e `/login` | Hash de senha: já existe em B0 (`passwordHasher`). F01 só o consome. |

## 2. Regras de negócio relacionadas

| Regra | Como F01 contribui |
|---|---|
| R13 | O papel é verificado no servidor. Visitante e participante não acessam `/organizer/**`. F01 fornece a identidade (`userId`) usada no filtro de dono. |
| R09 | Identifica o participante dono de "Meus ingressos" (`buyer_user_id`, usado por F03). |
| RNF12 | Senhas só como hash scrypt. Tokens de sessão só como SHA-256 no banco. |

## 3. Dependências e contratos consumidos

| De | Item | Uso |
|---|---|---|
| B0 | Tabelas `users` e `sessions` (migration 0001) | Persistência |
| B0 | `passwordHasher` (`src/shared/crypto/password.ts`, P-F01-4) | Hash e verificação |
| B0 | `html`, `layout`, `forbiddenPage`, `sendPage` (`src/shared/http/html.ts`) | Páginas |
| B0 | `AuthContext`, `AuthGuards`, `SESSION_COOKIE` e a extensão `request.auth` (`src/shared/contracts/identity.ts`) | Contrato a implementar |
| B0 | Seed: A, B e participante | Login das contas seed |

## 4. Interfaces e dados fornecidos

API pública do módulo (`src/modules/identity/index.ts`):

```ts
export function createIdentityModule(deps: { db: Db; config: Config; clock?: Clock }): {
  service: AuthService;      // P-F01-1/3 (contracts.md §2)
  guards: AuthGuards;        // P-F01-2
  /** Decora request.auth, registra o hook onRequest de sessão e as rotas /signup /login /logout. */
  register(app: FastifyInstance): void;
};
```

**Hook de sessão (`onRequest`, global):**

1. Lê o cookie `catraca_session`.
2. Busca `sessions.id = sha256(token)` com `expires_at > now()` e faz join com `users`.
3. Preenche `request.auth`, ou `null`. Sessão expirada é apagada.

**Guardas (semântica contratada, igual a `tests/helpers/auth.ts`):**

| Situação | Página HTML | URL `/api/*` ou `Accept: application/json` |
|---|---|---|
| Visitante | `303 Location: /login?next=<url codificada>` | `401 {"error":"unauthenticated"}` |
| Papel errado | `403` + `forbiddenPage()` | `403` + `forbiddenPage()` |

**Rotas:**

| Método e caminho | Campos (form urlencoded) | Sucesso | Erro |
|---|---|---|---|
| GET `/signup` | — | 200, formulário | Usuário logado → 303 `/` |
| POST `/signup` | `name`, `email`, `password` | Cria **participant**, cria sessão → `303 /`, `Set-Cookie` | 422 com `data-field-error="<campo>"` · 409 "Este e-mail já está cadastrado." |
| GET `/login` | `?next=` | 200, formulário | — |
| POST `/login` | `email`, `password`, `next` (opcional) | `303` para `next` seguro, ou `/` (participante), ou `/organizer/events` (organizador). `Set-Cookie`. | **401**, re-renderiza com "E-mail ou senha inválidos." |
| POST `/logout` | — | Apaga a sessão no banco, limpa o cookie, `303 /` | Sem sessão → `303 /` |

**Dados:**

- `users.email` é gravado com `trim().toLowerCase()`;
- `users.role = 'participant'` é **sempre** fixado no servidor;
- `sessions.id = sha256(token)`, `expires_at = now() + 7 dias`.

## 5. Decisões técnicas

| Decisão | Motivo |
|---|---|
| Token de 32 bytes (`randomBytes`) em base64url. No banco, só o SHA-256 do token. | Um vazamento do banco não permite sequestrar sessões (security.md §2). |
| Cookie `HttpOnly; SameSite=Lax; Path=/`, `Secure` quando `NODE_ENV=production`, `Max-Age` de 7 dias | CSRF básico e proteção contra XSS. |
| Mutações (`POST`) rejeitam um header `Origin` presente e diferente do host → 403 | Complemento do `SameSite` (D08). Requisições sem `Origin` (curl) passam. |
| `next` só é aceito se começar com `/` e não com `//` | Evita open redirect. |
| Login com e-mail inexistente também executa um `scrypt` com hash falso | Tempo uniforme, sem enumeração de e-mails (F01-AC04). |
| Validação Zod: `name` com trim, 1–100 caracteres; `email` válido, ≤ 254; `password` com 8–200 caracteres | Política mínima (security.md §3). Campos extras, como `role`, são **ignorados** (F01-AC08). |
| E-mail duplicado detectado pelo erro `23505` em `users_email_key`, além de checagem prévia | Corrida entre dois cadastros simultâneos com o mesmo e-mail. |
| Hook de sessão registrado **antes** de todas as rotas, com `decorateRequest('auth', null)` | `request.auth` existe em toda requisição (contrato B0). |

## 6. Casos de erro e estados de borda

| Caso | Comportamento |
|---|---|
| E-mail com maiúsculas ou espaços (`" Ana@X.com "`) | É normalizado. Um cadastro posterior com `ana@x.com` → 409. |
| Dois cadastros simultâneos com o mesmo e-mail | Um vira 303 e o outro 409. Nunca 500, nunca dois registros. |
| Senha com 7 caracteres, nome só com espaços, e-mail sem `@`, campo ausente | 422, nenhum registro criado |
| Corpo com `role=organizer` | É ignorado. O usuário criado é `participant`. |
| Cookie adulterado, inexistente ou expirado | `request.auth = null` (visitante) |
| Logout duas vezes, ou sem sessão | `303 /`, sem erro |
| Login já logado | Cria uma sessão nova. A antiga continua válida até o logout ou a expiração. |
| `next=//evil.com` ou `next=https://evil.com` | Ignorado → destino padrão |
| Usuário removido com sessão ativa | `ON DELETE CASCADE` remove a sessão → visitante |

## 7. Segurança e consistência

- **Nunca** registrar `password` nem cookies no log. O redact já está configurado em `buildApp`.
- A mensagem de login inválido é idêntica para e-mail inexistente e para senha errada.
- Guardas sempre no servidor. Os módulos F02 e F04 aplicam `requireRole('organizer')` como **hook do escopo** `/organizer` (security.md §1), nunca rota a rota.
- Nenhuma rota de F01 revela se um e-mail existe, exceto o 409 do cadastro, que é inerente à unicidade.
- Saída HTML sempre via `html` (escape). O nome do usuário aparece escapado no menu.
