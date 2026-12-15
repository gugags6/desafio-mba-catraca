// F01 — SQL explícito (ADR-03). `role` é fixado aqui em 'participant': não existe caminho de cadastro
// de organizador (F01-AC08). O id da sessão gravado é sempre o SHA-256 do token (security.md §2).
import type { Role } from '../../shared/contracts/identity.ts';
import type { Db } from '../../shared/db/index.ts';
import { DomainError } from '../../shared/errors.ts';

export interface UserRow {
  id: string;
  name: string;
  email: string;
  role: Role;
}
export interface UserWithHash extends UserRow {
  password_hash: string;
}
export interface SessionRow extends UserRow {
  expires_at: Date;
}

const EMAIL_TAKEN_MESSAGE = 'Este e-mail já está cadastrado.';

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: string }).code === '23505' &&
    (err as { constraint?: string }).constraint === 'users_email_key'
  );
}

export function createIdentityRepository(db: Db) {
  return {
    /** Espera e-mail já normalizado (trim + minúsculas). 23505 → DomainError('email_taken'). */
    async insertParticipant(input: { name: string; email: string; passwordHash: string }): Promise<UserRow> {
      try {
        const [row] = await db.query<UserRow>(
          `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, 'participant')
           RETURNING id, name, email, role`,
          [input.name, input.email, input.passwordHash],
        );
        if (!row) throw new Error('INSERT users sem RETURNING');
        return row;
      } catch (err) {
        if (isUniqueViolation(err)) throw new DomainError('email_taken', EMAIL_TAKEN_MESSAGE);
        throw err;
      }
    },

    async findByEmail(email: string): Promise<UserWithHash | null> {
      const [row] = await db.query<UserWithHash>(
        'SELECT id, name, email, role, password_hash FROM users WHERE email = $1',
        [email],
      );
      return row ?? null;
    },

    async insertSession(idHash: string, userId: string, expiresAt: Date): Promise<void> {
      await db.query('INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, $3)', [
        idHash,
        userId,
        expiresAt,
      ]);
    },

    async findSession(idHash: string): Promise<SessionRow | null> {
      const [row] = await db.query<SessionRow>(
        `SELECT u.id, u.name, u.email, u.role, s.expires_at
           FROM sessions s JOIN users u ON u.id = s.user_id
          WHERE s.id = $1`,
        [idHash],
      );
      return row ?? null;
    },

    async deleteSession(idHash: string): Promise<void> {
      await db.query('DELETE FROM sessions WHERE id = $1', [idHash]);
    },
  };
}

export type IdentityRepository = ReturnType<typeof createIdentityRepository>;
export { EMAIL_TAKEN_MESSAGE };
