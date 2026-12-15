// F01 — rotas /signup, /login, /logout (web-routes.md §1, spec §4).
import type { FastifyInstance, FastifyReply } from 'fastify';
import { type AuthService, type Role, SESSION_COOKIE } from '../../shared/contracts/identity.ts';
import { isDomainError } from '../../shared/errors.ts';
import { sendPage } from '../../shared/http/html.ts';
import { readSessionToken } from './guards.ts';
import { loginPage, signUpPage } from './pages.ts';
import { SESSION_TTL_SECONDS } from './service.ts';
import { parseLogin, parseSignUp, safeNext } from './validation.ts';

export interface RouteDeps {
  service: AuthService;
  secureCookie: boolean;
}

function defaultDestination(role: Role): string {
  return role === 'organizer' ? '/organizer/events' : '/';
}

function stringField(body: unknown, key: string): string {
  const value =
    typeof body === 'object' && body !== null ? (body as Record<string, unknown>)[key] : undefined;
  return typeof value === 'string' ? value : '';
}

export function registerIdentityRoutes(app: FastifyInstance, { service, secureCookie }: RouteDeps): void {
  const setSessionCookie = (reply: FastifyReply, token: string) =>
    reply.header(
      'set-cookie',
      reply.server.serializeCookie(SESSION_COOKIE, token, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: secureCookie,
        maxAge: SESSION_TTL_SECONDS,
      }),
    );
  const clearSessionCookie = (reply: FastifyReply) =>
    reply.header(
      'set-cookie',
      reply.server.serializeCookie(SESSION_COOKIE, '', {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: secureCookie,
        maxAge: 0,
      }),
    );

  app.get('/signup', async (request, reply) => {
    if (request.auth) return reply.redirect('/', 303);
    return sendPage(reply, 200, signUpPage({ auth: null }));
  });

  app.post('/signup', async (request, reply) => {
    const values = { name: stringField(request.body, 'name'), email: stringField(request.body, 'email') };
    const parsed = parseSignUp(request.body);
    if (!parsed.ok)
      return sendPage(reply, 422, signUpPage({ auth: request.auth, values, errors: parsed.fields }));
    try {
      const user = await service.signUp(parsed.data); // role sempre 'participant' (F01-AC08)
      const { token } = await service.createSession(user.userId);
      setSessionCookie(reply, token);
      return reply.redirect('/', 303);
    } catch (err) {
      if (isDomainError(err, 'email_taken')) {
        return sendPage(
          reply,
          409,
          signUpPage({ auth: request.auth, values, errors: { email: err.message } }),
        );
      }
      throw err;
    }
  });

  app.get('/login', async (request, reply) => {
    const next = safeNext((request.query as Record<string, unknown> | undefined)?.next);
    return sendPage(reply, 200, loginPage({ auth: request.auth, next }));
  });

  app.post('/login', async (request, reply) => {
    const input = parseLogin(request.body);
    const next = safeNext(input.next);
    const user =
      input.email && input.password ? await service.verifyCredentials(input.email, input.password) : null;
    if (!user) {
      return sendPage(reply, 401, loginPage({ auth: request.auth, email: input.email, next, error: true }));
    }
    const { token } = await service.createSession(user.userId);
    setSessionCookie(reply, token);
    return reply.redirect(next ?? defaultDestination(user.role), 303);
  });

  app.post('/logout', async (request, reply) => {
    const token = readSessionToken(request);
    if (token) await service.destroySession(token);
    clearSessionCookie(reply);
    return reply.redirect('/', 303);
  });
}
