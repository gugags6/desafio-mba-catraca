import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createIdentityRepository } from '../../../src/modules/identity/repository.ts';
import { isDomainError } from '../../../src/shared/errors.ts';
import { createTestDb, resetDb } from '../../helpers/db.ts';

describe('F01 repositório de identidade', () => {
  const db = createTestDb();
  const repo = createIdentityRepository(db);

  beforeEach(() => resetDb(db));
  afterAll(() => db.close());

  it('insertParticipant grava sempre role participant', async () => {
    const u = await repo.insertParticipant({
      name: 'Ana',
      email: 'ana@example.com',
      passwordHash: 'scrypt$x',
    });
    expect(u.role).toBe('participant');
    const [row] = await db.query<{ role: string }>('SELECT role FROM users WHERE id = $1', [u.id]);
    expect(row?.role).toBe('participant');
  });

  it('F01-AC02 violação de unicidade (23505) vira DomainError email_taken', async () => {
    await repo.insertParticipant({ name: 'Ana', email: 'ana@example.com', passwordHash: 'h' });
    const err = await repo
      .insertParticipant({ name: 'Outra', email: 'ana@example.com', passwordHash: 'h' })
      .catch((e: unknown) => e);
    expect(isDomainError(err, 'email_taken')).toBe(true);
    const [c] = await db.query<{ n: string }>('SELECT count(*) AS n FROM users');
    expect(c?.n).toBe('1');
  });

  it('o banco recusa e-mail não normalizado (defesa em profundidade)', async () => {
    await expect(
      repo.insertParticipant({ name: 'Ana', email: 'Ana@Example.com', passwordHash: 'h' }),
    ).rejects.toThrow();
  });

  it('sessão: insert, find (com usuário) e delete', async () => {
    const u = await repo.insertParticipant({ name: 'Ana', email: 'ana@example.com', passwordHash: 'h' });
    const exp = new Date(Date.now() + 60_000);
    await repo.insertSession('a'.repeat(64), u.id, exp);
    const s = await repo.findSession('a'.repeat(64));
    expect(s).toMatchObject({ id: u.id, email: 'ana@example.com', role: 'participant' });
    expect(s?.expires_at.getTime()).toBe(exp.getTime());
    await repo.deleteSession('a'.repeat(64));
    expect(await repo.findSession('a'.repeat(64))).toBeNull();
  });
});
