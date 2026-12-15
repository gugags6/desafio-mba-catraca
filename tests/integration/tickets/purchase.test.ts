import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createEventsModule } from '../../../src/modules/events/index.ts';
import { createGatewaySimulator } from '../../../src/modules/payments/index.ts';
import { createTicketsModule, PURCHASE_MESSAGES } from '../../../src/modules/tickets/index.ts';
import type { ParticipantContext } from '../../../src/shared/contracts/identity.ts';
import type { PurchaseRequest } from '../../../src/shared/contracts/tickets.ts';
import { isDomainError } from '../../../src/shared/errors.ts';
import { createUser } from '../../helpers/auth.ts';
import { createTestDb, resetDb } from '../../helpers/db.ts';
import { insertEvent } from '../../helpers/events.ts';
import { card, occupied } from '../../helpers/tickets.ts';

const db = createTestDb();
afterAll(() => db.close());

function build(newCode?: () => string) {
  const events = createEventsModule({ db });
  const tickets = createTicketsModule({
    db,
    events,
    gateway: createGatewaySimulator({ delayScale: 0.01 }),
    newCode,
  });
  return { events, tickets };
}

let ownerId: string;
let buyer: ParticipantContext;
beforeEach(async () => {
  await resetDb(db);
  ownerId = (await createUser(db, 'organizer')).userId;
  const p = await createUser(db, 'participant');
  buyer = { userId: p.userId, role: 'participant', name: p.name, email: p.email };
});

function web(
  eventId: string,
  over: Partial<{ buyerEmail: string; cardNumber: string }> = {},
): PurchaseRequest {
  return {
    channel: 'web',
    eventId,
    buyer,
    buyerEmail: 'comprador@test.local',
    cardNumber: card('0001'),
    ...over,
  };
}

async function counts() {
  const [r] = await db.query<{ t: number; j: number }>(
    'SELECT (SELECT count(*)::int FROM tickets) AS t, (SELECT count(*)::int FROM payment_jobs) AS j',
  );
  return r;
}

async function errorCode(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (err) {
    if (isDomainError(err)) return err.code;
    throw err;
  }
  return 'ok';
}

describe('F03 PurchaseService', () => {
  it('F03-AC01 responde pending com o ingresso e o payment_job já gravados (antes do gateway)', async () => {
    const { tickets } = build();
    const eventId = await insertEvent(db, ownerId, { capacity: 5, priceCents: 12_345 });
    const t0 = performance.now();
    const r = await tickets.purchase.purchase(web(eventId, { cardNumber: card('0003') }));
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(r.status).toBe('pending');
    const [t] = await db.query<Record<string, unknown>>('SELECT * FROM tickets WHERE id = $1', [r.ticketId]);
    expect(t).toMatchObject({
      status: 'pending',
      code: r.code,
      price_cents: 12_345,
      channel: 'web',
      buyer_user_id: buyer.userId,
      buyer_email: 'comprador@test.local',
      partner_key_id: null,
    });
    const [j] = await db.query<Record<string, unknown>>('SELECT * FROM payment_jobs WHERE ticket_id = $1', [
      r.ticketId,
    ]);
    expect(j).toMatchObject({ status: 'queued', outcome: 'approve', card_last4: '0003', attempts: 0 });
    // escala 0.01 → 300–400 ms no futuro: nada processou ainda
    const [due] = await db.query<{ ms: number }>(
      'SELECT extract(epoch FROM (available_at - created_at)) * 1000 AS ms FROM payment_jobs WHERE ticket_id = $1',
      [r.ticketId],
    );
    expect(Number(due?.ms)).toBeGreaterThanOrEqual(290);
    expect(Number(due?.ms)).toBeLessThanOrEqual(410);
  });

  it('F03-AC01 o número completo do cartão não é persistido', async () => {
    const { tickets } = build();
    const eventId = await insertEvent(db, ownerId, { capacity: 5 });
    await tickets.purchase.purchase(web(eventId, { cardNumber: '5555666677770001' }));
    const dump = await db.query('SELECT t.*, j.* FROM tickets t JOIN payment_jobs j ON j.ticket_id = t.id');
    expect(JSON.stringify(dump)).not.toContain('555566667777');
  });

  it('F03-AC02 cada compra cria exatamente um ingresso e um job; quantidade extra é ignorada', async () => {
    const { tickets } = build();
    const eventId = await insertEvent(db, ownerId, { capacity: 5 });
    await tickets.purchase.purchase({ ...web(eventId), quantity: 3 } as unknown as PurchaseRequest);
    expect(await counts()).toEqual({ t: 1, j: 1 });
    await tickets.purchase.purchase(web(eventId));
    expect(await counts()).toEqual({ t: 2, j: 2 });
  });

  it('F03-AC03 cartão com 15, 17, letras ou vazio, ou e-mail inválido → validation_failed sem gravar nada', async () => {
    const { tickets } = build();
    const eventId = await insertEvent(db, ownerId, { capacity: 5 });
    const bad = [
      { cardNumber: '411111111111000' },
      { cardNumber: '41111111111100011' },
      { cardNumber: '41111111111100AB' },
      { cardNumber: '' },
      { cardNumber: '4111 1111 1111 0001' },
      { buyerEmail: 'nao-e-email' },
      { buyerEmail: '' },
    ];
    for (const over of bad) {
      try {
        await tickets.purchase.purchase(web(eventId, over));
        expect.unreachable(JSON.stringify(over));
      } catch (err) {
        expect(isDomainError(err, 'validation_failed'), JSON.stringify(over)).toBe(true);
        const fields = (err as { fields?: Record<string, string> }).fields ?? {};
        if ('cardNumber' in over) expect(fields.cardNumber).toBe(PURCHASE_MESSAGES.cardNumber);
        else expect(fields.buyerEmail).toBe(PURCHASE_MESSAGES.buyerEmail);
      }
    }
    expect(await counts()).toEqual({ t: 0, j: 0 });
  });

  it('F03-AC03 ordem de erros: validation_failed vem antes de event_not_available e sold_out', async () => {
    const { tickets } = build();
    const draft = await insertEvent(db, ownerId, { status: 'draft', capacity: 5 });
    expect(await errorCode(tickets.purchase.purchase(web(draft, { cardNumber: '1' })))).toBe(
      'validation_failed',
    );
    const full = await insertEvent(db, ownerId, { capacity: 1 });
    await tickets.purchase.purchase(web(full));
    expect(await errorCode(tickets.purchase.purchase(web(full, { buyerEmail: 'x' })))).toBe(
      'validation_failed',
    );
    expect(await errorCode(tickets.purchase.purchase(web(full)))).toBe('sold_out');
  });

  it('F03-AC04 evento inexistente, id inválido, draft ou cancelled → event_not_available sem ingresso', async () => {
    const { tickets } = build();
    const draft = await insertEvent(db, ownerId, { status: 'draft', capacity: 5 });
    const cancelled = await insertEvent(db, ownerId, { status: 'cancelled', capacity: 5 });
    for (const id of [draft, cancelled, '00000000-0000-4000-8000-000000000000', 'nao-e-uuid']) {
      expect(await errorCode(tickets.purchase.purchase(web(id)))).toBe('event_not_available');
    }
    expect(await counts()).toEqual({ t: 0, j: 0 });
  });

  it('F03-AC05 pendente ocupa vaga: lotação 1 com um pending → a compra seguinte é sold_out', async () => {
    const { tickets } = build();
    const eventId = await insertEvent(db, ownerId, { capacity: 1 });
    await tickets.purchase.purchase(web(eventId, { cardNumber: card('0003') }));
    expect(await occupied(db, eventId)).toBe(1);
    expect(await errorCode(tickets.purchase.purchase(web(eventId)))).toBe('sold_out');
    expect(await counts()).toEqual({ t: 1, j: 1 });
  });

  it('F03-AC09 preço histórico: 10000 → organizador altera para 20000 → ingressos com 10000 e 20000', async () => {
    const { tickets, events } = build();
    const eventId = await insertEvent(db, ownerId, { capacity: 5, priceCents: 10_000 });
    const a = await tickets.purchase.purchase(web(eventId));
    const [ev] = await db.query<{ name: string; venue: string; starts_at: Date; capacity: number }>(
      'SELECT name, venue, starts_at, capacity FROM events WHERE id = $1',
      [eventId],
    );
    if (!ev) throw new Error('evento sumiu');
    await events.service.update(
      { userId: ownerId, role: 'organizer', name: 'o', email: 'o@test.local' },
      eventId,
      { name: ev.name, venue: ev.venue, startsAt: ev.starts_at, capacity: ev.capacity, priceCents: 20_000 },
    );
    const b = await tickets.purchase.purchase(web(eventId));
    expect((await tickets.tickets.getById(a.ticketId))?.priceCents).toBe(10_000);
    expect((await tickets.tickets.getById(b.ticketId))?.priceCents).toBe(20_000);
  });

  it('F03-AC10 N compras geram N códigos distintos no formato do contrato', async () => {
    const { tickets } = build();
    const eventId = await insertEvent(db, ownerId, { capacity: 40 });
    const codes: string[] = [];
    for (let i = 0; i < 25; i++) codes.push((await tickets.purchase.purchase(web(eventId))).code);
    expect(new Set(codes).size).toBe(25);
    for (const c of codes) expect(c).toMatch(/^CAT-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
  });

  it('F03-AC10 UNIQUE no banco: colisão de código é refeita com SAVEPOINT sem perder a compra', async () => {
    const seq = ['CAT-AAAA-AAAA', 'CAT-AAAA-AAAA', 'CAT-AAAA-AAAA', 'CAT-BBBB-BBBB'];
    const { tickets } = build(() => seq.shift() ?? 'CAT-ZZZZ-ZZZZ');
    const eventId = await insertEvent(db, ownerId, { capacity: 5 });
    const a = await tickets.purchase.purchase(web(eventId));
    const b = await tickets.purchase.purchase(web(eventId)); // 2 colisões e depois BBBB
    expect(a.code).toBe('CAT-AAAA-AAAA');
    expect(b.code).toBe('CAT-BBBB-BBBB');
    expect(await counts()).toEqual({ t: 2, j: 2 });
    await expect(
      db.query(
        `INSERT INTO tickets (event_id, code, status, price_cents, channel, buyer_email, buyer_user_id)
         VALUES ($1, 'CAT-AAAA-AAAA', 'pending', 100, 'web', 'x@test.local', $2)`,
        [eventId, buyer.userId],
      ),
    ).rejects.toThrow(/tickets_code_key/);
  });

  it('F03-AC10 após 5 colisões seguidas a compra falha sem deixar ingresso nem job', async () => {
    const { tickets } = build(() => 'CAT-AAAA-AAAA');
    const eventId = await insertEvent(db, ownerId, { capacity: 5 });
    await tickets.purchase.purchase(web(eventId));
    await expect(tickets.purchase.purchase(web(eventId))).rejects.toThrow();
    expect(await counts()).toEqual({ t: 1, j: 1 });
  });

  it('canal partner grava partner_key_id e buyer_user_id nulo', async () => {
    const { tickets } = build();
    const eventId = await insertEvent(db, ownerId, { capacity: 5 });
    const [k] = await db.query<{ id: string }>(
      "INSERT INTO partner_api_keys (name, key_hash) VALUES ('p', 'h-f03') RETURNING id",
    );
    const r = await tickets.purchase.purchase({
      channel: 'partner',
      eventId,
      partnerKeyId: k?.id as string,
      buyerEmail: 'api@test.local',
      cardNumber: card('0001'),
    });
    const t = await tickets.tickets.getById(r.ticketId);
    expect(t).toMatchObject({ channel: 'partner', partnerKeyId: k?.id, buyerUserId: null });
  });
});
