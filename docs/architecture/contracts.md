# Contratos TypeScript entre módulos

Esta é a fonte única das interfaces entre módulos. **Desde a Sessão 3, o espelho executável está em `src/shared/contracts/*.ts`** (importe por `src/shared/contracts/index.ts`). Infraestrutura em `src/shared/db/`, `src/shared/errors.ts` e `src/shared/crypto/`. **Divergência entre código e documento é bug do código.** Mudanças seguem o processo de PR de contrato ([README §5](README.md#5-governança-de-contratos)).

Convenções:

- Somente sintaxe TypeScript apagável: sem `enum`, `namespace` ou parameter properties. Use uniões de literais e `as const`.
- Os serviços são **funções/objetos criados por factory** com dependências explícitas (`createXService(deps)`). Não há singletons globais.
- Erros de regra são classes de `DomainError` com `code` estável. Rotas traduzem `code` → HTTP. O domínio nunca conhece HTTP.
- O tipo `Tx` representa um cliente `pg` dentro de transação. Métodos que recebem `tx` **não** abrem nem fecham transação.

## 1. Infraestrutura compartilhada (`shared`)

```ts
// shared/db
import type { PoolClient } from 'pg';
export type Tx = PoolClient & { readonly __tx: unique symbol };
export interface Db {
  /** Abre BEGIN (READ COMMITTED) + SET LOCAL lock_timeout 5s / statement_timeout 10s, executa fn, COMMIT; ROLLBACK e rethrow em erro. */
  withTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  query<R>(sql: string, params?: unknown[]): Promise<R[]>;
  close(): Promise<void>;          // Sessão 3: encerra o pool (shutdown e testes)
  readonly pool: pg.Pool;          // Sessão 3: acesso ao pool (testes de concorrência)
}

// shared/clock — injetável para testes de "data futura"
export interface Clock { now(): Date }

// shared/errors
export type DomainErrorCode =
  | 'validation_failed'        // dados inválidos (detalhes por campo)
  | 'not_found'                // inexistente OU de outro organizador (R13)
  | 'forbidden'                // papel errado (participante em área de organizador)
  | 'unauthenticated'
  | 'invalid_event_state'      // ex.: publicar cancelado, editar cancelado
  | 'capacity_below_occupied'  // R03
  | 'event_not_available'      // compra em evento inexistente/draft/cancelado (R02)
  | 'sold_out'                 // R07
  | 'email_taken';
export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly fields?: Record<string, string>;
  constructor(code: DomainErrorCode, message: string, fields?: Record<string, string>) {
    super(message);
    this.code = code;
    this.fields = fields;
  } // sem parameter properties: não são "erasable syntax" (ADR-01)
}
```

### 1.1 Adições de B0 na Sessão 4 (insumos congelados para as features)

| Arquivo | Conteúdo | Consumido por |
|---|---|---|
| `src/shared/http/html.ts` | `SafeHtml`, `escapeHtml`, `raw`, tag `html` (escapa valores; arrays concatenados; `null`/`false` → vazio), `layout({title, auth, body})` com menu por papel e formulário de logout, `notFoundPage()` (`data-page="not-found"`), `forbiddenPage()` (`data-page="forbidden"`), `sendPage(reply, status, page)` | Todas as páginas |
| `src/shared/contracts/identity.ts` | `declare module 'fastify' { interface FastifyRequest { auth: AuthContext \| null } }` | F01 (preenche), F02–F04 (leem) |
| `src/shared/contracts/events.ts` | `EventPages`, `PublicDetailSectionInput`, `ManagementSectionInput` (§3) | F02 (fornece), F03, F04 |
| `src/shared/contracts/validation.ts` | `uuidSchema`, `buyerEmailSchema` (trim, minúsculas, ≤ 254, e-mail), `cardNumberSchema` (`^[0-9]{16}$`), `partnerPurchaseBodySchema` | F03 (vitrine), F05 (API): a **mesma** validação nos dois canais |
| `tests/helpers/auth.ts` | `installFakeAuth(app, db)` (lê o header `x-test-user-id`), `fakeGuards` (mesma semântica de `AuthGuards`: 303 `/login?next=`, 401 JSON, 403 `forbiddenPage`), `createUser(db, role)` | Testes de F02 na Wave 1, sem depender de F01 (ADR-17) |
| `scripts/eval/helpers.sh` | Funções bash para os contratos de avaliação (`login_seed`, `pubevent`, `buy_web`, `buy_api`, `checkin`, `metrics`…) | Avaliadores independentes (docs/features/README.md) |

## 2. Identity (F01) — `P-F01-*`

```ts
export type Role = 'participant' | 'organizer';

/** P-F01-1 — disponível em request.auth após o hook de sessão. */
export interface AuthContext {
  userId: string;
  role: Role;
  name: string;
  email: string;
}
export type OrganizerContext = AuthContext & { role: 'organizer' };
export type ParticipantContext = AuthContext & { role: 'participant' };

export interface AuthService {
  /** Cria SEMPRE role 'participant' (F01-AC08). Erros: validation_failed, email_taken. */
  signUp(input: { name: string; email: string; password: string }): Promise<AuthContext>;
  /** Retorna null para e-mail inexistente OU senha errada (mensagem genérica, F01-AC04). */
  verifyCredentials(email: string, password: string): Promise<AuthContext | null>;
  /** Cria sessão; retorna o token puro (só vai para o cookie). */
  createSession(userId: string): Promise<{ token: string; expiresAt: Date }>;
  resolveSession(token: string): Promise<AuthContext | null>;
  destroySession(token: string): Promise<void>;
}

/** P-F01-2 — preHandlers Fastify. */
export interface AuthGuards {
  /** Visitante: página → 303 /login?next=…; JSON → 401. */
  requireAuth: preHandlerHookHandler;
  /** Papel errado → 403 com página genérica, sem dados. */
  requireRole(role: Role): preHandlerHookHandler;
}

/** P-F01-4 — usado também pela seed. Implementado em B0: `src/shared/crypto/password.ts` (`passwordHasher`),
 *  pois a seed da Sessão 3 precisa dele antes de F01. F01 o consome; não reimplementa. */
export interface PasswordHasher {
  hash(plain: string): Promise<string>;
  verify(plain: string, stored: string): Promise<boolean>;
}
```

## 3. Events (F02) — `P-F02-*`

```ts
export type EventStatus = 'draft' | 'published' | 'cancelled';

/** P-F02-5 */
export interface EventRecord {
  id: string;
  ownerId: string;
  name: string;
  venue: string;
  startsAt: Date;
  capacity: number;
  priceCents: number;   // preço VIGENTE
  status: EventStatus;
  publishedAt: Date | null;
  cancelledAt: Date | null;
}
/** Vitrine e API: inclui availableSeats calculado (R05). */
export interface PublicEvent {
  id: string; name: string; venue: string; startsAt: Date; priceCents: number; availableSeats: number;
}

export interface EventInput {
  name: string; venue: string; startsAt: Date; capacity: number; priceCents: number;
}

/** P-F02-1. Métodos de gestão filtram por owner_id = ctx.userId na própria consulta;
 *  evento de outro dono ⇒ DomainError('not_found') idêntico a inexistente (R13, D03). */
export interface EventService {
  create(ctx: OrganizerContext, input: EventInput): Promise<EventRecord>;          // status draft
  update(ctx: OrganizerContext, eventId: string, input: EventInput): Promise<EventRecord>;
  publish(ctx: OrganizerContext, eventId: string): Promise<EventRecord>;
  cancel(ctx: OrganizerContext, eventId: string): Promise<EventRecord>;            // executa onEventCancelled na mesma tx
  getForOwner(ctx: OrganizerContext, eventId: string): Promise<EventRecord & { availableSeats: number }>;
  listForOwner(ctx: OrganizerContext): Promise<Array<EventRecord & { availableSeats: number }>>;
  listPublic(): Promise<PublicEvent[]>;                     // status = 'published', ordenado por startsAt
  getPublic(eventId: string): Promise<PublicEvent | null>;  // null se inexistente/draft/cancelled
}

/** P-F02-2 — FONTE ÚNICA de R05. */
export function computeAvailableSeats(capacity: number, occupied: number, status: EventStatus): number;
// = status === 'cancelled' ? 0 : Math.max(0, capacity - occupied)
export interface SeatQueries {
  /** count(*) de tickets do evento com status IN ('pending','confirmed'). */
  countOccupiedSeats(tx: Tx | Db, eventId: string): Promise<number>;
  /** SELECT … FROM events WHERE id = $1 FOR UPDATE. null se não existe. Usado por F03 (compra) e F02 (update/cancel). */
  lockEventForUpdate(tx: Tx, eventId: string): Promise<EventRecord | null>;
  /** SELECT … FOR SHARE. Usado pelo worker e pelo check-in (serializa com cancelamento). */
  lockEventForShare(tx: Tx, eventId: string): Promise<EventRecord | null>;
}

/** P-F02-3 — handlers rodam DENTRO da tx do cancelamento, após UPDATE events SET status='cancelled'.
 *  Exceção em qualquer handler ⇒ ROLLBACK total (F02-AC12). Ordem de registro = ordem de execução. */
export type EventCancelledHandler = (tx: Tx, event: EventRecord) => Promise<void>;
export interface EventCancellationRegistry {
  onEventCancelled(handler: EventCancelledHandler): void;
}

/** P-F02-4 (PRD: página de gestão /organizer/events/{id}); concretizado na Sessão 4 como EventPages —
 *  composição de páginas sem importar módulos "de cima".
 *  F03 adiciona o formulário de compra no detalhe público; F04 adiciona "Painel" e "Check-in" na gestão.
 *  Renderizadores executam na ordem de registro; renderManagement reaplica o filtro de dono (404 genérico). */
export interface EventPages {
  addPublicDetailSection(render: (input: PublicDetailSectionInput) => SafeHtml | Promise<SafeHtml>): void;
  addManagementSection(render: (input: ManagementSectionInput) => SafeHtml | Promise<SafeHtml>): void;
  renderManagement(request: FastifyRequest, reply: FastifyReply, eventId: string, statusCode?: number): Promise<FastifyReply>;
  renderPublicDetail(request: FastifyRequest, reply: FastifyReply, eventId: string,
    opts?: { statusCode?: number; notice?: SafeHtml }): Promise<FastifyReply>;
}
```

`renderPublicDetail` com `notice` e `statusCode` é como F03 re-renderiza o detalhe com o erro de compra (422 ou 409), e `renderManagement` com `statusCode` faz o mesmo para o check-in de F04.

## 4. Tickets e compras (F03) — `P-F03-*`

```ts
export type TicketStatus = 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'refunded';
export type Channel = 'web' | 'partner';

/** P-F03-6 */
export interface TicketRecord {
  id: string;
  eventId: string;
  code: string;
  status: TicketStatus;
  priceCents: number;      // HISTÓRICO, gravado na compra
  channel: Channel;
  buyerEmail: string;
  buyerUserId: string | null;
  partnerKeyId: string | null;
  checkedIn: boolean;
  checkedInAt: Date | null;
  createdAt: Date;
}

export type PurchaseRequest =
  | { channel: 'web'; eventId: string; buyer: ParticipantContext; buyerEmail: string; cardNumber: string }
  | { channel: 'partner'; eventId: string; partnerKeyId: string; buyerEmail: string; cardNumber: string };

export interface PurchaseResult { ticketId: string; code: string; status: 'pending' }

/** P-F03-1 — ÚNICO caminho de compra para web e partner.
 *  Ordem de erros: validation_failed → event_not_available → sold_out.
 *  Garante: tx única com lock do evento, ticket pending, priceCents vigente copiado, payment_job criado. */
export interface PurchaseService {
  purchase(req: PurchaseRequest): Promise<PurchaseResult>;
}

/** P-F03-2 */
export interface TicketService {
  getById(ticketId: string): Promise<TicketRecord | null>;           // qualquer canal (F05)
  listForParticipant(ctx: ParticipantContext): Promise<Array<TicketRecord & { eventName: string; eventStartsAt: Date }>>;
  findByCode(tx: Tx, code: string, opts: { forUpdate: boolean }): Promise<TicketRecord | null>; // F04
}

/** P-F03-3 — únicas transições permitidas (states.md §4). Retornam true se a linha mudou. */
export interface TicketTransitions {
  /** T1/T2. Só altera ticket 'pending' de evento não cancelado. */
  applyGatewayResult(tx: Tx, ticketId: string, outcome: 'approve' | 'decline'): Promise<boolean>;
  /** T3/T4 — registrado como EventCancelledHandler. Retorna contagens. */
  cancelEventTickets(tx: Tx, eventId: string): Promise<{ refunded: number; cancelled: number }>;
  /** T5 — usado por F04. */
  markCheckedIn(tx: Tx, ticketId: string): Promise<boolean>;
}
```

## 5. Pagamentos (F03) — `P-F03-5`

```ts
/** Porta do gateway. O simulador é a única implementação no MVP (RNF05). */
export interface PaymentGateway {
  /** Decide resultado e atraso a partir do cartão. Chamado DENTRO da tx da compra. Não guarda o cartão. */
  schedule(cardNumber: string): { outcome: 'approve' | 'decline'; delayMs: number; cardLast4: string };
}
/** Regras (PRD F03): final 0001 approve 2–5s; 0002 decline 2–5s; 0003 approve 30–40s;
 *  0004 decline 30–40s; demais decline 2–5s. delayMs = uniforme no intervalo × GATEWAY_DELAY_SCALE. */

export interface PaymentWorker {
  start(): void;                       // loop: a cada WORKER_POLL_MS processa jobs vencidos
  stop(): Promise<void>;               // aguarda o lote corrente (usado no shutdown e testes)
  /** Processa até `limit` jobs vencidos; retorna quantos foram done/discarded. Usado em testes. */
  runOnce(limit?: number): Promise<{ done: number; discarded: number }>;
}
```

## 6. Check-in e painel (F04) — `P-F04-*`

```ts
export const CHECKIN_MESSAGES = {
  invalid:      'Ingresso inválido para este evento',
  cancelled:    'Evento cancelado',
  notConfirmed: 'Ingresso não confirmado',
  alreadyUsed:  'Ingresso já utilizado',
  ok:           'Entrada liberada',
} as const;                                            // textos FIXOS (R10)
export type CheckinOutcome = keyof typeof CHECKIN_MESSAGES;

export interface CheckinResult { outcome: CheckinOutcome; message: (typeof CHECKIN_MESSAGES)[CheckinOutcome]; ticketId?: string }

export interface CheckinService {
  /** Evento de outro dono ⇒ DomainError('not_found') (R13) — antes de avaliar o código. */
  checkIn(ctx: OrganizerContext, eventId: string, code: string): Promise<CheckinResult>;
}

export interface DashboardMetrics {
  confirmed: number;      // status confirmed (inclui checked-in)
  pending: number;        // status pending
  checkIns: number;       // confirmed AND checked_in
  availableSeats: number; // computeAvailableSeats (0 se cancelado)
  revenueCents: number;   // SUM(price_cents) dos confirmed — preço histórico
  refunded: number;       // status refunded
}
export interface DashboardService {
  getMetrics(ctx: OrganizerContext, eventId: string): Promise<DashboardMetrics>; // not_found se não é dono
}
```

## 7. Partner API (F05) — `P-F05-1`

```ts
export interface PartnerKeyService {
  /** SHA-256 da chave → registro não revogado; null caso contrário. */
  authenticate(rawKey: string | undefined): Promise<{ partnerKeyId: string } | null>;
}
```

O corpo da compra é validado por `partnerPurchaseBodySchema` (§1.1). As rotas e os payloads estão em [partner-api.md](partner-api.md). O módulo `partner-api` **não** contém SQL de tickets nem de eventos. Ele usa somente `EventService.listPublic`, `PurchaseService.purchase` e `TicketService.getById`.

## 8. Composição (`src/main.ts`, B0)

```ts
const db = createDb(config.databaseUrl);
const clock = systemClock;
const identity = createIdentityModule({ db, clock });
const events = createEventsModule({ db, clock });                          // expõe registry onEventCancelled
const tickets = createTicketsModule({ db, clock, events, gateway: createGatewaySimulator(config) });
events.registry.onEventCancelled((tx, ev) => tickets.transitions.cancelEventTickets(tx, ev.id).then(() => {}));
const worker = createPaymentWorker({ db, clock, transitions: tickets.transitions, events, config });
const checkin = createCheckinModule({ db, events, tickets });
const dashboard = createDashboardModule({ db, events });
const partner = createPartnerApiModule({ db, events, tickets });
// registerRoutes(app, …) de cada módulo; worker.start() se WORKER_ENABLED !== 'false'
```

Na Wave 1, F02 é implementada sem F03. O registro `onEventCancelled` fica vazio, e o cancelamento só muda o evento. Na Wave 2, F03 adiciona a linha de registro acima.

## 9. Exemplos de uso entre módulos

```ts
// F05 chamando o MESMO serviço da vitrine
const result = await tickets.purchase.purchase({
  channel: 'partner', eventId, partnerKeyId, buyerEmail: body.buyerEmail, cardNumber: body.cardNumber,
});
// → { ticketId: '6f1c…', code: 'CAT-7KQ2-M9XD', status: 'pending' }

// F04 calculando vagas com a fonte única
const seats = computeAvailableSeats(ev.capacity, await seatsQ.countOccupiedSeats(db, ev.id), ev.status);
```
