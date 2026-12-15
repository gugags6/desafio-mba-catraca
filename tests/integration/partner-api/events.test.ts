import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fixtureTicket, readMetrics } from '../../helpers/checkin.ts';
import { createTestDb, resetDb } from '../../helpers/db.ts';
import { insertEvent } from '../../helpers/events.ts';
import { api, buyApi } from '../../helpers/partner.ts';
import { type Actors, buildF03, buyWeb, card, seedAndLogin } from '../../helpers/tickets.ts';

const db = createTestDb();
const { app, modules } = buildF03(db);
let who: Actors;

beforeAll(async () => {
  await app.ready();
});
beforeEach(async () => {
  await resetDb(db);
  who = await seedAndLogin(app, db);
});
afterAll(async () => {
  await app.close();
  await db.close();
});

type Dto = { id: string; name: string; startsAt: string; priceCents: number; availableSeats: number };
const list = async () => {
  const res = await api(app, 'GET', '/api/partner/events');
  expect(res.statusCode).toBe(200);
  expect(res.headers['content-type']).toBe('application/json; charset=utf-8');
  return res.json() as Dto[];
};

describe('F05 GET /api/partner/events', () => {
  it('F05-AC02 lista só published (draft e cancelled fora), com exatamente as 5 chaves, ordenada por startsAt', async () => {
    const later = await insertEvent(db, who.aId, {
      status: 'published',
      capacity: 5,
      priceCents: 15_000,
      name: 'Depois',
    });
    await db.query("UPDATE events SET starts_at = now() + interval '60 days' WHERE id = $1", [later]);
    const sooner = await insertEvent(db, who.aId, {
      status: 'published',
      capacity: 3,
      priceCents: 9_990,
      name: 'Antes',
    });
    await insertEvent(db, who.aId, { status: 'draft', name: 'Rascunho' });
    await insertEvent(db, who.aId, { status: 'cancelled', name: 'Cancelado' });
    const body = await list();
    expect(Array.isArray(body)).toBe(true); // array na raiz (A08)
    expect(body.map((e) => e.id)).toEqual([sooner, later]);
    for (const e of body) {
      expect(Object.keys(e).sort()).toEqual(['availableSeats', 'id', 'name', 'priceCents', 'startsAt']);
      expect(e.startsAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(Number.isInteger(e.priceCents)).toBe(true);
    }
    expect(body[0]).toMatchObject({ name: 'Antes', priceCents: 9_990, availableSeats: 3 });
  });

  it('F05-AC02 evento cancelado depois de publicado some da lista; esgotado aparece com availableSeats 0 (A07)', async () => {
    const a = await insertEvent(db, who.aId, { status: 'published', capacity: 1 });
    const b = await insertEvent(db, who.aId, { status: 'published', capacity: 5 });
    await buyApi(app, a, card('0003'));
    await modules.events.service.cancel({ userId: who.aId, role: 'organizer', name: 'A', email: 'a@x' }, b);
    expect(await list()).toEqual([expect.objectContaining({ id: a, availableSeats: 0 })]);
  });

  it('F05-AC03 X13 availableSeats = computeAvailableSeats = vitrine = painel (F04), com pending, declined, confirmed e refunded presentes', async () => {
    const e = await insertEvent(db, who.aId, { status: 'published', capacity: 10, priceCents: 10_000 });
    await buyWeb(app, who.P, e, card('0003')); // pending (web)
    await buyApi(app, e, card('0003')); // pending (partner)
    await fixtureTicket(db, { eventId: e, status: 'confirmed', channel: 'partner' });
    await fixtureTicket(db, { eventId: e, status: 'declined', buyerUserId: who.pId });
    await fixtureTicket(db, { eventId: e, status: 'refunded', channel: 'partner' });
    await fixtureTicket(db, { eventId: e, status: 'cancelled', buyerUserId: who.pId });

    const apiSeats = (await list()).find((x) => x.id === e)?.availableSeats;
    const occupied = await modules.events.seats.countOccupiedSeats(db, e);
    const expected = modules.events.computeAvailableSeats(10, occupied, 'published');
    const vitrine = await app.inject({ method: 'GET', url: '/' });
    const showcase = new RegExp(`data-event-id="${e}" data-available-seats="(\\d+)"`).exec(vitrine.body)?.[1];
    const detail = /data-available-seats="(\d+)"/.exec(
      (await app.inject({ method: 'GET', url: `/events/${e}` })).body,
    )?.[1];
    const painel = readMetrics(
      (await app.inject({ method: 'GET', url: `/organizer/events/${e}`, headers: { cookie: who.A } })).body,
    )?.availableSeats;

    expect(expected).toBe(7); // 10 − (2 pending + 1 confirmed)
    expect(apiSeats).toBe(expected);
    expect(Number(showcase)).toBe(expected);
    expect(Number(detail)).toBe(expected);
    expect(painel).toBe(expected);
  });

  it('X13 a API mostra exatamente os eventos visíveis na vitrine', async () => {
    await insertEvent(db, who.aId, { status: 'published' });
    const [b] = await db.query<{ id: string }>(
      "SELECT id FROM users WHERE role = 'organizer' AND id <> $1 LIMIT 1",
      [who.aId],
    );
    await insertEvent(db, b?.id as string, { status: 'published' }); // evento do organizador B
    await insertEvent(db, who.aId, { status: 'draft' });
    await insertEvent(db, who.aId, { status: 'cancelled' });
    const vitrine = (await app.inject({ method: 'GET', url: '/' })).body;
    const showcaseIds = [...vitrine.matchAll(/<article data-event-id="([^"]+)"/g)].map((m) => m[1]).sort();
    expect((await list()).map((e) => e.id).sort()).toEqual(showcaseIds);
    expect(showcaseIds).toHaveLength(2);
  });
});
