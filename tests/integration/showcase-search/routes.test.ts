// F07 — GET /search pela app real (F01 + F02 + … + F07), contra o PostgreSQL.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SEARCH_MESSAGES } from '../../../src/modules/showcase-search/criteria.ts';
import { createTestDb, resetDb } from '../../helpers/db.ts';
import { type Actors, buildF03, seedAndLogin } from '../../helpers/tickets.ts';
import { articleIds, insertSearchEvent, search } from './helpers.ts';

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

const vitrine = async (cookie?: string) =>
  articleIds((await app.inject({ method: 'GET', url: '/', headers: cookie ? { cookie } : {} })).body);

describe('F07 GET /search', () => {
  it('F07-AC01 sem filtros lista os mesmos eventos de /, na mesma ordem, para visitante, participante e organizador', async () => {
    // inseridos fora de ordem para provar que a ordem vem de listPublic (startsAt, id)
    const late = await insertSearchEvent(db, who.aId, { name: 'Tarde', startsAt: '2030-05-01T20:00:00Z' });
    const early = await insertSearchEvent(db, who.aId, { name: 'Cedo', startsAt: '2030-04-01T20:00:00Z' });
    const sold = await insertSearchEvent(db, who.aId, {
      name: 'Lotado',
      startsAt: '2030-04-15T20:00:00Z',
      capacity: 1,
    });
    await db.query(
      `INSERT INTO tickets (event_id, code, status, price_cents, channel, buyer_email, buyer_user_id)
       VALUES ($1, 'CAT-F7AA-0001', 'confirmed', 10000, 'web', 'x@test.local', $2)`,
      [sold, who.pId],
    );
    await insertSearchEvent(db, who.aId, {
      name: 'Rascunho',
      startsAt: '2030-04-02T20:00:00Z',
      status: 'draft',
    });

    for (const cookie of [undefined, who.P, who.A]) {
      const r = await search(app, {}, cookie);
      expect(r.status).toBe(200);
      expect(r.ids).toEqual([early, sold, late]);
      expect(r.ids).toEqual(await vitrine(cookie));
      expect(r.body).toContain('data-search-count="3"');
    }
  });

  it('F07-AC02 rascunho e cancelado com nome correspondente nunca aparecem', async () => {
    const pub = await insertSearchEvent(db, who.aId, {
      name: 'Festa Junina zz7',
      startsAt: '2030-06-01T20:00:00Z',
    });
    await insertSearchEvent(db, who.aId, {
      name: 'Festa Junina zz7 rascunho',
      startsAt: '2030-06-01T20:00:00Z',
      status: 'draft',
    });
    await insertSearchEvent(db, who.aId, {
      name: 'Festa Junina zz7 cancelada',
      startsAt: '2030-06-01T20:00:00Z',
      status: 'cancelled',
    });
    for (const q of ['zz7', 'rascunho', 'cancelada']) {
      const r = await search(app, { q });
      expect(r.status).toBe(200);
      expect(r.ids).toEqual(q === 'zz7' ? [pub] : []);
    }
    const none = await search(app, { q: 'rascunho' });
    expect(none.body).toContain('data-search-count="0"');
    expect(none.body).toContain('data-search-empty');
  });

  it('F07-AC03 texto via HTTP: acentos, caixa e espaços; nome ou local', async () => {
    const e1 = await insertSearchEvent(db, who.aId, {
      name: 'Festa São João',
      venue: 'Arena Norte',
      startsAt: '2030-03-10T02:30:00Z',
    });
    const e2 = await insertSearchEvent(db, who.aId, {
      name: 'Show',
      venue: 'Galpão Zéfiro',
      startsAt: '2030-03-11T15:00:00Z',
    });
    expect((await search(app, { q: '  SAO JOAO ' })).ids).toEqual([e1]);
    expect((await search(app, { q: 'galpao ZEFIRO' })).ids).toEqual([e2]);
    expect((await search(app, { q: '   ' })).ids).toEqual([e1, e2]);
  });

  it('F07-AC04 via HTTP: 23:30 locais de D entram em to=D e não em from=D+1', async () => {
    const e1 = await insertSearchEvent(db, who.aId, { name: 'Noite', startsAt: '2030-03-10T02:30:00Z' });
    const e2 = await insertSearchEvent(db, who.aId, { name: 'Dia', startsAt: '2030-03-11T15:00:00Z' });
    expect((await search(app, { from: '2030-03-09', to: '2030-03-09' })).ids).toEqual([e1]);
    expect((await search(app, { from: '2030-03-10', to: '2030-03-10' })).ids).toEqual([]);
    expect((await search(app, { from: '2030-03-10' })).ids).toEqual([e2]);
    expect((await search(app, { to: '2030-03-10' })).ids).toEqual([e1]);
  });

  it('F07-AC07 via HTTP: filtros combinados', async () => {
    const e1 = await insertSearchEvent(db, who.aId, {
      name: 'Festa São João',
      startsAt: '2030-03-10T02:30:00Z',
      capacity: 1,
    });
    const e2 = await insertSearchEvent(db, who.aId, { name: 'Show', startsAt: '2030-03-11T15:00:00Z' });
    await db.query(
      `INSERT INTO tickets (event_id, code, status, price_cents, channel, buyer_email, buyer_user_id)
       VALUES ($1, 'CAT-F7AB-0001', 'pending', 10000, 'web', 'x@test.local', $2)`,
      [e1, who.pId],
    );
    expect((await search(app, { from: '2030-03-11', available: '1' })).ids).toEqual([e2]);
    expect((await search(app, { to: '2030-03-10', available: '1' })).ids).toEqual([]);
    expect((await search(app, { q: 'sao joao', to: '2030-03-10' })).ids).toEqual([e1]);
  });

  it('F07-AC08 parâmetros inválidos → 422 com o campo marcado, valor preservado e nenhum <article>', async () => {
    await insertSearchEvent(db, who.aId, { name: 'Qualquer', startsAt: '2030-03-11T15:00:00Z' });
    const cases: Array<[Record<string, string>, string[]]> = [
      [{ from: '2030-02-30' }, ['from']],
      [{ from: '2030-3-1' }, ['from']],
      [{ from: '2030-03-12', to: '2030-03-11' }, ['to']],
      [{ q: 'a'.repeat(101) }, ['q']],
      [{ from: 'abc', to: 'xyz' }, ['from', 'to']],
    ];
    for (const [params, fields] of cases) {
      const r = await search(app, params);
      expect(r.status).toBe(422);
      expect([...r.body.matchAll(/data-search-error="(\w+)"/g)].map((m) => m[1])).toEqual(fields);
      expect(r.ids).toEqual([]);
      expect(r.body).not.toContain('data-search-count');
      expect(r.body).toContain('data-search-form');
    }
    const bad = await search(app, { from: '2030-02-30' });
    expect(bad.body).toContain('value="2030-02-30"');
    expect(bad.body).toContain(SEARCH_MESSAGES.invalidDate);
    const ok100 = await search(app, { q: 'a'.repeat(100) });
    expect(ok100.status).toBe(200);
    expect(ok100.ids).toEqual([]);
  });

  it('F07-AC09 q=<script> é exibido escapado', async () => {
    const r = await search(app, { q: '<script>alert(1)</script>' });
    expect(r.status).toBe(200);
    expect(r.body).not.toContain('<script>alert');
    expect(r.body).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });
});
