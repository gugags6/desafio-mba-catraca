// F03 — PurchaseService (P-F03-1): ÚNICO caminho de compra (web e partner). concurrency-and-gateway.md §1.1.
//
//   fora da tx:  validação (cartão 16 dígitos, e-mail, UUID) → gateway.schedule (decisão pura)
//   BEGIN (READ COMMITTED)
//     1. SELECT … FROM events WHERE id = $1 FOR UPDATE      ← mutex por evento (R07)
//     2. count(pending + confirmed) em OUTRO statement      ← snapshot novo enxerga commits anteriores
//     3. INSERT tickets (pending, price_cents lido sob lock) ← R03 / R06
//     4. INSERT payment_jobs (available_at = now() + atraso) ← outbox na MESMA tx
//   COMMIT → resposta imediata { ticketId, code, status: 'pending' } (sem esperar o gateway)
import type { ComputeAvailableSeats, SeatQueries } from '../../shared/contracts/events.ts';
import type { PaymentGateway, PurchaseService } from '../../shared/contracts/tickets.ts';
import { buyerEmailSchema, cardNumberSchema, uuidSchema } from '../../shared/contracts/validation.ts';
import type { Db, Tx } from '../../shared/db/index.ts';
import { DomainError } from '../../shared/errors.ts';
import { generateTicketCode } from './code.ts';
import type { NewTicket, TicketsRepository } from './repository.ts';

export const PURCHASE_MESSAGES = {
  cardNumber: 'Informe um cartão com exatamente 16 dígitos.',
  buyerEmail: 'Informe um e-mail válido.',
  notAvailable: 'Este evento não está disponível para compra.',
  soldOut: 'Ingressos esgotados.',
} as const;

const MAX_CODE_ATTEMPTS = 5;

function isCodeCollision(err: unknown): boolean {
  const e = err as { code?: string; constraint?: string } | null;
  return e?.code === '23505' && e.constraint === 'tickets_code_key';
}

/** INSERT com retry de código sob SAVEPOINT: a colisão não aborta a transação (nem solta o lock). */
async function insertWithUniqueCode(
  repo: TicketsRepository,
  tx: Tx,
  ticket: Omit<NewTicket, 'code'>,
  newCode: () => string,
): Promise<{ id: string; code: string }> {
  for (let attempt = 1; ; attempt++) {
    await tx.query('SAVEPOINT ticket_code');
    try {
      const row = await repo.insertTicket(tx, { ...ticket, code: newCode() });
      await tx.query('RELEASE SAVEPOINT ticket_code');
      return row;
    } catch (err) {
      await tx.query('ROLLBACK TO SAVEPOINT ticket_code');
      if (!isCodeCollision(err) || attempt >= MAX_CODE_ATTEMPTS) throw err;
    }
  }
}

export function createPurchaseService(deps: {
  db: Db;
  repo: TicketsRepository;
  seats: SeatQueries;
  computeAvailableSeats: ComputeAvailableSeats;
  gateway: PaymentGateway;
  newCode?: () => string;
}): PurchaseService {
  const { db, repo, seats, computeAvailableSeats, gateway } = deps;
  const newCode = deps.newCode ?? generateTicketCode;

  return {
    async purchase(req) {
      // 1) Validação ANTES de qualquer escrita (F03-AC03). Ordem: validation → not_available → sold_out.
      const fields: Record<string, string> = {};
      const email = buyerEmailSchema.safeParse(req.buyerEmail);
      const card = cardNumberSchema.safeParse(req.cardNumber);
      if (!email.success) fields.buyerEmail = PURCHASE_MESSAGES.buyerEmail;
      if (!card.success) fields.cardNumber = PURCHASE_MESSAGES.cardNumber;
      if (!email.success || !card.success) {
        throw new DomainError('validation_failed', 'Dados de compra inválidos.', fields);
      }
      if (!uuidSchema.safeParse(req.eventId).success) {
        throw new DomainError('event_not_available', PURCHASE_MESSAGES.notAvailable);
      }

      // 2) Decisão do gateway: pura, sem I/O (nenhuma espera dentro da transação).
      const decision = gateway.schedule(card.data);

      // 3) Transação de reserva.
      return db.withTransaction(async (tx) => {
        const event = await seats.lockEventForUpdate(tx, req.eventId);
        if (event?.status !== 'published') {
          throw new DomainError('event_not_available', PURCHASE_MESSAGES.notAvailable);
        }
        const occupied = await seats.countOccupiedSeats(tx, event.id);
        if (computeAvailableSeats(event.capacity, occupied, event.status) <= 0) {
          throw new DomainError('sold_out', PURCHASE_MESSAGES.soldOut);
        }
        const ticket = await insertWithUniqueCode(
          repo,
          tx,
          {
            eventId: event.id,
            priceCents: event.priceCents, // preço vigente lido SOB LOCK (R03)
            channel: req.channel,
            buyerEmail: email.data,
            buyerUserId: req.channel === 'web' ? req.buyer.userId : null,
            partnerKeyId: req.channel === 'partner' ? req.partnerKeyId : null,
          },
          newCode,
        );
        await repo.insertPaymentJob(tx, {
          ticketId: ticket.id,
          cardLast4: decision.cardLast4,
          outcome: decision.outcome,
          delayMs: decision.delayMs,
        });
        return { ticketId: ticket.id, code: ticket.code, status: 'pending' as const };
      });
    },
  };
}
