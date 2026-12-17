// F06 — seção "Ingressos" na página de gestão (app real, login real): marcadores, filtro e autorização.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { postCheckin } from '../../helpers/checkin.ts';
import { createTestDb, resetDb } from '../../helpers/db.ts';
import { type Actors, buildF03, publishedEvent, seedAndLogin } from '../../helpers/tickets.ts';
import { insertF06Ticket, pageLines, pageRows, ticketCount } from './helpers.ts';

const db = createTestDb();
const { app } = buildF03(db);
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

const NX = '00000000-0000-0000-0000-000000000000';
const at = (min: number) => new Date(Date.UTC(2026, 11, 17, 13, min));

const get = (cookie: string | null, eventId: string, ticketStatus?: string) =>
  app.inject({
    method: 'GET',
    url: `/organizer/events/${eventId}${ticketStatus === undefined ? '' : `?ticketStatus=${ticketStatus}`}`,
    headers: cookie ? { cookie } : {},
  });

/** Cenário com 4 ingressos dos dois canais: confirmed web (check-in), declined partner, confirmed partner, pending web. */
async function scenario(): Promise<{ e: string; codes: string[] }> {
  const e = await publishedEvent(db, who.aId, 10);
  const t = [
    await insertF06Ticket(db, {
      eventId: e,
      status: 'confirmed',
      buyerUserId: who.pId,
      buyerEmail: 'participante@catraca.local',
      checkedIn: true,
      createdAt: at(1),
    }),
    await insertF06Ticket(db, {
      eventId: e,
      status: 'declined',
      channel: 'partner',
      buyerEmail: 'cliente@example.com',
      priceCents: 15_000,
      createdAt: at(2),
    }),
    await insertF06Ticket(db, {
      eventId: e,
      status: 'confirmed',
      channel: 'partner',
      buyerEmail: 'cliente@example.com',
      priceCents: 15_000,
      createdAt: at(3),
    }),
    await insertF06Ticket(db, {
      eventId: e,
      status: 'pending',
      buyerUserId: who.pId,
      buyerEmail: 'participante@catraca.local',
      priceCents: 15_000,
      createdAt: at(4),
    }),
  ];
  return { e, codes: t.map((x) => x.code) };
}

describe('F06 seção "Ingressos" na gestão (HTTP)', () => {
  it('X16 a seção vive na mesma URL da gestão, depois do painel e do check-in, com a lista completa', async () => {
    const { e, codes } = await scenario();
    const res = await get(who.A, e);
    expect(res.statusCode).toBe(200);
    const dash = res.body.indexOf('data-dashboard');
    const chk = res.body.indexOf('data-checkin-form');
    const sec = res.body.indexOf('<section data-event-tickets-section>');
    expect(dash).toBeGreaterThan(-1);
    expect(chk).toBeGreaterThan(dash);
    expect(sec).toBeGreaterThan(chk);
    expect(res.body.match(/<section data-event-tickets-section>/g)).toHaveLength(1);
    expect(pageLines(res.body)).toEqual([
      `${codes[0]}|confirmed|web|true|10000`,
      `${codes[1]}|declined|partner|false|15000`,
      `${codes[2]}|confirmed|partner|false|15000`,
      `${codes[3]}|pending|web|false|15000`,
    ]);
    expect(ticketCount(res.body)).toEqual({ count: 4, filter: 'all' });
    expect(res.body).toContain(`<form method="get" action="/organizer/events/${e}" data-ticket-filter-form>`);
  });

  it('X16 F06-AC07 evento de outro organizador → 404 idêntico ao de evento inexistente, sem dados dos ingressos', async () => {
    const { e, codes } = await scenario();
    const nx = await get(who.B, NX);
    for (const filter of [undefined, 'confirmed', 'all']) {
      const res = await get(who.B, e, filter);
      expect(res.statusCode).toBe(404);
      expect(res.body).toBe(nx.body);
      for (const c of codes) expect(res.body).not.toContain(c);
      expect(res.body).not.toMatch(
        /data-event-ticket|data-ticket-count|participante@catraca|cliente@example/,
      );
    }
    expect(nx.statusCode).toBe(404);
  });

  it('X18 F06-AC07 participante → 403 e visitante → login, com e sem ticketStatus, sem dados dos ingressos', async () => {
    const { e, codes } = await scenario();
    for (const filter of [undefined, 'confirmed']) {
      const p = await get(who.P, e, filter);
      expect(p.statusCode).toBe(403);
      for (const c of codes) expect(p.body).not.toContain(c);
      expect(p.body).not.toContain('data-event-ticket');

      const v = await get(null, e, filter);
      expect(v.statusCode).toBe(303);
      expect(String(v.headers.location)).toMatch(/^\/login\?next=/);
      for (const c of codes) expect(v.body).not.toContain(c);
    }
  });

  it('F06-AC04 filtro por status via HTTP: só o status pedido; inválido, vazio, all e repetido → todos', async () => {
    const { e } = await scenario();
    const expected: Record<string, number> = {
      pending: 1,
      confirmed: 2,
      declined: 1,
      cancelled: 0,
      refunded: 0,
    };
    for (const [s, n] of Object.entries(expected)) {
      const res = await get(who.A, e, s);
      expect(res.statusCode).toBe(200);
      expect(ticketCount(res.body)).toEqual({ count: n, filter: s });
      const rows = pageRows(res.body);
      expect(rows).toHaveLength(n);
      expect(rows.every((r) => r.status === s)).toBe(true);
      if (n === 0) {
        expect(res.body).toContain('<p data-event-tickets-empty>Nenhum ingresso.</p>');
        expect(res.body).not.toContain('<table data-event-tickets>');
      }
      expect(res.body).toContain(`<option value="${s}" selected>`);
    }
    for (const f of ['all', 'xyz', '', 'CONFIRMED']) {
      const res = await get(who.A, e, f);
      expect(res.statusCode).toBe(200);
      expect(ticketCount(res.body)).toEqual({ count: 4, filter: 'all' });
    }
    const rep = await app.inject({
      method: 'GET',
      url: `/organizer/events/${e}?ticketStatus=confirmed&ticketStatus=pending`,
      headers: { cookie: who.A },
    });
    expect(rep.statusCode).toBe(200);
    expect(ticketCount(rep.body)).toEqual({ count: 4, filter: 'all' });
  });

  it('F06-AC02 evento sem ingressos: contagem 0 e marcador de vazio, sem tabela', async () => {
    const e = await publishedEvent(db, who.aId, 5);
    const res = await get(who.A, e);
    expect(res.statusCode).toBe(200);
    expect(ticketCount(res.body)).toEqual({ count: 0, filter: 'all' });
    expect(res.body).toContain('<p data-event-tickets-empty>Nenhum ingresso.</p>');
    expect(res.body).not.toContain('<table data-event-tickets>');
  });

  it('F06-AC08 buyer_email com HTML inserido por SQL é exibido escapado na página real', async () => {
    const e = await publishedEvent(db, who.aId, 5);
    await insertF06Ticket(db, {
      eventId: e,
      status: 'confirmed',
      channel: 'partner',
      buyerEmail: '<script>alert(1)</script>@x.com',
    });
    const res = await get(who.A, e);
    expect(res.body).not.toContain('<script>alert');
    expect(res.body).toContain('&lt;script&gt;alert(1)&lt;/script&gt;@x.com');
  });

  it('X16 o re-render do POST de check-in inclui a seção com a lista completa e o check-in refletido', async () => {
    const { e, codes } = await scenario();
    const code = codes[2] as string; // confirmed partner, ainda sem check-in
    const res = await postCheckin(app, who.A, e, code);
    expect(res.statusCode).toBe(200);
    expect(ticketCount(res.body)).toEqual({ count: 4, filter: 'all' });
    expect(pageLines(res.body)).toContain(`${code}|confirmed|partner|true|15000`);
  });
});
