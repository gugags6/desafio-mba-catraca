// F01 — AuthService (contracts.md §2, P-F01-1/3). Hash de senha vem de B0 (P-F01-4).
import { createHash, randomBytes } from 'node:crypto';
import type { AuthContext, AuthService } from '../../shared/contracts/identity.ts';
import { passwordHasher } from '../../shared/crypto/password.ts';
import { DomainError } from '../../shared/errors.ts';
import type { IdentityRepository, UserRow } from './repository.ts';
import { EMAIL_TAKEN_MESSAGE } from './repository.ts';
import { parseSignUp } from './validation.ts';

/** Relógio injetável (contracts.md §1). Tipo local até B0 publicar `shared/clock` (ver PR). */
export interface Clock {
  now(): Date;
}
export const systemClock: Clock = { now: () => new Date() };

export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const MAX_TOKEN_LENGTH = 256;

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function toContext(row: UserRow): AuthContext {
  return { userId: row.id, role: row.role, name: row.name, email: row.email };
}

export function createAuthService(deps: { repo: IdentityRepository; clock: Clock }): AuthService {
  const { repo, clock } = deps;
  // Hash falso para igualar o tempo de resposta quando o e-mail não existe (security.md §3).
  let dummyHash: Promise<string> | undefined;
  const getDummyHash = () => {
    dummyHash ??= passwordHasher.hash(randomBytes(16).toString('hex'));
    return dummyHash;
  };

  return {
    async signUp(input) {
      const parsed = parseSignUp(input);
      if (!parsed.ok) throw new DomainError('validation_failed', 'Dados inválidos.', parsed.fields);
      const { name, email, password } = parsed.data;
      // Checagem prévia evita o custo do scrypt; a UNIQUE do banco cobre a corrida (spec §5).
      if (await repo.findByEmail(email)) throw new DomainError('email_taken', EMAIL_TAKEN_MESSAGE);
      const passwordHash = await passwordHasher.hash(password);
      return toContext(await repo.insertParticipant({ name, email, passwordHash }));
    },

    async verifyCredentials(email, password) {
      const normalized = email.trim().toLowerCase();
      const user = normalized ? await repo.findByEmail(normalized) : null;
      if (!user) {
        await passwordHasher.verify(password, await getDummyHash());
        return null;
      }
      return (await passwordHasher.verify(password, user.password_hash)) ? toContext(user) : null;
    },

    async createSession(userId) {
      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(clock.now().getTime() + SESSION_TTL_SECONDS * 1000);
      await repo.insertSession(hashSessionToken(token), userId, expiresAt);
      return { token, expiresAt };
    },

    async resolveSession(token) {
      if (!token || token.length > MAX_TOKEN_LENGTH) return null;
      const id = hashSessionToken(token);
      const row = await repo.findSession(id);
      if (!row) return null;
      if (row.expires_at.getTime() <= clock.now().getTime()) {
        await repo.deleteSession(id);
        return null;
      }
      return toContext(row);
    },

    async destroySession(token) {
      if (!token || token.length > MAX_TOKEN_LENGTH) return;
      await repo.deleteSession(hashSessionToken(token));
    },
  };
}
