// F07 — a busca acompanha F02 (publicar, cancelar), F03 (compra real, gateway) e bate com F04 e F05 (X19).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { OrganizerContext } from '../../../src/shared/contracts/identity.ts';
import { createTestDb, resetDb } from '../../helpers/db.ts';
import { eventForm, FORM } from '../../helpers/events.ts';
import { api, buyApi } from '../../helpers/partner.ts';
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
import { search, seatsIn } from './helpers.ts';

const db = createTestDb();
const { app, modules, worker } = buildF03(db);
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

/** Cria pelo formulário real de F02 (rascunho) e devolve o id. */
async function createEvent(fields: Record<string, string>): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/organizer/events',
    headers: { ...FORM, cookie: who.A },
    payload: eventForm(fields),
  });
  expect(res.statusCode).toBe(303);
  const id = /\/organizer\/events\/([0-9a-f-]+)$/.exec(String(res.headers.location))?.[1];
  if (!id) throw new Error('evento não criado');
  return id;
}

async function organizerAction(eventId: string, action: 'publish' | 'cancel'): Promise<void> {
  const res = await app.inject({
    method: 'POST',
    url: `/organizer/events/${eventId}/${action}`,
    headers: { cookie: who.A },
  });
  expect(res.statusCode).toBe(303);
}

/** Processa jobs do gateway até o ingresso sair de `pending`. */
async function settle(ticketId: string): Promise<string | undefined> {
  for (let i = 0; i < 10; i++) {
    await makeJobsDue(db);
    await worker.runOnce();
    const s = await ticketStatus(db, ticketId);
    if (s !== 'pending') return s;
  }
  return ticketStatus(db, ticketId);
}

const TOKEN = 'buscaflow7';

describe('F07 busca integrada às outras features', () => {
  it('X19 publicar faz aparecer, cancelar faz sumir; compra real que esgota tira de available=1 (F07-AC05)', async () => {
    const e = await createEvent({ name: `Festa ${TOKEN}`, capacity: '1' });
    expect((await search(app, { q: TOKEN })).ids).toEqual([]); // rascunho (R02)

    await organizerAction(e, 'publish');
    expect((await search(app, { q: TOKEN })).ids).toEqual([e]);
    expect((await search(app, { q: TOKEN, available: '1' })).ids).toEqual([e]);

    // pending ocupa a vaga (R05)
    const declined = await buyWeb(app, who.P, e, card('0002'));
    expect(declined.status).toBe(303);
    const pending = await search(app, { q: TOKEN });
    expect(pending.ids).toEqual([e]);
    expect(seatsIn(pending.body, e)).toBe(0);
    expect((await search(app, { q: TOKEN, available: '1' })).ids).toEqual([]);

    // recusa do gateway devolve a vaga
    expect(await settle(declined.ticketId as string)).toBe('declined');
    expect((await search(app, { q: TOKEN, available: '1' })).ids).toEqual([e]);

    // compra aprovada esgota: some de available=1, continua sem o filtro
    const approved = await buyWeb(app, who.P, e, card('0001'));
    expect(await settle(approved.ticketId as string)).toBe('confirmed');
    expect((await search(app, { q: TOKEN, available: '1' })).ids).toEqual([]);
    const soldOut = await search(app, { q: TOKEN });
    expect(soldOut.ids).toEqual([e]);
    expect(soldOut.body).toContain('Esgotado');

    await organizerAction(e, 'cancel');
    expect((await search(app, { q: TOKEN })).ids).toEqual([]);
    const all = await search(app);
    const home = await app.inject({ method: 'GET', url: '/' });
    expect(all.ids).not.toContain(e);
    expect(home.body).not.toContain(e);
  });

  it('F07-AC06 availableSeats igual em /search, /, API de parceiros e painel (compras web e API)', async () => {
    const e = await createEvent({ name: `Show ${TOKEN}`, capacity: '5' });
    await organizerAction(e, 'publish');
    expect((await buyWeb(app, who.P, e, card('0003'))).status).toBe(303); // pending
    expect((await buyApi(app, e, card('0003'))).statusCode).toBe(202); // pending, canal partner
    const approved = await buyWeb(app, who.P, e, card('0001'));
    expect(await settle(approved.ticketId as string)).toBe('confirmed');

    const inSearch = seatsIn((await search(app, { q: TOKEN })).body, e);
    const inHome = seatsIn((await app.inject({ method: 'GET', url: '/' })).body, e);
    const apiEvents = (await api(app, 'GET', '/api/partner/events')).json() as Array<{
      id: string;
      availableSeats: number;
    }>;
    const inApi = apiEvents.find((x) => x.id === e)?.availableSeats;
    const organizer: OrganizerContext = {
      userId: who.aId,
      role: 'organizer',
      name: 'Organizador A',
      email: config.SEED_ORGANIZER_A_EMAIL,
    };
    const inDashboard = (await modules.dashboard.service.getMetrics(organizer, e)).availableSeats;

    expect(inSearch).toBe(2);
    expect([inHome, inApi, inDashboard]).toEqual([inSearch, inSearch, inSearch]);
  });
});
