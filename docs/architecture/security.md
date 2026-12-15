# Autorização, sessões e credenciais

## 1. Autorização por proprietário do evento (R13)

**Regra:** o organizador só vê e opera eventos com `owner_id = ctx.userId`. Para qualquer outro evento, o sistema se comporta **exatamente** como se o evento não existisse (404, D03).

### Defesa em três camadas

| Camada | Mecanismo | Falha que ela impede |
|---|---|---|
| 1. Roteamento | Hook `requireRole('organizer')` aplicado ao **prefixo** `/organizer` | Visitante ou participante acessando por URL direta (F01-AC06/07). Uma rota nova não nasce desprotegida. |
| 2. Serviço | Todo método de gestão recebe `OrganizerContext` (o tipo exige `role: 'organizer'`) | Chamar o serviço sem contexto. Erro de compilação. |
| 3. Consulta SQL | O filtro de dono fica **na própria consulta**: `WHERE id = $1 AND owner_id = $2`. Nunca é "buscar por id e depois comparar em JS" | IDOR (acesso a recurso alheio trocando o id na URL) por esquecimento, e vazamento de dados entre a busca e a checagem |

```sql
-- getForOwner / lockEventForUpdate na gestão
SELECT * FROM events WHERE id = $1 AND owner_id = $2 FOR UPDATE;
-- 0 linhas ⇒ DomainError('not_found') — mesmo erro para inexistente e alheio
```

- **Check-in e painel (F04)** chamam `getForOwner` antes de qualquer outra consulta. O código do ingresso **nunca** é buscado antes de provar a posse do evento. Assim, B não consegue sequer descobrir se um código existe.
- **IDs não UUID** em `:id` → 404, porque a validação do parâmetro é feita antes da consulta. Isso evita erro 500 do Postgres (`22P02`).
- **Resposta 404 idêntica:** o mesmo template, o mesmo status e nenhum dado do evento. É verificado pelo teste F02-AC10, que compara os dois corpos.
- **Participante em "Meus ingressos":** `WHERE buyer_user_id = ctx.userId`. Não existe rota de ingresso por id na web.

### Matriz de verificação (testes obrigatórios por rota de gestão)

Para cada rota `/organizer/**` × {visitante, participante, organizador B no evento de A}:

| Ator | Página (GET) | Ação (POST) | Efeito no banco |
|---|---|---|---|
| Visitante | 303 → `/login` | 303 → `/login` | nenhum |
| Participante | 403 genérico | 403 genérico | nenhum |
| Organizador B | 404 genérico | 404 genérico | nenhum |

## 2. Sessões web

- **Token:** 32 bytes de `crypto.randomBytes`, codificado em base64url, enviado no cookie `catraca_session`. No banco grava-se somente o **SHA-256** do token (`sessions.id`). Um vazamento do banco não permite sequestrar sessões.
- **Cookie:** `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` quando `NODE_ENV=production`, validade de 7 dias.
- **Logout:** apaga a linha em `sessions`. O cookie antigo passa a ser rejeitado (F01-AC05).
- **CSRF:** `SameSite=Lax` bloqueia `POST` cross-site enviado por navegadores modernos. Além disso, as mutações verificam que o header `Origin` (quando presente) é igual ao host. Token CSRF dedicado: fora de escopo (ver decisions.md).
- **Redirecionamento `next`:** só aceita caminho relativo que comece com `/` e não com `//` (sem open redirect).

## 3. Senhas

- `scrypt` (`node:crypto`), N=16384, r=8, p=1, sal de 16 bytes, chave de 64 bytes. O formato grava os parâmetros, o que permite aumentar o custo no futuro.
- A comparação usa `timingSafeEqual`.
- Login com e-mail inexistente também executa um `scrypt` falso, para igualar o tempo de resposta. A mensagem é sempre genérica.
- Política mínima: senha com ≥ 8 caracteres no cadastro. As senhas seed seguem a política.

## 4. Chaves de parceiro

- A chave tem formato `ck_` + 32 bytes aleatórios em base64url.
- No banco grava-se somente `sha256(chave)` em hexadecimal. Como a chave é gerada com alta entropia, um hash rápido sem sal é suficiente: não há ataque de dicionário viável. Isso permite buscar a chave por igualdade em índice `UNIQUE`.
- A chave seed é **fixa e documentada** (somente para uso local), definida no `.env.example` como `PARTNER_API_KEY_SEED`. A seed grava o hash dela.
- Chave revogada (`revoked_at` não nulo) → 401.
- Comparação: o lookup é por hash, sem comparar segredos em JS.

## 5. Dados sensíveis

- O número do cartão **nunca** é persistido nem logado. Só `card_last4`, no `payment_jobs`. Os logs mascaram `cardNumber` (redaction do logger do Fastify).
- Toda saída HTML passa pela função `html` com escape obrigatório. Inserir HTML sem escape exige `raw()` explícito, revisado em PR.
- Logs não registram senhas, tokens nem chaves (redaction de `password`, `cookie`, `x-api-key`).
