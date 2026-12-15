// F05 — plugin encapsulado `/api/partner` (P-F05-1) com as TRÊS rotas fixas do brief.
// Ordem: onRequest (X-Api-Key → 401) ANTES do parse do corpo → corpo (422) → evento (404) → vaga (409) → 202.
// Parsers, hook e error handler valem só neste escopo; as rotas web não são afetadas.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { EventService } from '../../shared/contracts/events.ts';
import { PARTNER_ERRORS, type PartnerKeyService } from '../../shared/contracts/partner.ts';
import type { PurchaseService, TicketService } from '../../shared/contracts/tickets.ts';
import { partnerPurchaseBodySchema } from '../../shared/contracts/validation.ts';
import { isDomainError } from '../../shared/errors.ts';
import { toEventDto, toPurchaseResponse, toTicketDto } from './dto.ts';

interface Deps {
  keys: PartnerKeyService;
  events: Pick<EventService, 'listPublic'>;
  purchase: PurchaseService;
  tickets: Pick<TicketService, 'getById'>;
}

type ErrorKey = keyof typeof PARTNER_ERRORS;

function sendError(reply: FastifyReply, key: ErrorKey): FastifyReply {
  const e = PARTNER_ERRORS[key];
  return reply.code(e.status).type('application/json; charset=utf-8').send(e.body);
}

/** partnerKeyId autenticado desta requisição (só dentro do escopo). */
const authenticated = new WeakMap<FastifyRequest, string>();

/** Corpo cru → objeto JSON, ou null se não for `application/json` válido (A14: tudo isso é 422). */
function parseJsonBody(request: FastifyRequest): unknown | null {
  const type = String(request.headers['content-type'] ?? '')
    .split(';')[0]
    ?.trim()
    .toLowerCase();
  if (type !== 'application/json' || typeof request.body !== 'string') return null;
  try {
    return JSON.parse(request.body);
  } catch {
    return null;
  }
}

export function partnerApiPlugin(deps: Deps) {
  return async function plugin(scope: FastifyInstance): Promise<void> {
    // Corpo sempre como texto: o handler decide (evita os 400/415 padrão do Fastify).
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser('*', { parseAs: 'string' }, (_req, body, done) => done(null, body));

    scope.addHook('onRequest', async (request, reply) => {
      const header = request.headers['x-api-key'];
      const auth = await deps.keys.authenticate(typeof header === 'string' ? header : undefined);
      if (!auth) return sendError(reply, 'unauthorized');
      authenticated.set(request, auth.partnerKeyId);
    });

    scope.setErrorHandler((err, request, reply) => {
      if (isDomainError(err, 'validation_failed')) return sendError(reply, 'invalidRequest');
      if (isDomainError(err, 'event_not_available')) return sendError(reply, 'eventNotAvailable');
      if (isDomainError(err, 'sold_out')) return sendError(reply, 'soldOut');
      const code = (err as { code?: unknown }).code;
      // Falhas de corpo do próprio Fastify (tamanho, media type, parse) também são corpo inválido.
      if (typeof code === 'string' && code.startsWith('FST_ERR_CTP_'))
        return sendError(reply, 'invalidRequest');
      request.log.error({ err }, 'erro inesperado na API de parceiros');
      return reply.code(500).type('application/json; charset=utf-8').send({ error: 'internal_error' });
    });

    scope.get('/events', async (_request, reply) => {
      const list = await deps.events.listPublic(); // só published; availableSeats pela fonte única R05
      return reply.code(200).type('application/json; charset=utf-8').send(list.map(toEventDto));
    });

    scope.post<{ Params: { eventId: string } }>('/events/:eventId/purchases', async (request, reply) => {
      const parsed = partnerPurchaseBodySchema.safeParse(parseJsonBody(request));
      if (!parsed.success) return sendError(reply, 'invalidRequest');
      const partnerKeyId = authenticated.get(request);
      if (!partnerKeyId) return sendError(reply, 'unauthorized'); // defensivo: o hook já garantiu
      // O MESMO serviço da vitrine (F05-AC11): UUID, estado do evento, lotação e outbox ficam em F03.
      const result = await deps.purchase.purchase({
        channel: 'partner',
        eventId: request.params.eventId,
        partnerKeyId,
        buyerEmail: parsed.data.buyerEmail,
        cardNumber: parsed.data.cardNumber,
      });
      return reply.code(202).type('application/json; charset=utf-8').send(toPurchaseResponse(result));
    });

    scope.get<{ Params: { ticketId: string } }>('/tickets/:ticketId', async (request, reply) => {
      const ticket = await deps.tickets.getById(request.params.ticketId); // não UUID → null
      if (!ticket) return sendError(reply, 'ticketNotFound');
      return reply.code(200).type('application/json; charset=utf-8').send(toTicketDto(ticket));
    });
  };
}
