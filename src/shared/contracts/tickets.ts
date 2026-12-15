// Contrato F03 — Purchase & Ticket Lifecycle (docs/architecture/contracts.md §4–5).
import type { Tx } from '../db/index.ts';
import type { ParticipantContext } from './identity.ts';

export type TicketStatus = 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'refunded';
export type Channel = 'web' | 'partner';

/** P-F03-6 */
export interface TicketRecord {
  id: string;
  eventId: string;
  code: string;
  status: TicketStatus;
  /** Preço HISTÓRICO gravado na compra; nunca é atualizado (R03, R12). */
  priceCents: number;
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

export interface PurchaseResult {
  ticketId: string;
  code: string;
  status: 'pending';
}

/** P-F03-1 — ÚNICO caminho de compra (web e partner). Erros: validation_failed → event_not_available → sold_out. */
export interface PurchaseService {
  purchase(req: PurchaseRequest): Promise<PurchaseResult>;
}

/** P-F03-2 */
export interface TicketService {
  getById(ticketId: string): Promise<TicketRecord | null>;
  listForParticipant(
    ctx: ParticipantContext,
  ): Promise<Array<TicketRecord & { eventName: string; eventStartsAt: Date }>>;
  findByCode(tx: Tx, code: string, opts: { forUpdate: boolean }): Promise<TicketRecord | null>;
}

/** P-F03-3 — únicas transições permitidas (states.md §4). Retornam true se a linha mudou. */
export interface TicketTransitions {
  applyGatewayResult(tx: Tx, ticketId: string, outcome: 'approve' | 'decline'): Promise<boolean>;
  cancelEventTickets(tx: Tx, eventId: string): Promise<{ refunded: number; cancelled: number }>;
  markCheckedIn(tx: Tx, ticketId: string): Promise<boolean>;
}

/** Porta do gateway (simulador é a única implementação no MVP — RNF05). */
export interface PaymentGateway {
  schedule(cardNumber: string): { outcome: 'approve' | 'decline'; delayMs: number; cardLast4: string };
}

export interface PaymentWorker {
  start(): void;
  stop(): Promise<void>;
  runOnce(limit?: number): Promise<{ done: number; discarded: number }>;
}
