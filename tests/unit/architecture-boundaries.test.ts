// Garante os limites entre módulos (docs/architecture/README.md §3):
// - shared/ não importa modules/;
// - um módulo só importa outro módulo pelo index.ts dele.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(import.meta.dirname, '..', '..', 'src');
const IMPORT_RE =
  /(?:import|export)\s[^'"]*?from\s+['"](\.{1,2}\/[^'"]+)['"]|import\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g;

function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? tsFiles(p) : p.endsWith('.ts') ? [p] : [];
  });
}

function violations(): string[] {
  const out: string[] = [];
  for (const file of tsFiles(SRC)) {
    const rel = relative(SRC, file).split(sep);
    const ownModule = rel[0] === 'modules' ? rel[1] : null;
    for (const m of readFileSync(file, 'utf8').matchAll(IMPORT_RE)) {
      const spec = m[1] ?? m[2] ?? '';
      const target = relative(SRC, resolve(file, '..', spec)).split(sep);
      if (target[0] !== 'modules') continue;
      if (rel[0] === 'shared') out.push(`${rel.join('/')} → ${spec} (shared não importa modules)`);
      const targetModule = target[1];
      if (ownModule !== targetModule && target.slice(2).join('/') !== 'index.ts') {
        out.push(`${rel.join('/')} → ${spec} (use o index.ts do módulo ${targetModule})`);
      }
    }
  }
  return out;
}

describe('limites entre módulos', () => {
  it('nenhum import cruza fronteiras de módulo fora do index.ts', () => {
    expect(violations()).toEqual([]);
  });
});
