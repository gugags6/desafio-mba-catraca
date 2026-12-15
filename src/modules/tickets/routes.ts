// F03 — rotas web: POST /events/:id/purchase e GET /my-tickets (spec §4).
import formbody from '@fastify/formbody';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { EventPages } from '../../shared/contracts/events.ts';
import type { AuthGuards, ParticipantContext } from '../../shared/contracts/identity.ts';
import type { PurchaseService, TicketService } from '../../shared/contracts/tickets.ts';
import { isDomainError } from '../../shared/errors.ts';
import { notFoundPage, sendPage } from '../../shared/http/html.ts';
import { myTicketsPage, purchaseError } from './pages.ts';
import { PURCHASE_MESSAGES } from './purchase.ts';

interface RouteDeps {
  purchase: PurchaseService;
  tickets: TicketService;
  pages: EventPages;
  guards: AuthGuards;
}

type IdParams = { Params: { id: string } };

function field(body: unknown, key: string): string {
  const v = typeof body === 'object' && body !== null ? (body as Record<string, unknown>)[key] : undefined;
  return typeof v === 'string' ? v : '';
}

export function registerTicketRoutes(
  app: FastifyInstance,
  { purchase, tickets, pages, guards }: RouteDeps,
): void {
  app.register(async (scope) => {
    if (!scope.hasContentTypeParser('application/x-www-form-urlencoded')) await scope.register(formbody);

    /** Visitante volta ao DETALHE do evento após o login (não à URL do POST). Papel: guarda de F01. */
    const visitorToEventPage: preHandlerHookHandler = async (request, reply) => {
      if (!request.auth) {
        const { id } = request.params as { id: string };
        return reply.redirect(`/login?next=${encodeURIComponent(`/events/${id}`)}`, 303);
      }
    };

    scope.post<IdParams>(
      '/events/:id/purchase',
      { preHandler: [visitorToEventPage, guards.requireRole('participant')] },
      async (request, reply) => {
        const buyer = request.auth as ParticipantContext;
        const { id } = request.params;
        try {
          const result = await purchase.purchase({
            channel: 'web',
            eventId: id,
            buyer,
            buyerEmail: field(request.body, 'buyerEmail'),
            cardNumber: field(request.body, 'cardNumber'),
          });
          return reply.redirect(`/my-tickets?highlight=${result.ticketId}`, 303);
        } catch (err) {
          if (isDomainError(err, 'validation_failed')) {
            const messages = Object.values(err.fields ?? {});
            return pages.renderPublicDetail(request, reply, id, {
              statusCode: 422,
              notice: purchaseError('validation_failed', messages),
            });
          }
          if (isDomainError(err, 'sold_out')) {
            return pages.renderPublicDetail(request, reply, id, {
              statusCode: 409,
              notice: purchaseError('sold_out', [PURCHASE_MESSAGES.soldOut]),
            });
          }
          if (isDomainError(err, 'event_not_available')) return sendPage(reply, 404, notFoundPage());
          throw err;
        }
      },
    );

    scope.get('/my-tickets', { preHandler: guards.requireRole('participant') }, async (request, reply) => {
      const ctx = request.auth as ParticipantContext;
      const highlight = (request.query as Record<string, unknown> | undefined)?.highlight;
      const list = await tickets.listForParticipant(ctx);
      return sendPage(reply, 200, myTicketsPage(ctx, list, typeof highlight === 'string' ? highlight : null));
    });
  });
}
