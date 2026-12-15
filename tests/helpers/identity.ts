// F01 — helpers de teste da identidade REAL (não confundir com tests/helpers/auth.ts, o fake da Wave 1).
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { SESSION_COOKIE } from '../../src/shared/contracts/identity.ts';

export const FORM = { 'content-type': 'application/x-www-form-urlencoded' } as const;

export function form(fields: Record<string, string>): string {
  return new URLSearchParams(fields).toString();
}

/** Extrai `catraca_session=<token>` do Set-Cookie (ou null). */
export function sessionCookie(res: LightMyRequestResponse): string | null {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  for (const c of list) {
    const m = c.match(new RegExp(`^${SESSION_COOKIE}=([^;]*)`));
    if (m?.[1]) return `${SESSION_COOKIE}=${m[1]}`;
  }
  return null;
}

export function signupRequest(app: FastifyInstance, fields: Record<string, string>) {
  return app.inject({ method: 'POST', url: '/signup', headers: FORM, payload: form(fields) });
}

export function loginRequest(app: FastifyInstance, email: string, password: string, next?: string) {
  return app.inject({
    method: 'POST',
    url: '/login',
    headers: FORM,
    payload: form(next === undefined ? { email, password } : { email, password, next }),
  });
}

/** Faz login e devolve o header Cookie pronto para app.inject(). Falha o teste se não logar. */
export async function loginCookie(app: FastifyInstance, email: string, password: string): Promise<string> {
  const res = await loginRequest(app, email, password);
  const cookie = sessionCookie(res);
  if (res.statusCode !== 303 || !cookie) throw new Error(`login falhou para ${email}: ${res.statusCode}`);
  return cookie;
}
