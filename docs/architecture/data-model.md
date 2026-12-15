# Modelo de dados e migrations iniciais

Banco: PostgreSQL 17. Todas as datas são `timestamptz` (UTC). Todos os valores monetários são `integer` em centavos. As chaves primárias são `uuid` com `gen_random_uuid()`.

## 1. Diagrama

```text
users 1───* sessions
users 1───* events (owner_id)
users 0..1───* tickets (buyer_user_id, canal web)
events 1───* tickets
tickets 1───1 payment_jobs
partner_api_keys 1───* tickets (partner_key_id, canal partner)
```

## 2. Tabelas

### users

| Coluna | Tipo | Regras |
|---|---|---|
| id | uuid PK | |
| name | text NOT NULL | `CHECK (length(trim(name)) > 0)` |
| email | text NOT NULL | Armazenado em minúsculas. `UNIQUE (email)` |
| password_hash | text NOT NULL | Formato `scrypt$<N>$<r>$<p>$<salt_b64>$<hash_b64>` |
| role | text NOT NULL | `CHECK (role IN ('participant','organizer'))` |
| created_at | timestamptz NOT NULL DEFAULT now() | |

### sessions

| Coluna | Tipo | Regras |
|---|---|---|
| id | text PK | **SHA-256 do token** do cookie. O token puro nunca é gravado. |
| user_id | uuid NOT NULL FK → users ON DELETE CASCADE | |
| expires_at | timestamptz NOT NULL | Padrão: 7 dias |
| created_at | timestamptz NOT NULL DEFAULT now() | |

### events

| Coluna | Tipo | Regras |
|---|---|---|
| id | uuid PK | |
| owner_id | uuid NOT NULL FK → users | Organizador dono (R13) |
| name | text NOT NULL | `CHECK (length(trim(name)) > 0)` (R01) |
| venue | text NOT NULL | Local. `CHECK (length(trim(venue)) > 0)` (R01) |
| starts_at | timestamptz NOT NULL | "Futuro" é validado no domínio, na criação e na edição (R01). Não é `CHECK`, porque o tempo passa. |
| capacity | integer NOT NULL | `CHECK (capacity >= 1)` (R01) |
| price_cents | integer NOT NULL | Preço **vigente**. `CHECK (price_cents > 0)` (R01) |
| status | text NOT NULL DEFAULT 'draft' | `CHECK (status IN ('draft','published','cancelled'))` (R02) |
| published_at | timestamptz NULL | |
| cancelled_at | timestamptz NULL | `CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL))` |
| created_at, updated_at | timestamptz NOT NULL DEFAULT now() | |

Não existe coluna de contador de vagas: as vagas são sempre derivadas de `tickets` (R05, ADR-09).

### tickets

| Coluna | Tipo | Regras |
|---|---|---|
| id | uuid PK | É o `ticketId` da API |
| event_id | uuid NOT NULL FK → events | |
| code | text NOT NULL | `UNIQUE (code)` (R09). Formato em §4. |
| status | text NOT NULL DEFAULT 'pending' | `CHECK (status IN ('pending','confirmed','declined','cancelled','refunded'))` |
| price_cents | integer NOT NULL | **Preço histórico** copiado de `events.price_cents` no instante da compra. Nunca é atualizado (R03, R12). `CHECK (price_cents > 0)` |
| channel | text NOT NULL | `CHECK (channel IN ('web','partner'))` |
| buyer_email | text NOT NULL | |
| buyer_user_id | uuid NULL FK → users | Preenchido no canal web |
| partner_key_id | uuid NULL FK → partner_api_keys | Preenchido no canal partner |
| checked_in | boolean NOT NULL DEFAULT false | Não é status. Ver o `CHECK` abaixo. |
| checked_in_at | timestamptz NULL | |
| status_changed_at | timestamptz NOT NULL DEFAULT now() | |
| created_at | timestamptz NOT NULL DEFAULT now() | |

Restrições adicionais:

- `CHECK ((channel = 'web' AND buyer_user_id IS NOT NULL) OR (channel = 'partner' AND partner_key_id IS NOT NULL))`
- `CHECK (NOT checked_in OR status IN ('confirmed','refunded'))`: o check-in só acontece em `confirmed`. Um ingresso estornado depois do check-in preserva o histórico.
- `CHECK (checked_in = (checked_in_at IS NOT NULL))`

### payment_jobs

Outbox do gateway: o job é criado **na mesma transação** do ticket.

| Coluna | Tipo | Regras |
|---|---|---|
| id | uuid PK | |
| ticket_id | uuid NOT NULL UNIQUE FK → tickets | 1 job por ticket |
| card_last4 | char(4) NOT NULL | **O número completo do cartão nunca é gravado.** |
| outcome | text NOT NULL | Decisão do simulador: `CHECK (outcome IN ('approve','decline'))` |
| available_at | timestamptz NOT NULL | Instante em que a "resposta do gateway" chega (`now() + atraso`) |
| status | text NOT NULL DEFAULT 'queued' | `CHECK (status IN ('queued','done','discarded'))` |
| attempts | integer NOT NULL DEFAULT 0 | |
| last_error | text NULL | |
| processed_at | timestamptz NULL | |
| created_at | timestamptz NOT NULL DEFAULT now() | |

`discarded` significa que a resposta chegou tarde (o ticket já não estava `pending` ou o evento estava cancelado). É a evidência observável de R11.

### partner_api_keys

| Coluna | Tipo | Regras |
|---|---|---|
| id | uuid PK | |
| name | text NOT NULL | Ex.: "Parceiro Demo" |
| key_hash | text NOT NULL UNIQUE | SHA-256 hex da chave (a chave tem alta entropia, então dispensa sal; ver security.md) |
| created_at | timestamptz NOT NULL DEFAULT now() | |
| revoked_at | timestamptz NULL | Chave revogada → 401 |

### schema_migrations (runner)

| Coluna | Tipo |
|---|---|
| version | text PK (nome do arquivo) |
| applied_at | timestamptz NOT NULL DEFAULT now() |

## 3. Índices

| Índice | Uso |
|---|---|
| `events (owner_id, created_at DESC)` | Listagem do organizador (R13) |
| `events (status, starts_at)` | Vitrine e `GET /api/partner/events` |
| `tickets (event_id, status)` | Contagem de vagas (R05), painel (R12), cascata de cancelamento |
| `tickets (buyer_user_id, created_at DESC)` | "Meus ingressos" |
| `UNIQUE tickets (code)` | R09 e check-in por código |
| `payment_jobs (available_at) WHERE status = 'queued'` | Polling do worker (índice parcial) |
| `sessions (expires_at)` | Limpeza de sessões expiradas |

## 4. Código do ingresso

- Formato: `CAT-XXXX-XXXX`. São 8 caracteres de um alfabeto Crockford base32 sem caracteres ambíguos (`0123456789ABCDEFGHJKMNPQRSTVWXYZ`), gerados com `crypto.randomInt`. Isso dá cerca de 40 bits, ou ~1,1 trilhão de combinações.
- A unicidade é garantida pelo `UNIQUE` no banco. Em colisão (`23505` em `tickets_code_key`), a compra gera outro código e repete o `INSERT` **dentro da mesma transação**, usando `SAVEPOINT`, com no máximo 5 tentativas.
- Entrada do check-in: aplicar `trim()` e `toUpperCase()` antes da busca (ver ambiguidade A11 em decisions.md).

## 5. Migrations iniciais propostas

São criadas na Sessão 3 em `db/migrations/`. Cada arquivo roda em transação. O runner aplica os arquivos em ordem lexicográfica e grava cada um em `schema_migrations`. Um `pg_advisory_lock` impede que dois processos migrem ao mesmo tempo.

```text
db/migrations/
├── 0001_users_sessions.sql
├── 0002_events.sql
├── 0003_partner_api_keys.sql
├── 0004_tickets.sql
└── 0005_payment_jobs.sql
```

```sql
-- 0001_users_sessions.sql
CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL CHECK (length(trim(name)) > 0),
  email         text NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash text NOT NULL,
  role          text NOT NULL CHECK (role IN ('participant','organizer')),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sessions (
  id         text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);

-- 0002_events.sql
CREATE TABLE events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id     uuid NOT NULL REFERENCES users(id),
  name         text NOT NULL CHECK (length(trim(name)) > 0),
  venue        text NOT NULL CHECK (length(trim(venue)) > 0),
  starts_at    timestamptz NOT NULL,
  capacity     integer NOT NULL CHECK (capacity >= 1),
  price_cents  integer NOT NULL CHECK (price_cents > 0),
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','cancelled')),
  published_at timestamptz,
  cancelled_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL))
);
CREATE INDEX events_owner_idx  ON events (owner_id, created_at DESC);
CREATE INDEX events_public_idx ON events (status, starts_at);

-- 0003_partner_api_keys.sql
CREATE TABLE partner_api_keys (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  key_hash   text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

-- 0004_tickets.sql
CREATE TABLE tickets (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id          uuid NOT NULL REFERENCES events(id),
  code              text NOT NULL UNIQUE,
  status            text NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','confirmed','declined','cancelled','refunded')),
  price_cents       integer NOT NULL CHECK (price_cents > 0),
  channel           text NOT NULL CHECK (channel IN ('web','partner')),
  buyer_email       text NOT NULL,
  buyer_user_id     uuid REFERENCES users(id),
  partner_key_id    uuid REFERENCES partner_api_keys(id),
  checked_in        boolean NOT NULL DEFAULT false,
  checked_in_at     timestamptz,
  status_changed_at timestamptz NOT NULL DEFAULT now(),
  created_at        timestamptz NOT NULL DEFAULT now(),
  CHECK ((channel = 'web' AND buyer_user_id IS NOT NULL)
      OR (channel = 'partner' AND partner_key_id IS NOT NULL)),
  CHECK (NOT checked_in OR status IN ('confirmed','refunded')),
  CHECK (checked_in = (checked_in_at IS NOT NULL))
);
CREATE INDEX tickets_event_status_idx ON tickets (event_id, status);
CREATE INDEX tickets_buyer_idx        ON tickets (buyer_user_id, created_at DESC);

-- 0005_payment_jobs.sql
CREATE TABLE payment_jobs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id    uuid NOT NULL UNIQUE REFERENCES tickets(id),
  card_last4   char(4) NOT NULL,
  outcome      text NOT NULL CHECK (outcome IN ('approve','decline')),
  available_at timestamptz NOT NULL,
  status       text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','done','discarded')),
  attempts     integer NOT NULL DEFAULT 0,
  last_error   text,
  processed_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payment_jobs_due_idx ON payment_jobs (available_at) WHERE status = 'queued';
```

## 6. Seed (contrato para a Sessão 3)

A seed é idempotente via `INSERT … ON CONFLICT (email) DO NOTHING` e `ON CONFLICT (key_hash) DO NOTHING`. Ela não cria eventos.

| Registro | E-mail / nome | Papel |
|---|---|---|
| Organizador A | `organizador.a@catraca.local` | organizer |
| Organizador B | `organizador.b@catraca.local` | organizer |
| Participante | `participante@catraca.local` | participant |
| Chave de parceiro | "Parceiro Demo" | — |

Senhas e chave (Sessão 3, somente locais, variáveis `SEED_*` e `PARTNER_API_KEY_SEED` no `.env.example`): A `catraca-org-a`, B `catraca-org-b`, participante `catraca-participante`, chave `ck_local_catraca_parceiro_demo_2026`. Implementação em `db/seed/seed.ts`. Um registro existente não é alterado: para aplicar novas senhas, use `npm run down -- --purge`.

## 7. Bancos por ambiente

| Banco | Uso |
|---|---|
| `catraca` | Aplicação (`npm run up`) |
| `catraca_test` | Gates e testes automatizados. É recriado e migrado pelo setup de testes, sem interferir nos dados do `up`. |

Os dois bancos ficam no mesmo container. A porta no host é **5433** por padrão (`DB_PORT`), porque a 5432 está ocupada na máquina de desenvolvimento.
