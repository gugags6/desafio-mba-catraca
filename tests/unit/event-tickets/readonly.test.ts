// F06 — inspeção automatizada do módulo: somente leitura, sem transições, sem módulos proibidos, sem preço vigente.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const DIR = resolve(import.meta.dirname, '..', '..', '..', 'src', 'modules', 'event-tickets');
const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.ts'))
  .map((f) => ({ name: f, text: readFileSync(join(DIR, f), 'utf8') }));

function hits(re: RegExp): string[] {
  return files.flatMap(({ name, text }) =>
    text
      .split('\n')
      .map((line, i) => ({ line, i }))
      .filter(({ line }) => re.test(line))
      .map(({ line, i }) => `${name}:${i + 1}: ${line.trim()}`),
  );
}

describe('F06 módulo event-tickets (inspeção)', () => {
  it('o módulo existe e tem a API pública em index.ts', () => {
    expect(files.map((f) => f.name)).toContain('index.ts');
  });

  it('F06-AC10 nenhum INSERT, UPDATE, DELETE nem transação no módulo', () => {
    expect(hits(/INSERT|UPDATE|DELETE|withTransaction|FOR UPDATE/)).toEqual([]);
  });

  it('F06-AC10 não usa transições de ingresso nem importa tickets, checkin, dashboard, partner-api ou payments', () => {
    expect(hits(/markCheckedIn|applyGatewayResult|cancelEventTickets/)).toEqual([]);
    expect(
      hits(
        /modules\/(tickets|checkin|dashboard|partner-api|payments)|\.\.\/(tickets|checkin|dashboard|partner-api|payments)\//,
      ),
    ).toEqual([]);
  });

  it('F06-AC03 a consulta não lê o preço vigente do evento (events.price_cents)', () => {
    expect(hits(/events\.price_cents|e\.price_cents/)).toEqual([]);
  });

  it('F06-AC09 o módulo não lê nem exibe buyer_user_id, partner_key_id, card_last4 nem payment_jobs', () => {
    expect(hits(/buyer_user_id|partner_key_id|card_last4|payment_jobs/)).toEqual([]);
  });
});
