// X14 (R07 com os dois canais): 30 compras SIMULTÂNEAS por HTTP real, 15 pela vitrine + 15 pela API,
// em evento de lotação 5 → exatamente 5 aceitas no total. Rodadas com eventos novos.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, resetDb } from '../helpers/db.ts';
import { FORM } from '../helpers/identity.ts';
import { KEY } from '../helpers/partner.ts';
import { type Actors, buildF03, card, publishedEvent, seedAndLogin } from '../helpers/tickets.ts';

const db = createTestDb();
const { app } = buildF03(db);
let who: Actors;
let base = '';
const CAPACITY = 5;
const PER_CHANNEL = 15;

beforeAll(async () => {
  await app.ready();
  await resetDb(db);
  who = await seedAndLogin(app, db);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  if (!addr || typeof addr === 'string') throw new Error('sem endereço');
  base = `http://127.0.0.1:${addr.port}`;
});
afterAll(async () => {
  await app.close();
  await db.close();
});

type Outcome = { channel: 'web' | 'api'; status: number; body: string };

function web(eventId: string): Promise<Outcome> {
  return fetch(`${base}/events/${eventId}/purchase`, {
    method: 'POST',
    redirect: 'manual',
    headers: { ...FORM, cookie: who.P, origin: base },
    body: new URLSearchParams({ buyerEmail: 'web@example.com', cardNumber: card('0003') }).toString(),
  }).then(async (r) => ({ channel: 'web', status: r.status, body: await r.text() }));
}

function partner(eventId: string): Promise<Outcome> {
  return fetch(`${base}/api/partner/events/${eventId}/purchases`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': KEY },
    body: JSON.stringify({ buyerEmail: 'api@example.com', cardNumber: card('0003') }),
  }).then(async (r) => ({ channel: 'api', status: r.status, body: await r.text() }));
}

describe('X14 lotação compartilhada sob concorrência', () => {
  for (const round of [1, 2]) {
    it(`X14 rodada ${round}: 15 web + 15 API simultâneas, lotação 5 → 5 aceitas no total, 25 sold_out (evento novo)`, async () => {
      const e = await publishedEvent(db, who.aId, CAPACITY);
      // intercaladas, todas criadas antes de qualquer await
      const requests: Array<Promise<Outcome>> = [];
      for (let i = 0; i < PER_CHANNEL; i++) requests.push(web(e), partner(e));
      const results = await Promise.all(requests);

      const acceptedWeb = results.filter((r) => r.channel === 'web' && r.status === 303).length;
      const acceptedApi = results.filter((r) => r.channel === 'api' && r.status === 202).length;
      const soldOutWeb = results.filter((r) => r.channel === 'web' && r.status === 409).length;
      const soldOutApi = results.filter(
        (r) => r.channel === 'api' && r.status === 409 && r.body === '{"error":"sold_out"}',
      ).length;
      console.info(
        `[X14] rodada ${round}: aceitas web=${acceptedWeb} api=${acceptedApi} · sold_out web=${soldOutWeb} api=${soldOutApi}`,
      );
      expect(acceptedWeb + acceptedApi).toBe(CAPACITY);
      expect(soldOutWeb + soldOutApi).toBe(2 * PER_CHANNEL - CAPACITY);
      const [row] = await db.query<{ n: number; web: number; partner: number }>(
        `SELECT count(*)::int AS n,
                count(*) FILTER (WHERE channel = 'web')::int AS web,
                count(*) FILTER (WHERE channel = 'partner')::int AS partner
           FROM tickets WHERE event_id = $1 AND status IN ('pending','confirmed')`,
        [e],
      );
      expect(row).toEqual({ n: CAPACITY, web: acceptedWeb, partner: acceptedApi });
    });
  }
});
