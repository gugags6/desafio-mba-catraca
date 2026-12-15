// F02 — rotas via app.inject com a autenticação FAKE de B0 (Wave 1). X01/X02 com F01 real: contrato F02-C13.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createUser } from '../../helpers/auth.ts';
import { createTestDb, resetDb } from '../../helpers/db.ts';
import { buildEventsTestApp, eventForm, FORM, insertTickets, isoInDays, NONE } from '../../helpers/events.ts';

const db = createTestDb();
const { app } = buildEventsTestApp(db);

type User = Awaited<ReturnType<typeof createUser>>;
let A: User;
let B: User;
let P: User;

beforeAll(() => app.ready());
beforeEach(async () => {
  await resetDb(db);
  A = await createUser(db, 'organizer');
  B = await createUser(db, 'organizer');
  P = await createUser(db, 'participant');
});
afterAll(async () => {
  await app.close();
  await db.close();
});

async function create(user: User, overrides: Record<string, string> = {}) {
  const res = await app.inject({
    method: 'POST',
    url: '/organizer/events',
    headers: { ...FORM, ...user.headers },
    payload: eventForm(overrides),
  });
  const id = res.headers.location?.toString().split('/').pop() ?? '';
  return { res, id };
}
const post = (user: User | null, url: string, payload = '') =>
  app.inject({ method: 'POST', url, headers: { ...FORM, ...(user?.headers ?? {}) }, payload });
const get = (user: User | null, url: string) => app.inject({ url, headers: user?.headers ?? {} });
const count = async (sql: string, params: unknown[] = []) =>
  Number((await db.query<{ n: string }>(sql, params))[0]?.n);

describe('F02 criação e validação', () => {
  it('F02-AC01 POST /organizer/events cria draft do organizador logado e não aparece na vitrine', async () => {
    const { res, id } = await create(A, { price: '150,00' });
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe(`/organizer/events/${id}`);
    const [row] = await db.query<{ status: string; owner_id: string; price_cents: number }>(
      'SELECT status, owner_id, price_cents FROM events WHERE id = $1',
      [id],
    );
    expect(row).toEqual({ status: 'draft', owner_id: A.userId, price_cents: 15000 });
    expect((await get(null, '/')).body).not.toContain(id);
    expect((await get(null, `/events/${id}`)).statusCode).toBe(404);
  });

  it('F02-AC01 GET /organizer/events/new mostra o formulário', async () => {
    const res = await get(A, '/organizer/events/new');
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('data-page="event-new"');
  });

  const invalid: Array<[string, Record<string, string>, string]> = [
    ['nome vazio', { name: '' }, 'name'],
    ['local vazio', { venue: '' }, 'venue'],
    ['startsAt ausente', { startsAt: '' }, 'startsAt'],
    ['startsAt no passado', { startsAt: isoInDays(-1) }, 'startsAt'],
    ['startsAt igual a agora', { startsAt: new Date().toISOString() }, 'startsAt'],
    ['lotação não inteira', { capacity: '1.5' }, 'capacity'],
    ['lotação < 1', { capacity: '0' }, 'capacity'],
    ['preço = 0', { price: '0' }, 'price'],
    ['preço negativo', { price: '-1' }, 'price'],
  ];
  for (const [label, overrides, field] of invalid) {
    it(`F02-AC02 ${label} → 422 com data-field-error="${field}", nada gravado`, async () => {
      const { res } = await create(A, overrides);
      expect(res.statusCode).toBe(422);
      expect(res.body).toContain(`data-field-error="${field}"`);
      expect(await count('SELECT count(*) AS n FROM events')).toBe(0);
    });
  }

  it('F02-AC02 datetime-local é interpretado em America/Sao_Paulo', async () => {
    const { res, id } = await create(A, { startsAt: '2030-03-10T20:00' });
    expect(res.statusCode).toBe(303);
    const [row] = await db.query<{ s: Date }>('SELECT starts_at AS s FROM events WHERE id = $1', [id]);
    expect(row?.s.toISOString()).toBe('2030-03-10T23:00:00.000Z');
  });
});

describe('F02 edição, publicação, cancelamento', () => {
  it('F02-AC03 edição com startsAt no passado → 422; edição válida persiste', async () => {
    const { id } = await create(A);
    const bad = await post(A, `/organizer/events/${id}`, eventForm({ startsAt: isoInDays(-2) }));
    expect(bad.statusCode).toBe(422);
    expect(bad.body).toContain('A data de início deve estar no futuro.');
    const ok = await post(
      A,
      `/organizer/events/${id}`,
      eventForm({ name: 'Editado', capacity: '12', price: '175.50', startsAt: isoInDays(40) }),
    );
    expect(ok.statusCode).toBe(303);
    const [row] = await db.query('SELECT name, capacity, price_cents FROM events WHERE id = $1', [id]);
    expect(row).toEqual({ name: 'Editado', capacity: 12, price_cents: 17550 });
  });

  it('F02-AC03 GET /edit traz o formulário preenchido', async () => {
    const { id } = await create(A, { name: 'Show X', price: '175,50', capacity: '12' });
    const res = await get(A, `/organizer/events/${id}/edit`);
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('value="Show X"');
    expect(res.body).toContain('value="175,50"');
    expect(res.body).toContain('value="12"');
  });

  it('F02-AC04 publicar → aparece na lista e no detalhe da vitrine; draft por URL direta → 404', async () => {
    const { id } = await create(A, { capacity: '12' });
    const { id: draft } = await create(A);
    const pub = await post(A, `/organizer/events/${id}/publish`);
    expect(pub.statusCode).toBe(303);
    expect(pub.headers.location).toBe(`/organizer/events/${id}`);
    const home = await get(null, '/');
    expect(home.body).toMatch(new RegExp(`data-event-id="${id}"[^>]*data-available-seats="12"`));
    expect(home.body).not.toContain(draft);
    expect((await get(null, `/events/${id}`)).statusCode).toBe(200);
    const d = await get(null, `/events/${draft}`);
    expect(d.statusCode).toBe(404);
    expect(d.body).toContain('data-page="not-found"');
    expect((await get(null, '/events/nao-e-uuid')).statusCode).toBe(404);
    expect((await post(A, `/organizer/events/${id}/publish`)).statusCode).toBe(409); // já publicado
  });

  it('F02-AC05 cancelar → some da vitrine; publicar, editar e cancelar de novo → 409; status cancelled', async () => {
    const { id } = await create(A);
    await post(A, `/organizer/events/${id}/publish`);
    expect((await post(A, `/organizer/events/${id}/cancel`)).statusCode).toBe(303);
    expect((await get(null, '/')).body).not.toContain(id);
    expect((await get(null, `/events/${id}`)).statusCode).toBe(404);
    expect((await post(A, `/organizer/events/${id}/publish`)).statusCode).toBe(409);
    expect((await post(A, `/organizer/events/${id}`, eventForm())).statusCode).toBe(409);
    expect((await post(A, `/organizer/events/${id}`, eventForm({ name: '' }))).statusCode).toBe(409);
    expect((await post(A, `/organizer/events/${id}/cancel`)).statusCode).toBe(409);
    expect((await get(A, `/organizer/events/${id}/edit`)).statusCode).toBe(409);
    const [row] = await db.query<{ status: string; c: boolean }>(
      'SELECT status, cancelled_at IS NOT NULL AS c FROM events WHERE id = $1',
      [id],
    );
    expect(row).toEqual({ status: 'cancelled', c: true });
  });

  it('F02-AC06 2 pending + 1 confirmed (+1 declined): lotação 2 → 422; 3 → 303', async () => {
    const { id } = await create(A);
    await post(A, `/organizer/events/${id}/publish`);
    await insertTickets(db, id, P.userId, 'pending', 2);
    await insertTickets(db, id, P.userId, 'confirmed', 1);
    await insertTickets(db, id, P.userId, 'declined', 1);
    const to2 = await post(A, `/organizer/events/${id}`, eventForm({ capacity: '2' }));
    expect(to2.statusCode).toBe(422);
    expect(to2.body).toContain('data-field-error="capacity"');
    expect(to2.body).toContain('A lotação não pode ser menor que as vagas já ocupadas (3).');
    expect((await post(A, `/organizer/events/${id}`, eventForm({ capacity: '3' }))).statusCode).toBe(303);
    expect(await count('SELECT capacity AS n FROM events WHERE id = $1', [id])).toBe(3);
  });

  it('F02-AC07 alterar o preço não muda price_cents dos ingressos existentes', async () => {
    const { id } = await create(A);
    await post(A, `/organizer/events/${id}/publish`);
    await insertTickets(db, id, P.userId, 'confirmed', 3, 10_000);
    await insertTickets(db, id, P.userId, 'pending', 1, 10_000);
    const before = await db.query('SELECT id, price_cents FROM tickets ORDER BY id');
    expect((await post(A, `/organizer/events/${id}`, eventForm({ price: '999,99' }))).statusCode).toBe(303);
    expect(await db.query('SELECT id, price_cents FROM tickets ORDER BY id')).toEqual(before);
    expect(await count('SELECT price_cents AS n FROM events WHERE id = $1', [id])).toBe(99999);
  });
});

describe('F02 gestão e autorização', () => {
  it('F02-AC08 GET /organizer/events lista somente os eventos do próprio organizador', async () => {
    const { id: ea } = await create(A, { name: 'Evento de A' });
    const { id: eb } = await create(B, { name: 'Evento de B' });
    const la = await get(A, '/organizer/events');
    const lb = await get(B, '/organizer/events');
    expect(la.body).toContain(`data-event-id="${ea}"`);
    expect(la.body).not.toContain(eb);
    expect(la.body).not.toContain('Evento de B');
    expect(lb.body).toContain(`data-event-id="${eb}"`);
    expect(lb.body).not.toContain(ea);
  });

  it('F02-AC09 cada evento tem página de gestão em URL própria com os dados daquele evento', async () => {
    const { id: e1 } = await create(A, { name: 'Primeiro', capacity: '12', price: '150,00' });
    const { id: e2 } = await create(A, { name: 'Segundo', capacity: '3' });
    await post(A, `/organizer/events/${e1}/publish`);
    const p1 = await get(A, `/organizer/events/${e1}`);
    const p2 = await get(A, `/organizer/events/${e2}`);
    expect(p1.statusCode).toBe(200);
    expect(p1.body).toContain('data-page="event-management"');
    expect(p1.body).toContain('data-event-status="published"');
    expect(p1.body).toContain('data-available-seats="12"');
    expect(p1.body).toContain('data-event-price-cents="15000"');
    expect(p1.body).toContain('data-capacity="12"');
    expect(p1.body).toContain('Primeiro');
    expect(p1.body).not.toContain('Segundo');
    expect(p2.body).toContain('data-event-status="draft"');
    expect(p2.body).toContain('data-available-seats="3"');
  });

  it('F02-AC10 organizador B recebe 404 idêntico ao inexistente em todas as rotas de gestão; banco intacto', async () => {
    const { id } = await create(A, { name: 'Show Secreto de A', capacity: '77', price: '123,45' });
    const snapshot = await db.query('SELECT * FROM events');
    const reference = await get(B, `/organizer/events/${NONE}`);
    expect(reference.statusCode).toBe(404);
    const attempts = [
      () => get(B, `/organizer/events/${id}`),
      () => get(B, `/organizer/events/${id}/edit`),
      () => post(B, `/organizer/events/${id}`, eventForm({ name: 'Hack', capacity: '1' })),
      () => post(B, `/organizer/events/${id}`, 'name=Hack&capacity=1'), // inválido: posse antes do 422
      () => post(B, `/organizer/events/${id}/publish`),
      () => post(B, `/organizer/events/${id}/cancel`),
    ];
    for (const attempt of attempts) {
      const res = await attempt();
      expect(res.statusCode).toBe(404);
      expect(res.body).toBe(reference.body);
      expect(res.body).not.toContain('Show Secreto');
      expect(res.body).not.toContain('77');
    }
    expect(await db.query('SELECT * FROM events')).toEqual(snapshot);
  });

  it('F02-AC11 vitrine e gestão mostram capacity − (pending + confirmed); cancelado → 0', async () => {
    const { id } = await create(A, { capacity: '10' });
    await post(A, `/organizer/events/${id}/publish`);
    await insertTickets(db, id, P.userId, 'pending', 2);
    await insertTickets(db, id, P.userId, 'confirmed', 3);
    for (const s of ['declined', 'cancelled', 'refunded'] as const)
      await insertTickets(db, id, P.userId, s, 1);
    expect((await get(null, `/events/${id}`)).body).toContain('data-available-seats="5"');
    expect((await get(null, '/')).body).toMatch(
      new RegExp(`data-event-id="${id}"[^>]*data-available-seats="5"`),
    );
    await post(A, `/organizer/events/${id}/cancel`);
    expect((await get(A, `/organizer/events/${id}`)).body).toContain('data-available-seats="0"');
  });

  it('X04 (parte F02) draft e cancelado não são expostos publicamente (lista e detalhe)', async () => {
    const { id: d } = await create(A);
    const { id: c } = await create(A);
    await post(A, `/organizer/events/${c}/publish`);
    await post(A, `/organizer/events/${c}/cancel`);
    const home = await get(null, '/');
    for (const id of [d, c]) {
      expect(home.body).not.toContain(id);
      expect((await get(null, `/events/${id}`)).statusCode).toBe(404);
    }
  });
});
