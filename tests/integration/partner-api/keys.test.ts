import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { runSeed } from '../../../db/seed/seed.ts';
import { createEventsModule } from '../../../src/modules/events/index.ts';
import { createPartnerApiModule } from '../../../src/modules/partner-api/index.ts';
import { createGatewaySimulator } from '../../../src/modules/payments/index.ts';
import { createTicketsModule } from '../../../src/modules/tickets/index.ts';
import { hashApiKey } from '../../../src/shared/crypto/api-key.ts';
import { createTestDb, resetDb, testConfig } from '../../helpers/db.ts';

const config = testConfig();
const db = createTestDb();
afterAll(() => db.close());
const events = createEventsModule({ db });
const tickets = createTicketsModule({ db, events, gateway: createGatewaySimulator({ delayScale: 0.01 }) });
const { keys } = createPartnerApiModule({ db, events, tickets });

beforeEach(async () => {
  await resetDb(db);
  await runSeed(db, config);
});

describe('F05 PartnerKeyService', () => {
  it('X00a a chave seed autentica e devolve o id do parceiro', async () => {
    const r = await keys.authenticate(config.PARTNER_API_KEY_SEED);
    const [row] = await db.query<{ id: string }>('SELECT id FROM partner_api_keys');
    expect(r).toEqual({ partnerKeyId: row?.id });
  });

  it('F05-AC01 chave errada, vazia, só espaços, ausente ou gigante → null', async () => {
    for (const k of [
      'ck_errada',
      '',
      '   ',
      undefined,
      'x'.repeat(10_000),
      `${config.PARTNER_API_KEY_SEED}x`,
    ]) {
      expect(await keys.authenticate(k)).toBeNull();
    }
  });

  it('F05-AC01 chave revogada → null', async () => {
    await db.query('UPDATE partner_api_keys SET revoked_at = now()');
    expect(await keys.authenticate(config.PARTNER_API_KEY_SEED)).toBeNull();
  });

  it('F05-AC12 a chave não está em texto puro no banco: só o SHA-256', async () => {
    const rows = await db.query<Record<string, unknown>>('SELECT * FROM partner_api_keys');
    expect(JSON.stringify(rows)).not.toContain(config.PARTNER_API_KEY_SEED);
    expect(rows[0]?.key_hash).toBe(hashApiKey(config.PARTNER_API_KEY_SEED));
    expect(rows[0]?.key_hash).toMatch(/^[0-9a-f]{64}$/);
  });
});
