// F02 — rotas da vitrine e da área do organizador (web-routes.md §1–2, spec §4–5).
import formbody from '@fastify/formbody';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { EventService } from '../../shared/contracts/events.ts';
import type { AuthGuards, OrganizerContext } from '../../shared/contracts/identity.ts';
import { isDomainError } from '../../shared/errors.ts';
import { notFoundPage, sendPage } from '../../shared/http/html.ts';
import {
  conflictPage,
  type EventPagesImpl,
  eventFormPage,
  formValuesFromBody,
  formValuesFromEvent,
  ownerListPage,
  showcasePage,
} from './pages.ts';
import { EVENT_MESSAGES, type FieldErrors, parseEventForm } from './validation.ts';

interface RouteDeps {
  service: EventService;
  pages: EventPagesImpl;
  guards: AuthGuards;
}

type IdParams = { Params: { id: string } };

/** O hook de escopo garante papel organizador; aqui só se obtém o contexto tipado. */
function organizer(request: FastifyRequest): OrganizerContext {
  const auth = request.auth;
  if (auth?.role !== 'organizer') throw new Error('rota /organizer sem guarda de papel');
  return auth as OrganizerContext;
}

/** Registra o parser de formulário no escopo, sem colidir com outro registro herdado. */
async function ensureFormbody(scope: FastifyInstance): Promise<void> {
  if (!scope.hasContentTypeParser('application/x-www-form-urlencoded')) await scope.register(formbody);
}

export function registerEventRoutes(app: FastifyInstance, { service, pages, guards }: RouteDeps): void {
  // ---------- vitrine pública ----------
  app.register(async (scope) => {
    scope.get('/', async (request, reply) =>
      sendPage(reply, 200, showcasePage(request.auth, await service.listPublic())),
    );
    scope.get<IdParams>('/events/:id', async (request, reply) =>
      pages.renderPublicDetail(request, reply, request.params.id),
    );
  });

  // ---------- área do organizador: TODO o prefixo protegido por hook (security.md §1, camada 1) ----------
  app.register(
    async (scope) => {
      await ensureFormbody(scope);
      scope.addHook('preHandler', guards.requireRole('organizer'));

      /** Mapeia erros de domínio para HTTP. Erros de formulário re-renderizam com 422. */
      async function handleError(
        err: unknown,
        request: FastifyRequest,
        reply: FastifyReply,
        eventId: string,
        onInvalid?: (fields: FieldErrors) => FastifyReply,
      ): Promise<FastifyReply> {
        if (isDomainError(err, 'not_found')) return sendPage(reply, 404, notFoundPage());
        if (isDomainError(err, 'invalid_event_state')) {
          return sendPage(reply, 409, conflictPage(organizer(request), eventId, err.message));
        }
        if (
          onInvalid &&
          (isDomainError(err, 'validation_failed') || isDomainError(err, 'capacity_below_occupied'))
        ) {
          return onInvalid(err.fields ?? {});
        }
        throw err;
      }

      scope.get('/events', async (request, reply) => {
        const ctx = organizer(request);
        return sendPage(reply, 200, ownerListPage(ctx, await service.listForOwner(ctx)));
      });

      scope.get('/events/new', async (request, reply) =>
        sendPage(reply, 200, eventFormPage(organizer(request), {})),
      );

      scope.post('/events', async (request, reply) => {
        const ctx = organizer(request);
        const values = formValuesFromBody(request.body);
        const parsed = parseEventForm(request.body);
        if (!parsed.ok) return sendPage(reply, 422, eventFormPage(ctx, { values, errors: parsed.fields }));
        try {
          const event = await service.create(ctx, parsed.input);
          return reply.redirect(`/organizer/events/${event.id}`, 303);
        } catch (err) {
          if (isDomainError(err, 'validation_failed')) {
            return sendPage(reply, 422, eventFormPage(ctx, { values, errors: err.fields ?? {} }));
          }
          throw err;
        }
      });

      scope.get<IdParams>('/events/:id', async (request, reply) =>
        pages.renderManagement(request, reply, request.params.id),
      );

      scope.get<IdParams>('/events/:id/edit', async (request, reply) => {
        const ctx = organizer(request);
        const { id } = request.params;
        try {
          const event = await service.getForOwner(ctx, id);
          if (event.status === 'cancelled')
            return sendPage(reply, 409, conflictPage(ctx, id, EVENT_MESSAGES.cancelled));
          return sendPage(
            reply,
            200,
            eventFormPage(ctx, { eventId: id, values: formValuesFromEvent(event) }),
          );
        } catch (err) {
          return handleError(err, request, reply, id);
        }
      });

      scope.post<IdParams>('/events/:id', async (request, reply) => {
        const ctx = organizer(request);
        const { id } = request.params;
        const values = formValuesFromBody(request.body);
        const invalid = (errors: FieldErrors) =>
          sendPage(reply, 422, eventFormPage(ctx, { eventId: id, values, errors }));
        try {
          const parsed = parseEventForm(request.body);
          if (!parsed.ok) {
            // Posse e estado ANTES do 422: evento alheio/inexistente → 404 idêntico (R13); cancelado → 409.
            const event = await service.getForOwner(ctx, id);
            if (event.status === 'cancelled') {
              return sendPage(reply, 409, conflictPage(ctx, id, EVENT_MESSAGES.cancelled));
            }
            return invalid(parsed.fields);
          }
          await service.update(ctx, id, parsed.input);
          return reply.redirect(`/organizer/events/${id}`, 303);
        } catch (err) {
          return handleError(err, request, reply, id, invalid);
        }
      });

      scope.post<IdParams>('/events/:id/publish', async (request, reply) => {
        const { id } = request.params;
        try {
          await service.publish(organizer(request), id);
          return reply.redirect(`/organizer/events/${id}`, 303);
        } catch (err) {
          return handleError(err, request, reply, id);
        }
      });

      scope.post<IdParams>('/events/:id/cancel', async (request, reply) => {
        const { id } = request.params;
        try {
          await service.cancel(organizer(request), id);
          return reply.redirect(`/organizer/events/${id}`, 303);
        } catch (err) {
          return handleError(err, request, reply, id);
        }
      });
    },
    { prefix: '/organizer' },
  );
}
