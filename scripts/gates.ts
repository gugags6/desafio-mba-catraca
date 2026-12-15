// `npm run gates` — lint + typecheck + testes automatizados (unit, integration, concurrency).
// Garante o PostgreSQL no ar (os testes usam o banco isolado `catraca_test`); não inicia a aplicação.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { checkDocker, fail, log, ok, ROOT, run, runOrFail } from './lib.ts';

if (existsSync(join(ROOT, '.env'))) process.loadEnvFile(join(ROOT, '.env'));
if (!existsSync(join(ROOT, 'node_modules', '.package-lock.json'))) {
  log('Instalando dependências (npm ci)');
  runOrFail('npm', ['ci', '--no-audit', '--no-fund'], 'npm ci');
}

checkDocker();
log('Garantindo PostgreSQL (docker compose)');
runOrFail('docker', ['compose', 'up', '-d', '--wait'], 'docker compose up');

const gates: Array<[string, string]> = [
  ['lint', 'Lint (Biome)'],
  ['typecheck', 'Typecheck (tsc --noEmit)'],
  ['test', 'Testes (Vitest)'],
];
const results: Array<[string, boolean]> = [];
for (const [script, label] of gates) {
  log(label);
  results.push([label, run('npm', ['run', '--silent', script]) === 0]);
}

console.log('\n  Resultado dos gates');
for (const [label, passed] of results)
  (passed ? ok : (m: string) => console.log(`\x1b[31m  ✗\x1b[0m ${m}`))(label);
if (results.some(([, passed]) => !passed)) fail('gates reprovados');
ok('todos os gates passaram');
