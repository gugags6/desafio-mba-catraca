// F05-AC11: a API de parceiros não tem regra de lotação, compra ou estado. Tudo vem de F02/F03.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const DIR = resolve(import.meta.dirname, '..', '..', '..', 'src', 'modules', 'partner-api');
const files = readdirSync(DIR).filter((f) => f.endsWith('.ts'));
const source = files.map((f) => readFileSync(join(DIR, f), 'utf8')).join('\n');

describe('F05-AC11 serviço único de compra', () => {
  it('F05-AC11 o módulo partner-api não contém SQL de compra, lock ou contagem de vagas', () => {
    expect(files.length).toBeGreaterThan(0);
    for (const forbidden of [
      /INSERT\s+INTO\s+tickets/i,
      /UPDATE\s+tickets/i,
      /FOR\s+UPDATE/i,
      /FOR\s+SHARE/i,
      /count\(/i,
      /FROM\s+tickets/i,
      /FROM\s+events/i,
      /payment_jobs/i,
      /capacity/i,
    ]) {
      expect(source, String(forbidden)).not.toMatch(forbidden);
    }
  });

  it('F05-AC11 a rota de compra chama PurchaseService.purchase com channel "partner"', () => {
    expect(source).toMatch(/purchase\.purchase\(\{\s*channel: 'partner'/);
    // e só consulta SQL de partner_api_keys
    const sql = source.match(/(SELECT|INSERT|UPDATE|DELETE)\s[^`']*/gi) ?? [];
    for (const s of sql) expect(s).toMatch(/partner_api_keys/);
  });
});
