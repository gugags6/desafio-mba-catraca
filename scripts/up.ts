// `npm run up` — comando único: dependências → PostgreSQL (Docker) → migrations → seed → aplicação.
// Idempotente: rodar de novo reinicia a aplicação sem duplicar dados.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  appHost,
  appPort,
  checkDocker,
  checkNode,
  ensureEnv,
  fail,
  isPortFree,
  LOG_FILE,
  log,
  ok,
  ROOT,
  RUN_DIR,
  runOrFail,
  stopApp,
  waitForHealth,
  writePid,
} from './lib.ts';

log('Verificando pré-requisitos');
checkNode();
checkDocker();
ensureEnv();

if (!existsSync(join(ROOT, 'node_modules', '.package-lock.json'))) {
  log('Instalando dependências (npm ci)');
  runOrFail('npm', ['ci', '--no-audit', '--no-fund'], 'npm ci');
}

if ((await stopApp()) === 'stopped') ok('instância anterior da aplicação encerrada');

const port = appPort();
const host = appHost();
if (!(await isPortFree(port, host))) {
  fail(`A porta ${port} já está em uso por outro processo. Libere-a ou defina outra PORT no .env.`);
}

log('Subindo PostgreSQL (docker compose)');
runOrFail('docker', ['compose', 'up', '-d', '--wait'], 'docker compose up');
ok(`PostgreSQL saudável em 127.0.0.1:${process.env.DB_PORT || 5433}`);

log('Aplicando migrations');
runOrFail(process.execPath, ['src/shared/db/migrate-cli.ts'], 'migrations');

log('Executando seed (idempotente)');
runOrFail(process.execPath, ['db/seed/cli.ts'], 'seed');

log('Iniciando aplicação');
mkdirSync(RUN_DIR, { recursive: true });
const out = openSync(LOG_FILE, 'a');
const child = spawn(process.execPath, ['src/main.ts'], {
  cwd: ROOT,
  detached: true,
  stdio: ['ignore', out, out],
  windowsHide: true,
});
if (child.pid === undefined) fail('não foi possível iniciar a aplicação');
writePid(child.pid);
child.unref();

const baseUrl = `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}`;
if (!(await waitForHealth(`${baseUrl}/health`, 30_000))) {
  await stopApp();
  const tail = readFileSync(LOG_FILE, 'utf8').split('\n').slice(-20).join('\n');
  fail(`a aplicação não respondeu em ${baseUrl}/health. Últimas linhas de .run/app.log:\n${tail}`);
}
ok(`aplicação saudável (PID ${child.pid}, logs em .run/app.log)`);

const e = process.env;
console.log(`
  Catraca no ar 🎟️
  ─────────────────────────────────────────────────────────────
  Aplicação ........ ${baseUrl}
  Health ........... ${baseUrl}/health
  API de parceiros . ${baseUrl}/api/partner   (header X-Api-Key)
  PostgreSQL ....... 127.0.0.1:${e.DB_PORT || 5433}  db=${e.POSTGRES_DB || 'catraca'}

  Credenciais locais (seed)
    Organizador A .. ${e.SEED_ORGANIZER_A_EMAIL} / ${e.SEED_ORGANIZER_A_PASSWORD}
    Organizador B .. ${e.SEED_ORGANIZER_B_EMAIL} / ${e.SEED_ORGANIZER_B_PASSWORD}
    Participante ... ${e.SEED_PARTICIPANT_EMAIL} / ${e.SEED_PARTICIPANT_PASSWORD}
    X-Api-Key ...... ${e.PARTNER_API_KEY_SEED}

  Gateway: simulado (GATEWAY_DELAY_SCALE=${e.GATEWAY_DELAY_SCALE || 1})
  Para encerrar tudo: npm run down
`);
