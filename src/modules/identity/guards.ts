// F01 — hooks globais (sessão e Origin) e guardas P-F01-2 (contracts.md §2, security.md §1–2).
import type { FastifyReply, FastifyRequest, onRequestHookHandler, preHandlerHookHandler } from 'fastify';
import {
  type AuthGuards,
  type AuthService,
  type Role,
  SESSION_COOKIE,
} from '../../shared/contracts/identity.ts';
import { forbiddenPage, sendPage } from '../../shared/http/html.ts';

/** Token do cookie de sessão, se houver. */
export function readSessionToken(request: FastifyRequest): string | undefined {
  const header = request.headers.cookie;
  if (!header) return undefined;
  // parseCookie: decorador do @fastify/cookie, registrado por createIdentityModule().register (hook: false).
  const value = request.server.parseCookie(header)[SESSION_COOKIE];
  return value ? value : undefined;
}

/** onRequest: preenche request.auth (null para visitante, cookie inválido ou sessão expirada). */
export function createSessionHook(service: AuthService): onRequestHookHandler {
  return async (request) => {
    const token = readSessionToken(request);
    request.auth = token ? await service.resolveSession(token) : null;
  };
}

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * onRequest: mutações com header Origin presente e diferente do host → 403 (D08, complemento do
 * SameSite=Lax). Sem Origin (curl, formulários antigos) passa. A API de parceiros (/api/partner),
 * autenticada por header e não por cookie, não é afetada.
 */
export const originCheckHook: onRequestHookHandler = async (request, reply) => {
  if (SAFE_METHODS.has(request.method) || request.url.startsWith('/api/partner')) return;
  const origin = request.headers.origin;
  if (origin === undefined) return;
  const originUrl = parseUrl(origin);
  const hostUrl = parseUrl(`${originUrl?.protocol ?? 'http:'}//${request.headers.host ?? ''}`);
  // Compara host:porta normalizados (a porta padrão do esquema é omitida pelo URL nos dois lados).
  if (!originUrl || !hostUrl || !request.headers.host || originUrl.host !== hostUrl.host) {
    return sendPage(reply, 403, forbiddenPage());
  }
};

function wantsJson(request: FastifyRequest): boolean {
  return request.url.startsWith('/api/') || (request.headers.accept ?? '').includes('application/json');
}

function denyVisitor(request: FastifyRequest, reply: FastifyReply): FastifyReply {
  if (wantsJson(request)) return reply.code(401).send({ error: 'unauthenticated' });
  return reply.redirect(`/login?next=${encodeURIComponent(request.url)}`, 303);
}

/** Guardas com a semântica contratada: visitante → 303 /login?next= (ou 401 JSON); papel errado → 403. */
export function createGuards(): AuthGuards {
  const requireAuth: preHandlerHookHandler = async (request, reply) => {
    if (!request.auth) return denyVisitor(request, reply);
  };
  return {
    requireAuth,
    requireRole(role: Role): preHandlerHookHandler {
      return async (request, reply) => {
        if (!request.auth) return denyVisitor(request, reply);
        if (request.auth.role !== role) return sendPage(reply, 403, forbiddenPage());
      };
    },
  };
}
