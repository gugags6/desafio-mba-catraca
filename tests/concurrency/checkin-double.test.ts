// F04-AC08: check-ins SIMULTÂNEOS do mesmo código confirmed, por HTTP real (servidor em porta efêmera + fetch)
// → exatamente 1 "Entrada liberada" e as demais "Ingresso já utilizado". Rodadas com ingressos novos.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkinResult, fixtureTicket } from '../helpers/checkin.ts';
import { createTestDb, resetDb } from '../helpers/db.ts';
import { FORM } from '../helpers/identity.ts';
import { type Actors, buildF03, publishedEvent, seedAndLogin } from '../helpers/tickets.ts';

const db = createTestDb();
const { app } = buildF03(db);
let who: Actors;
let base = '';
const N = 10;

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

function one(eventId: string, code: string): Promise<string> {
  return fetch(`${base}/organizer/events/${eventId}/checkin`, {
    method: 'POST',
    headers: { ...FORM, cookie: who.A, origin: base },
    body: new URLSearchParams({ code }).toString(),
  }).then(async (r) => `${r.status} ${checkinResult(await r.text())}`);
}

function burst(eventId: string, code: string): Promise<string[]> {
  const body = new URLSearchParams({ code }).toString();
  return Promise.all(
    Array.from({ length: N }, () =>
      fetch(`${base}/organizer/events/${eventId}/checkin`, {
        method: 'POST',
        headers: { ...FORM, cookie: who.A, origin: base },
        body,
      }).then(async (r) => `${r.status} ${checkinResult(await r.text())}`),
    ),
  );
}

describe('F04-AC08 check-in concorrente por HTTP real', () => {
  for (const round of [1, 2, 3]) {
    it(`F04-AC08 rodada ${round}: ${N} check-ins simultâneos do mesmo código → 1 "Entrada liberada" e ${N - 1} "Ingresso já utilizado"`, async () => {
      const e = await publishedEvent(db, who.aId, 10);
      const channel = round === 2 ? 'partner' : 'web';
      const t = await fixtureTicket(db, {
        eventId: e,
        status: 'confirmed',
        channel,
        buyerUserId: channel === 'web' ? who.pId : undefined,
      });
      const results = await burst(e, t.code);
      const ok = results.filter((r) => r === '200 ok | Entrada liberada').length;
      const used = results.filter((r) => r === '200 alreadyUsed | Ingresso já utilizado').length;
      console.info(
        `[F04-AC08] rodada ${round} (${channel}): ok=${ok} alreadyUsed=${used} outros=${N - ok - used}`,
      );
      expect({ ok, used }).toEqual({ ok: 1, used: N - 1 });
      const [row] = await db.query<{ checked_in: boolean; status: string }>(
        'SELECT checked_in, status FROM tickets WHERE id = $1',
        [t.id],
      );
      expect(row).toEqual({ checked_in: true, status: 'confirmed' });
    });
  }

  it('R10 check-in × cancelamento simultâneos (10×): o resultado é coerente com uma das ordens', async () => {
    for (let i = 0; i < 10; i++) {
      const e = await publishedEvent(db, who.aId, 10);
      const t = await fixtureTicket(db, { eventId: e, status: 'confirmed', buyerUserId: who.pId });
      const [res] = await Promise.all([
        one(e, t.code),
        fetch(`${base}/organizer/events/${e}/cancel`, {
          method: 'POST',
          redirect: 'manual',
          headers: { cookie: who.A, origin: base },
        }),
      ]);
      const [row] = await db.query<{ status: string; checked_in: boolean }>(
        'SELECT status, checked_in FROM tickets WHERE id = $1',
        [t.id],
      );
      expect(row?.status).toBe('refunded'); // cancelamento sempre conclui
      // ou entrou antes do cancelamento (checked_in) ou viu o evento cancelado — nunca "ok" sem registro
      if (row?.checked_in) expect(res).toBe('200 ok | Entrada liberada');
      else expect(res).toBe('200 cancelled | Evento cancelado');
    }
  });
});
