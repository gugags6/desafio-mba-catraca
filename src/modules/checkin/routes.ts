// F04 — POST /organizer/events/:id/checkin e a seção "Check-in" da página de gestão (P-F02-4).
// O resultado volta na própria página de gestão (renderManagement de F02) com status 200 para os 5 resultados
// de negócio; evento alheio ou inexistente → 404 genérico, sem painel nem resultado.
import formbody from '@fastify/formbody';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { CheckinResult, CheckinService } from '../../shared/contracts/checkin-dashboard.ts';
import type { EventPages, ManagementSectionInput } from '../../shared/contracts/events.ts';
import type { AuthGuards, OrganizerContext } from '../../shared/contracts/identity.ts';
import { isDomainError } from '../../shared/errors.ts';
import { html, notFoundPage, type SafeHtml, sendPage } from '../../shared/http/html.ts';

/** Resultado do check-in desta requisição, lido pela seção ao re-renderizar a gestão. */
const results = new WeakMap<FastifyRequest, CheckinResult>();

export function checkinSection({ event, request }: ManagementSectionInput): SafeHtml {
  const result = results.get(request);
  return html`<section data-checkin>
  <h2>Check-in</h2>
  ${result ? html`<p data-checkin-result="${result.outcome}">${result.message}</p>` : null}
  <form method="post" action="/organizer/events/${event.id}/checkin" data-checkin-form autocomplete="off">
    <label>Código do ingresso <input name="code" placeholder="CAT-XXXX-XXXX" autofocus></label>
    <button type="submit">Validar entrada</button>
  </form>
</section>`;
}

export function registerCheckinRoutes(
  app: FastifyInstance,
  deps: { service: CheckinService; pages: EventPages; guards: AuthGuards },
): void {
  const { service, pages, guards } = deps;
  app.register(async (scope) => {
    if (!scope.hasContentTypeParser('application/x-www-form-urlencoded')) await scope.register(formbody);
    scope.post<{ Params: { id: string } }>(
      '/organizer/events/:id/checkin',
      { preHandler: guards.requireRole('organizer') },
      async (request, reply) => {
        const body = request.body as Record<string, unknown> | undefined;
        const code = typeof body?.code === 'string' ? body.code : '';
        try {
          const result = await service.checkIn(request.auth as OrganizerContext, request.params.id, code);
          results.set(request, result);
          return pages.renderManagement(request, reply, request.params.id, 200);
        } catch (err) {
          if (isDomainError(err, 'not_found')) return sendPage(reply, 404, notFoundPage());
          throw err;
        }
      },
    );
  });
}
