// F02 — páginas (HTML no servidor, sempre via `html` com escape) e EventPages (P-F02-4).
import type { FastifyReply, FastifyRequest } from 'fastify';
import type {
  EventPages,
  EventRecord,
  EventService,
  ManagementSectionInput,
  PublicDetailSectionInput,
  PublicEvent,
} from '../../shared/contracts/events.ts';
import type { AuthContext, OrganizerContext } from '../../shared/contracts/identity.ts';
import { isDomainError } from '../../shared/errors.ts';
import { html, layout, notFoundPage, type SafeHtml, sendPage } from '../../shared/http/html.ts';
import {
  type EventField,
  type FieldErrors,
  formatDateTime,
  formatPrice,
  toLocalInput,
  toPriceInput,
} from './validation.ts';

type ManagedEvent = EventRecord & { availableSeats: number };

const STATUS_LABEL: Record<EventRecord['status'], string> = {
  draft: 'Rascunho',
  published: 'Publicado',
  cancelled: 'Cancelado',
};

// ---------- vitrine ----------
export function showcasePage(auth: AuthContext | null, events: PublicEvent[]): string {
  const items = events.map(
    (
      e,
    ) => html`<article data-event-id="${e.id}" data-available-seats="${e.availableSeats}" data-event-price-cents="${e.priceCents}">
  <h2><a href="/events/${e.id}">${e.name}</a></h2>
  <p>${formatDateTime(e.startsAt)} · ${e.venue}</p>
  <p>${formatPrice(e.priceCents)} · ${e.availableSeats > 0 ? html`${e.availableSeats} vagas` : 'Esgotado'}</p>
</article>`,
  );
  return layout({
    title: 'Vitrine',
    auth,
    body: html`<h1 data-page="showcase">Eventos</h1>
${events.length ? items : html`<p data-empty>Nenhum evento disponível no momento.</p>`}`,
  });
}

export function publicDetailPage(
  auth: AuthContext | null,
  e: PublicEvent,
  sections: SafeHtml[],
  notice?: SafeHtml,
): string {
  return layout({
    title: e.name,
    auth,
    body: html`<section data-event-id="${e.id}" data-available-seats="${e.availableSeats}" data-event-price-cents="${e.priceCents}">
  <h1 data-page="event-detail">${e.name}</h1>
  <p>${formatDateTime(e.startsAt)} · ${e.venue}</p>
  <p>Preço: ${formatPrice(e.priceCents)}</p>
  <p>Vagas disponíveis: ${e.availableSeats}</p>
</section>
${notice ?? null}
${sections}`,
  });
}

// ---------- organizador ----------
export function ownerListPage(auth: AuthContext, events: ManagedEvent[]): string {
  const rows = events.map(
    (e) => html`<li data-event-id="${e.id}" data-event-status="${e.status}">
  <a href="/organizer/events/${e.id}">${e.name}</a> · ${formatDateTime(e.startsAt)} · ${STATUS_LABEL[e.status]}
  · ${e.availableSeats}/${e.capacity} vagas
</li>`,
  );
  return layout({
    title: 'Meus eventos',
    auth,
    body: html`<h1 data-page="organizer-events">Meus eventos</h1>
<p><a href="/organizer/events/new">Criar evento</a></p>
${events.length ? html`<ul>${rows}</ul>` : html`<p data-empty>Você ainda não criou eventos.</p>`}`,
  });
}

export function managementPage(
  auth: AuthContext,
  e: ManagedEvent,
  sections: SafeHtml[],
  notice?: SafeHtml,
): string {
  const actions = html`<div data-actions>
  ${e.status !== 'cancelled' ? html`<a href="/organizer/events/${e.id}/edit">Editar</a>` : null}
  ${
    e.status === 'draft'
      ? html`<form method="post" action="/organizer/events/${e.id}/publish"><button type="submit">Publicar</button></form>`
      : null
  }
  ${
    e.status !== 'cancelled'
      ? html`<form method="post" action="/organizer/events/${e.id}/cancel"
      onsubmit="return confirm('Cancelar o evento? Esta ação é irreversível.')"><button type="submit">Cancelar evento</button></form>`
      : null
  }
</div>`;
  return layout({
    title: `Gestão · ${e.name}`,
    auth,
    body: html`<section data-event-id="${e.id}" data-event-status="${e.status}" data-available-seats="${e.availableSeats}" data-event-price-cents="${e.priceCents}" data-capacity="${e.capacity}">
  <h1 data-page="event-management">${e.name}</h1>
  <dl>
    <dt>Status</dt><dd>${STATUS_LABEL[e.status]}</dd>
    <dt>Início</dt><dd>${formatDateTime(e.startsAt)}</dd>
    <dt>Local</dt><dd>${e.venue}</dd>
    <dt>Lotação</dt><dd>${e.capacity}</dd>
    <dt>Preço vigente</dt><dd>${formatPrice(e.priceCents)}</dd>
    <dt>Vagas disponíveis</dt><dd>${e.availableSeats}</dd>
  </dl>
</section>
${notice ?? null}
${actions}
${sections}
<p><a href="/organizer/events">Voltar para meus eventos</a></p>`,
  });
}

export interface EventFormValues {
  name?: string;
  venue?: string;
  startsAt?: string;
  capacity?: string;
  price?: string;
}

function fieldError(field: EventField, errors: FieldErrors): SafeHtml | null {
  const message = errors[field];
  return message ? html`<p class="field-error" data-field-error="${field}">${message}</p>` : null;
}

export function eventFormPage(
  auth: AuthContext,
  opts: { eventId?: string; values?: EventFormValues; errors?: FieldErrors },
): string {
  const { eventId, values = {}, errors = {} } = opts;
  const action = eventId ? `/organizer/events/${eventId}` : '/organizer/events';
  return layout({
    title: eventId ? 'Editar evento' : 'Criar evento',
    auth,
    body: html`<h1 data-page="${eventId ? 'event-edit' : 'event-new'}">${eventId ? 'Editar evento' : 'Criar evento'}</h1>
<form method="post" action="${action}" novalidate>
  <label>Nome <input name="name" value="${values.name ?? ''}" maxlength="120" required></label>
  ${fieldError('name', errors)}
  <label>Local <input name="venue" value="${values.venue ?? ''}" maxlength="200" required></label>
  ${fieldError('venue', errors)}
  <label>Início (horário de Brasília) <input name="startsAt" type="datetime-local" value="${values.startsAt ?? ''}" required></label>
  ${fieldError('startsAt', errors)}
  <label>Lotação <input name="capacity" type="number" min="1" step="1" value="${values.capacity ?? ''}" required></label>
  ${fieldError('capacity', errors)}
  <label>Preço (R$) <input name="price" inputmode="decimal" value="${values.price ?? ''}" required></label>
  ${fieldError('price', errors)}
  <button type="submit">Salvar</button>
</form>
<p><a href="${eventId ? `/organizer/events/${eventId}` : '/organizer/events'}">Voltar</a></p>`,
  });
}

export function formValuesFromEvent(e: EventRecord): EventFormValues {
  return {
    name: e.name,
    venue: e.venue,
    startsAt: toLocalInput(e.startsAt),
    capacity: String(e.capacity),
    price: toPriceInput(e.priceCents),
  };
}

export function formValuesFromBody(body: unknown): EventFormValues {
  const b = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const s = (k: string) => (typeof b[k] === 'string' ? (b[k] as string) : '');
  return {
    name: s('name'),
    venue: s('venue'),
    startsAt: s('startsAt'),
    capacity: s('capacity'),
    price: s('price'),
  };
}

/** 409 para operação inválida no estado atual (evento do próprio organizador). */
export function conflictPage(auth: AuthContext, eventId: string, message: string): string {
  return layout({
    title: 'Operação não permitida',
    auth,
    body: html`<h1 data-page="event-conflict">Operação não permitida</h1>
<p data-event-error>${message}</p>
<p><a href="/organizer/events/${eventId}">Voltar para a gestão do evento</a></p>`,
  });
}

// ---------- EventPages (P-F02-4) ----------
export interface EventPagesImpl extends EventPages {
  publicSections(input: PublicDetailSectionInput): Promise<SafeHtml[]>;
  managementSections(input: ManagementSectionInput): Promise<SafeHtml[]>;
}

export function createEventPages(service: EventService): EventPagesImpl {
  const publicRenderers: Array<(input: PublicDetailSectionInput) => SafeHtml | Promise<SafeHtml>> = [];
  const managementRenderers: Array<(input: ManagementSectionInput) => SafeHtml | Promise<SafeHtml>> = [];

  const impl: EventPagesImpl = {
    addPublicDetailSection(render) {
      publicRenderers.push(render);
    },
    addManagementSection(render) {
      managementRenderers.push(render);
    },
    async publicSections(input) {
      const out: SafeHtml[] = [];
      for (const r of publicRenderers) out.push(await r(input));
      return out;
    },
    async managementSections(input) {
      const out: SafeHtml[] = [];
      for (const r of managementRenderers) out.push(await r(input));
      return out;
    },

    async renderManagement(request: FastifyRequest, reply: FastifyReply, eventId: string, statusCode = 200) {
      const auth = request.auth;
      // Defesa em profundidade: as rotas /organizer já exigem o papel (hook de escopo).
      if (auth?.role !== 'organizer') return sendPage(reply, 404, notFoundPage());
      try {
        const event = await service.getForOwner(auth as OrganizerContext, eventId);
        const sections = await impl.managementSections({ event, request });
        return sendPage(reply, statusCode, managementPage(auth, event, sections));
      } catch (err) {
        if (isDomainError(err, 'not_found')) return sendPage(reply, 404, notFoundPage());
        throw err;
      }
    },

    async renderPublicDetail(request, reply, eventId, opts = {}) {
      const event = await service.getPublic(eventId);
      if (!event) return sendPage(reply, 404, notFoundPage());
      const sections = await impl.publicSections({ event, request });
      return sendPage(
        reply,
        opts.statusCode ?? 200,
        publicDetailPage(request.auth, event, sections, opts.notice),
      );
    },
  };
  return impl;
}
