// Contrato F01 — Identity & Access (docs/architecture/contracts.md §2). Congelado para a Wave 1.
import type { preHandlerHookHandler } from 'fastify';

export type { PasswordHasher } from '../crypto/password.ts';

export type Role = 'participant' | 'organizer';

/** P-F01-1 — disponível em `request.auth` após o hook de sessão. */
export interface AuthContext {
  userId: string;
  role: Role;
  name: string;
  email: string;
}
export type OrganizerContext = AuthContext & { role: 'organizer' };
export type ParticipantContext = AuthContext & { role: 'participant' };

export interface AuthService {
  /** Cria SEMPRE role 'participant' (F01-AC08). Erros: validation_failed, email_taken. */
  signUp(input: { name: string; email: string; password: string }): Promise<AuthContext>;
  /** null para e-mail inexistente OU senha errada (mensagem genérica, F01-AC04). */
  verifyCredentials(email: string, password: string): Promise<AuthContext | null>;
  createSession(userId: string): Promise<{ token: string; expiresAt: Date }>;
  resolveSession(token: string): Promise<AuthContext | null>;
  destroySession(token: string): Promise<void>;
}

/** P-F01-2 — preHandlers Fastify. */
export interface AuthGuards {
  /** Visitante: página → 303 /login?next=…; JSON → 401. */
  requireAuth: preHandlerHookHandler;
  /** Papel errado → 403 com página genérica, sem dados. */
  requireRole(role: Role): preHandlerHookHandler;
}

export const SESSION_COOKIE = 'catraca_session';

/**
 * `request.auth`: preenchido por um hook onRequest de F01 (null para visitante). Decorado por F01 com
 * `app.decorateRequest('auth', null)`. Nos testes da Wave 1, `tests/helpers/auth.ts` fornece um equivalente.
 */
declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
}
