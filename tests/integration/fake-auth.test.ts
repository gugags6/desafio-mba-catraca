// Garante que o helper de auth de teste (Wave 1) obedece à semântica contratada de AuthGuards.
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { partnerPurchaseBodySchema } from '../../src/shared/contracts/validation.ts';
import { createUser, fakeGuards, installFakeAuth } from '../helpers/auth.ts';
import { createTestDb, resetDb } from '../helpers/db.ts';

describe('B0 helpers de contrato', () => {
  const db = createTestDb();
  const app = Fastify();
  installFakeAuth(app, db);
  app.register(
    async (scope) => {
      scope.addHook('preHandler', fakeGuards.requireRole('organizer'));
      scope.get('/area', async (req) => ({ who: req.auth?.email }));
    },
    { prefix: '/organizer' },
  );

  beforeAll(async () => {
    await resetDb(db);
    await app.ready();
  });
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it('visitante → 303 para /login?next=…', async () => {
    const res = await app.inject({ url: '/organizer/area' });
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe('/login?next=%2Forganizer%2Farea');
  });

  it('participante → 403 genérico; organizador → passa com request.auth', async () => {
    const p = await createUser(db, 'participant');
    const o = await createUser(db, 'organizer');
    const denied = await app.inject({ url: '/organizer/area', headers: p.headers });
    expect(denied.statusCode).toBe(403);
    expect(denied.body).toContain('data-page="forbidden"');
    const okRes = await app.inject({ url: '/organizer/area', headers: o.headers });
    expect(okRes.json()).toEqual({ who: o.email });
  });

  it('validação compartilhada de compra: 16 dígitos exatos e e-mail válido', () => {
    const okBody = { buyerEmail: ' Cliente@Example.com ', cardNumber: '4111111111110001', extra: 1 };
    expect(partnerPurchaseBodySchema.parse(okBody)).toEqual({
      buyerEmail: 'cliente@example.com',
      cardNumber: '4111111111110001',
    });
    for (const cardNumber of [
      '411111111111000',
      '41111111111100011',
      '4111 1111 1111 0001',
      4111111111110001,
    ]) {
      expect(partnerPurchaseBodySchema.safeParse({ buyerEmail: 'a@b.co', cardNumber }).success).toBe(false);
    }
    expect(
      partnerPurchaseBodySchema.safeParse({ buyerEmail: 'nao-email', cardNumber: '4111111111110001' })
        .success,
    ).toBe(false);
  });
});
