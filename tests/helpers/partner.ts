// F05 — helpers da API de parceiros: requisições com X-Api-Key pela app real.
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { config } from './tickets.ts';

export const KEY = config.PARTNER_API_KEY_SEED;
export const NO_KEY = Symbol('sem header');

export interface ApiOpts {
  key?: string | typeof NO_KEY;
  /** objeto → JSON.stringify; string → enviada crua */
  body?: unknown;
  contentType?: string | null;
}

export function api(
  app: FastifyInstance,
  method: 'GET' | 'POST',
  url: string,
  opts: ApiOpts = {},
): Promise<LightMyRequestResponse> {
  const headers: Record<string, string> = {};
  const key = opts.key ?? KEY;
  if (key !== NO_KEY) headers['x-api-key'] = key;
  let payload: string | undefined;
  if (opts.body !== undefined) {
    payload = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
    if (opts.contentType !== null) headers['content-type'] = opts.contentType ?? 'application/json';
  }
  return app.inject({ method, url, headers, payload });
}

export function buyApi(
  app: FastifyInstance,
  eventId: string,
  cardNumber: string,
  buyerEmail = 'api@example.com',
) {
  return api(app, 'POST', `/api/partner/events/${eventId}/purchases`, { body: { buyerEmail, cardNumber } });
}

export function getTicket(app: FastifyInstance, ticketId: string, key?: string | typeof NO_KEY) {
  return api(app, 'GET', `/api/partner/tickets/${ticketId}`, { key });
}
