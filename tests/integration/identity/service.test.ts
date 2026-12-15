import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runSeed } from '../../../db/seed/seed.ts';
import { createIdentityRepository } from '../../../src/modules/identity/repository.ts';
import {
  createAuthService,
  hashSessionToken,
  SESSION_TTL_SECONDS,
} from '../../../src/modules/identity/service.ts';
import { passwordHasher } from '../../../src/shared/crypto/password.ts';
import { isDomainError } from '../../../src/shared/errors.ts';
import { createTestDb, resetDb, testConfig } from '../../helpers/db.ts';

describe('F01 AuthService', () => {
  const db = createTestDb();
  const config = testConfig();
  let now = new Date('2027-01-01T12:00:00Z');
  const clock = { now: () => now };
  const service = createAuthService({ repo: createIdentityRepository(db), clock });

  beforeAll(() => resetDb(db));
  beforeEach(async () => {
    await resetDb(db);
    now = new Date('2027-01-01T12:00:00Z');
  });
  afterAll(() => db.close());

  it('F01-AC01 signUp cria participant com senha em hash scrypt verificável (não texto puro)', async () => {
    const ctx = await service.signUp({
      name: ' Ana ',
      email: ' Ana@Example.com ',
      password: 'senha-forte-1',
    });
    expect(ctx).toMatchObject({ role: 'participant', name: 'Ana', email: 'ana@example.com' });
    const [row] = await db.query<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [
      ctx.userId,
    ]);
    expect(row?.password_hash).toMatch(/^scrypt\$/);
    expect(row?.password_hash).not.toContain('senha-forte-1');
    expect(await passwordHasher.verify('senha-forte-1', row?.password_hash ?? '')).toBe(true);
    expect(await passwordHasher.verify('outra-senha', row?.password_hash ?? '')).toBe(false);
  });

  it('F01-AC02 signUp com e-mail existente (case-insensitive) → email_taken, sem segundo registro', async () => {
    await service.signUp({ name: 'Ana', email: 'ana@example.com', password: 'senha-forte-1' });
    const err = await service
      .signUp({ name: 'Outra', email: 'ANA@EXAMPLE.COM', password: 'senha-forte-2' })
      .catch((e: unknown) => e);
    expect(isDomainError(err, 'email_taken')).toBe(true);
    const [c] = await db.query<{ n: string }>('SELECT count(*) AS n FROM users');
    expect(c?.n).toBe('1');
  });

  it('F01-AC03 signUp inválido → validation_failed com campos, nada gravado', async () => {
    const err = await service.signUp({ name: '', email: 'x', password: '' }).catch((e: unknown) => e);
    expect(isDomainError(err, 'validation_failed')).toBe(true);
    if (isDomainError(err))
      expect(Object.keys(err.fields ?? {}).sort()).toEqual(['email', 'name', 'password']);
    const [c] = await db.query<{ n: string }>('SELECT count(*) AS n FROM users');
    expect(c?.n).toBe('0');
  });

  it('F01-AC04 verifyCredentials aceita as 3 contas seed e recusa senha errada / e-mail inexistente com null', async () => {
    await runSeed(db, config);
    const a = await service.verifyCredentials(
      config.SEED_ORGANIZER_A_EMAIL,
      config.SEED_ORGANIZER_A_PASSWORD,
    );
    const b = await service.verifyCredentials(
      config.SEED_ORGANIZER_B_EMAIL,
      config.SEED_ORGANIZER_B_PASSWORD,
    );
    const p = await service.verifyCredentials(
      config.SEED_PARTICIPANT_EMAIL,
      config.SEED_PARTICIPANT_PASSWORD,
    );
    expect([a?.role, b?.role, p?.role]).toEqual(['organizer', 'organizer', 'participant']);
    expect(await service.verifyCredentials(config.SEED_ORGANIZER_A_EMAIL, 'errada')).toBeNull();
    expect(await service.verifyCredentials('ninguem@catraca.local', 'errada')).toBeNull();
    expect(await service.verifyCredentials('', '')).toBeNull();
  });

  it('F01-AC04 e-mail inexistente também paga o custo do scrypt (tempo comparável)', async () => {
    await runSeed(db, config);
    await service.verifyCredentials('aquecimento@x.com', 'x'); // calcula o hash falso uma vez
    const t0 = performance.now();
    await service.verifyCredentials('ninguem@catraca.local', 'errada');
    const missing = performance.now() - t0;
    const t1 = performance.now();
    await service.verifyCredentials(config.SEED_ORGANIZER_A_EMAIL, 'errada');
    const wrong = performance.now() - t1;
    // scrypt N=16384 leva dezenas de ms; sem o hash falso, "missing" seria ~1 ms.
    expect(missing).toBeGreaterThan(wrong * 0.3);
  });

  it('RNF12 createSession grava apenas o SHA-256 do token; resolve e destroy funcionam', async () => {
    const u = await service.signUp({ name: 'Ana', email: 'ana@example.com', password: 'senha-forte-1' });
    const { token, expiresAt } = await service.createSession(u.userId);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/); // 32 bytes base64url
    expect(expiresAt.getTime() - now.getTime()).toBe(SESSION_TTL_SECONDS * 1000);
    const rows = await db.query<{ id: string }>('SELECT id FROM sessions');
    expect(rows).toEqual([{ id: hashSessionToken(token) }]);
    expect(rows[0]?.id).toMatch(/^[0-9a-f]{64}$/);
    expect((await service.resolveSession(token))?.userId).toBe(u.userId);
    expect(await service.resolveSession(hashSessionToken(token))).toBeNull(); // o hash não serve como token
    await service.destroySession(token);
    expect(await service.resolveSession(token)).toBeNull();
  });

  it('F01-AC05 sessão expirada é recusada e apagada', async () => {
    const u = await service.signUp({ name: 'Ana', email: 'ana@example.com', password: 'senha-forte-1' });
    const { token } = await service.createSession(u.userId);
    now = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000 + 1);
    expect(await service.resolveSession(token)).toBeNull();
    const [c] = await db.query<{ n: string }>('SELECT count(*) AS n FROM sessions');
    expect(c?.n).toBe('0');
  });

  it('tokens vazios, enormes ou adulterados → null, sem erro', async () => {
    expect(await service.resolveSession('')).toBeNull();
    expect(await service.resolveSession('x'.repeat(5000))).toBeNull();
    expect(await service.resolveSession('nao-existe')).toBeNull();
    await expect(service.destroySession('nao-existe')).resolves.toBeUndefined();
  });
});
