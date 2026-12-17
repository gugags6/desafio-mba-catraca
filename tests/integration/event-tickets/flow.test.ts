// F06 — fluxo real dos dois canais (cenário E do contrato): compra web pela rota, compra partner pelo mesmo
// PurchaseService, worker real (runOnce), check-in de F04 e cancelamento de F02, todos refletidos na lista.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { OrganizerContext } from '../../../src/shared/contracts/identity.ts';
import { postCheckin } from '../../helpers/checkin.ts';
import { createTestDb, resetDb } from '../../helpers/db.ts';
import { eventForm } from '../../helpers/events.ts';
import { FORM } from '../../helpers/identity.ts';
import {
  type Actors,
  buildF03,
  buyWeb,
  card,
  config,
  makeJobsDue,
  seedAndLogin,
  ticketStatus,
} from '../../helpers/tickets.ts';
import { dbLines, pageLines, pageRows, ticketCount } from './helpers.ts';

const db = createTestDb();
const { app, modules, worker } = buildF03(db);
let who: Actors;
let ownerA: OrganizerContext;
let keyId: string;

beforeAll(async () => {
  await app.ready();
});
beforeEach(async () => {
  await resetDb(db);
  who = await seedAndLogin(app, db);
  ownerA = {
    userId: who.aId,
    role: 'organizer',
    name: 'Organizador A',
    email: config.SEED_ORGANIZER_A_EMAIL,
  };
  const [k] = await db.query<{ id: string }>('SELECT id FROM partner_api_keys ORDER BY created_at LIMIT 1');
  keyId = k?.id as string;
});
afterAll(async () => {
  await app.close();
  await db.close();
});

const page = async (eventId: string) => {
  const res = await app.inject({
    method: 'GET',
    url: `/organizer/events/${eventId}`,
    headers: { cookie: who.A },
  });
  expect(res.statusCode).toBe(200);
  return res.body;
};

async function createPublished(price: string): Promise<string> {
  const created = await app.inject({
    method: 'POST',
    url: '/organizer/events',
    headers: { ...FORM, cookie: who.A },
    payload: eventForm({ name: 'Cenario F06', capacity: '10', price }),
  });
  const id = String(created.headers.location).split('/').pop() as string;
  await app.inject({ method: 'POST', url: `/organizer/events/${id}/publish`, headers: { cookie: who.A } });
  return id;
}

async function editPrice(eventId: string, price: string): Promise<void> {
  const r = await app.inject({
    method: 'POST',
    url: `/organizer/events/${eventId}`,
    headers: { ...FORM, cookie: who.A },
    payload: eventForm({ name: 'Cenario F06', capacity: '10', price }),
  });
  expect(r.statusCode).toBe(303);
}

const buyPartner = (eventId: string, final: string) =>
  modules.tickets.purchase.purchase({
    channel: 'partner',
    eventId,
    partnerKeyId: keyId,
    buyerEmail: 'cliente@example.com',
    cardNumber: card(final),
  });

/** Cenário E: T1 web 0001 a 100,00 → preço 150,00 → T2 partner 0002, T3 partner 0001, T4 web 0003 (pending). */
async function scenarioE() {
  const e = await createPublished('100,00');
  const t1 = await buyWeb(app, who.P, e, card('0001'));
  expect(t1.status).toBe(303);
  await makeJobsDue(db);
  await worker.runOnce();
  expect(await ticketStatus(db, t1.ticketId as string)).toBe('confirmed');
  await editPrice(e, '150,00');
  const t2 = await buyPartner(e, '0002');
  const t3 = await buyPartner(e, '0001');
  await makeJobsDue(db);
  await worker.runOnce();
  expect(await ticketStatus(db, t2.ticketId)).toBe('declined');
  expect(await ticketStatus(db, t3.ticketId)).toBe('confirmed');
  const t4 = await buyWeb(app, who.P, e, card('0003')); // continua pending: nenhum job é antecipado depois
  const code1 = (await modules.tickets.tickets.getById(t1.ticketId as string))?.code as string;
  const chk = await postCheckin(app, who.A, e, code1);
  expect(chk.statusCode).toBe(200);
  expect(chk.body).toContain('Entrada liberada');
  return { e, t4: t4.ticketId as string };
}

const strip = (lines: string[]) => lines.map((l) => l.replace(/^[^|]*\|/, ''));

describe('F06 fluxo real (cenário E)', () => {
  it('X17 F06-AC01 compra web e partner pelo mesmo PurchaseService, worker e check-in refletidos; lista = banco', async () => {
    const { e, t4 } = await scenarioE();
    expect(await ticketStatus(db, t4)).toBe('pending');
    const body = await page(e);
    expect(strip(pageLines(body))).toEqual([
      'confirmed|web|true|10000',
      'declined|partner|false|15000',
      'confirmed|partner|false|15000',
      'pending|web|false|15000',
    ]);
    expect(pageLines(body)).toEqual(await dbLines(db, e));
    expect(ticketCount(body)).toEqual({ count: 4, filter: 'all' });
    expect(body).toMatch(
      /<tr data-event-ticket data-ticket-id="[^"]*" data-ticket-code="[^"]*" data-ticket-status="[^"]*" data-ticket-channel="[^"]*" data-checked-in="[^"]*" data-price-cents="[^"]*">/,
    );
  });

  it('F06-AC03 alterar o preço do evento depois das vendas não muda nenhum preço da lista', async () => {
    const { e } = await scenarioE();
    const before = pageLines(await page(e));
    await editPrice(e, '300,00');
    const after = pageLines(await page(e));
    expect(after).toEqual(before);
    expect(after.some((l) => l.endsWith('|30000'))).toBe(false);
  });

  it('F06-AC05 a lista é consistente com DashboardService.getMetrics no mesmo instante', async () => {
    const { e } = await scenarioE();
    const metrics = await modules.dashboard.service.getMetrics(ownerA, e);
    expect(metrics).toEqual({
      confirmed: 2,
      pending: 1,
      checkIns: 1,
      availableSeats: 7,
      refunded: 0,
      revenueCents: 25_000,
    });
    const rows = pageRows(await page(e));
    const n = (f: (r: (typeof rows)[number]) => boolean) => rows.filter(f).length;
    expect(n((r) => r.status === 'confirmed')).toBe(metrics.confirmed);
    expect(n((r) => r.status === 'pending')).toBe(metrics.pending);
    expect(n((r) => r.status === 'refunded')).toBe(metrics.refunded);
    expect(n((r) => r.status === 'confirmed' && r.checkedIn === 'true')).toBe(metrics.checkIns);
    const revenue = rows
      .filter((r) => r.status === 'confirmed')
      .reduce((s, r) => s + Number(r.priceCents), 0);
    expect(revenue).toBe(metrics.revenueCents);
  });

  it('F06-AC06 X17 após o cancelamento pela rota de F02: refunded/cancelled, check-in preservado, lista = banco', async () => {
    const { e, t4 } = await scenarioE();
    expect(await ticketStatus(db, t4)).toBe('pending');
    const c = await app.inject({
      method: 'POST',
      url: `/organizer/events/${e}/cancel`,
      headers: { cookie: who.A },
    });
    expect(c.statusCode).toBe(303);
    const body = await page(e);
    expect(strip(pageLines(body))).toEqual([
      'refunded|web|true|10000',
      'declined|partner|false|15000',
      'refunded|partner|false|15000',
      'cancelled|web|false|15000',
    ]);
    expect(pageLines(body)).toEqual(await dbLines(db, e));
    expect(await modules.dashboard.service.getMetrics(ownerA, e)).toEqual({
      confirmed: 0,
      pending: 0,
      checkIns: 0,
      availableSeats: 0,
      refunded: 2,
      revenueCents: 0,
    });
    const refunded = await app.inject({
      method: 'GET',
      url: `/organizer/events/${e}?ticketStatus=refunded`,
      headers: { cookie: who.A },
    });
    expect(ticketCount(refunded.body)).toEqual({ count: 2, filter: 'refunded' });
  });
});
