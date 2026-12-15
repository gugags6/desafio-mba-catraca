// Contrato F02 — Event Management (docs/architecture/contracts.md §3). Congelado para a Wave 1.
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Db, Tx } from '../db/index.ts';
import type { SafeHtml } from '../http/html.ts';
import type { OrganizerContext } from './identity.ts';

export type EventStatus = 'draft' | 'published' | 'cancelled';

/** P-F02-5 */
export interface EventRecord {
  id: string;
  ownerId: string;
  name: string;
  venue: string;
  startsAt: Date;
  capacity: number;
  /** Preço VIGENTE (vale só para compras futuras — R03). */
  priceCents: number;
  status: EventStatus;
  publishedAt: Date | null;
  cancelledAt: Date | null;
}

/** Vitrine e API: inclui availableSeats calculado (R05). */
export interface PublicEvent {
  id: string;
  name: string;
  venue: string;
  startsAt: Date;
  priceCents: number;
  availableSeats: number;
}

export interface EventInput {
  name: string;
  venue: string;
  startsAt: Date;
  capacity: number;
  priceCents: number;
}

/**
 * P-F02-1. Métodos de gestão filtram por owner_id = ctx.userId na própria consulta;
 * evento de outro dono ⇒ DomainError('not_found'), idêntico a inexistente (R13, D03).
 */
export interface EventService {
  create(ctx: OrganizerContext, input: EventInput): Promise<EventRecord>;
  update(ctx: OrganizerContext, eventId: string, input: EventInput): Promise<EventRecord>;
  publish(ctx: OrganizerContext, eventId: string): Promise<EventRecord>;
  cancel(ctx: OrganizerContext, eventId: string): Promise<EventRecord>;
  getForOwner(ctx: OrganizerContext, eventId: string): Promise<EventRecord & { availableSeats: number }>;
  listForOwner(ctx: OrganizerContext): Promise<Array<EventRecord & { availableSeats: number }>>;
  listPublic(): Promise<PublicEvent[]>;
  getPublic(eventId: string): Promise<PublicEvent | null>;
}

/**
 * P-F02-2 — FONTE ÚNICA de R05:
 * `status === 'cancelled' ? 0 : Math.max(0, capacity - occupied)`. Implementada por F02.
 */
export type ComputeAvailableSeats = (capacity: number, occupied: number, status: EventStatus) => number;

export interface SeatQueries {
  /** count(*) de tickets do evento com status IN ('pending','confirmed'). */
  countOccupiedSeats(tx: Tx | Db, eventId: string): Promise<number>;
  /** SELECT … FROM events WHERE id = $1 FOR UPDATE. */
  lockEventForUpdate(tx: Tx, eventId: string): Promise<EventRecord | null>;
  /** SELECT … FROM events WHERE id = $1 FOR SHARE. */
  lockEventForShare(tx: Tx, eventId: string): Promise<EventRecord | null>;
}

/** P-F02-3 — roda DENTRO da tx do cancelamento; exceção ⇒ ROLLBACK total (F02-AC12). */
export type EventCancelledHandler = (tx: Tx, event: EventRecord) => Promise<void>;
export interface EventCancellationRegistry {
  onEventCancelled(handler: EventCancelledHandler): void;
}

/**
 * P-F02-4 — áreas de extensão das páginas de F02 (Sessão 4). Seções são renderizadas na ordem de registro.
 * F03 adiciona o formulário de compra no detalhe público; F04 adiciona painel e check-in na gestão.
 */
export interface PublicDetailSectionInput {
  event: PublicEvent;
  request: FastifyRequest;
}
export interface ManagementSectionInput {
  event: EventRecord & { availableSeats: number };
  request: FastifyRequest;
}
export interface EventPages {
  addPublicDetailSection(render: (input: PublicDetailSectionInput) => SafeHtml | Promise<SafeHtml>): void;
  addManagementSection(render: (input: ManagementSectionInput) => SafeHtml | Promise<SafeHtml>): void;
  /**
   * Renderiza a página de gestão de `eventId` para `request.auth` (organizador), aplicando o filtro de dono:
   * evento alheio/inexistente ⇒ 404 genérico. Usado por F04 para responder ao POST de check-in.
   */
  renderManagement(
    request: FastifyRequest,
    reply: FastifyReply,
    eventId: string,
    statusCode?: number,
  ): Promise<FastifyReply>;
  /** Re-renderiza o detalhe público (F03 usa para mostrar erro de compra com o status adequado). */
  renderPublicDetail(
    request: FastifyRequest,
    reply: FastifyReply,
    eventId: string,
    opts?: { statusCode?: number; notice?: SafeHtml },
  ): Promise<FastifyReply>;
}
