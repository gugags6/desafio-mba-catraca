// F07-AC10 — inspeção: o módulo não acessa o banco nem reimplementa R05; só usa listPublic() de F02.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const DIR = resolve(import.meta.dirname, '..', '..', '..', 'src', 'modules', 'showcase-search');
const files = readdirSync(DIR).filter((f) => f.endsWith('.ts'));
const sources = files.map((f) => ({ file: f, text: readFileSync(join(DIR, f), 'utf8') }));

describe('F07 limites do módulo', () => {
  it('F07-AC10 sem SQL, Db, transação nem fórmula de vagas; a fonte é listPublic()', () => {
    expect(files.length).toBeGreaterThan(0);
    const forbidden =
      /SELECT|withTransaction|deps\.db|\bDb\b|shared\/db|computeAvailableSeats|capacity|countOccupiedSeats/;
    const hits = sources.filter((s) => forbidden.test(s.text)).map((s) => s.file);
    expect(hits).toEqual([]);
    expect(sources.some((s) => s.text.includes('listPublic()'))).toBe(true);
  });

  it('F07-AC10 importa outros módulos só pelo index.ts de events (sem identity, tickets, checkin, dashboard, partner-api)', () => {
    const imports = sources.flatMap((s) =>
      [...s.text.matchAll(/from\s+'(\.\.\/[^']+)'/g)].map((m) => m[1] as string),
    );
    const otherModules = imports.filter((p) => p.startsWith('../') && !p.startsWith('../../'));
    expect([...new Set(otherModules)]).toEqual(['../events/index.ts']);
  });
});
