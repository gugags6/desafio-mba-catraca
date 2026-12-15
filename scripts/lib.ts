// Utilitários do harness. SOMENTE módulos nativos do Node: estes scripts rodam em clone limpo,
// antes de `npm ci` instalar as dependências.
import { type SpawnSyncOptions, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';

const IS_WIN = process.platform === 'win32';

/**
 * No Windows, a letra do drive pode chegar minúscula (`a:\…`). O Vitest carrega então duas
 * instâncias do runner e todo `describe` falha com "reading 'config'" (reproduzido na Sessão 3).
 * Normalizamos para maiúscula, como o próprio Windows reporta em process.cwd().
 */
export function normalizeDrive(p: string): string {
  return IS_WIN ? p.replace(/^[a-z]:/, (d) => d.toUpperCase()) : p;
}

export const ROOT = normalizeDrive(join(import.meta.dirname, '..'));
export const RUN_DIR = join(ROOT, '.run');
export const PID_FILE = join(RUN_DIR, 'app.pid');
export const LOG_FILE = join(RUN_DIR, 'app.log');

/**
 * npm é invocado via `node <npm-cli.js>` (npm_execpath, definido pelo `npm run`), sem shell —
 * evita o DEP0190 e a necessidade de shell para npm.cmd no Windows. Fallback: `npm` no PATH.
 */
function resolveCmd(cmd: string, args: string[]): { file: string; argv: string[]; shell: boolean } {
  if (cmd !== 'npm') return { file: cmd, argv: args, shell: false };
  const npmCli = process.env.npm_execpath;
  if (npmCli && /\.(c?js)$/.test(npmCli))
    return { file: process.execPath, argv: [npmCli, ...args], shell: false };
  // Último recurso (npm fora do `npm run`): argumentos são constantes do próprio harness.
  return IS_WIN
    ? { file: ['npm', ...args].join(' '), argv: [], shell: true }
    : { file: 'npm', argv: args, shell: false };
}

export const log = (msg: string) => console.log(`\x1b[36m[catraca]\x1b[0m ${msg}`);
export const ok = (msg: string) => console.log(`\x1b[32m  ✓\x1b[0m ${msg}`);
export function fail(msg: string): never {
  console.error(`\x1b[31m  ✗ ${msg}\x1b[0m`);
  process.exit(1);
}

/** Executa um comando herdando stdio. Retorna o código de saída. */
export function run(cmd: string, args: string[], opts: SpawnSyncOptions = {}): number {
  const { file, argv, shell } = resolveCmd(cmd, args);
  const res = spawnSync(file, argv, { cwd: ROOT, stdio: 'inherit', shell, ...opts });
  if (res.error) fail(`não foi possível executar "${cmd}": ${res.error.message}`);
  return res.status ?? 1;
}

export function runOrFail(cmd: string, args: string[], what: string): void {
  if (run(cmd, args) !== 0) fail(`${what} falhou (${cmd} ${args.join(' ')})`);
}

export function capture(cmd: string, args: string[]): { code: number; out: string } {
  const { file, argv, shell } = resolveCmd(cmd, args);
  const res = spawnSync(file, argv, { cwd: ROOT, encoding: 'utf8', shell });
  return { code: res.error ? 1 : (res.status ?? 1), out: `${res.stdout ?? ''}${res.stderr ?? ''}`.trim() };
}

export function checkNode(): void {
  const [major = 0, minor = 0] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 18))
    fail(`Node ${process.versions.node} detectado; é necessário Node >= 22.18 (LTS).`);
  ok(`Node ${process.versions.node}`);
}

export function checkDocker(): void {
  if (capture('docker', ['info', '--format', '{{.ServerVersion}}']).code !== 0)
    fail('Docker não está disponível ou o daemon não está rodando. Inicie o Docker e tente novamente.');
  if (capture('docker', ['compose', 'version']).code !== 0) fail('Docker Compose v2 não encontrado.');
  ok('Docker e Docker Compose disponíveis');
}

/** Garante .env (copiado de .env.example) e carrega no process.env sem sobrescrever o ambiente. */
export function ensureEnv(): void {
  const env = join(ROOT, '.env');
  if (!existsSync(env)) {
    copyFileSync(join(ROOT, '.env.example'), env);
    ok('.env criado a partir de .env.example');
  }
  process.loadEnvFile(env);
}

export const appPort = () => Number(process.env.PORT || 3000);
export const appHost = () => process.env.HOST || '127.0.0.1';

export function isPortFree(port: number, host = '127.0.0.1'): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = createServer()
      .once('error', () => resolve(false))
      .once('listening', () => srv.close(() => resolve(true)))
      .listen(port, host);
  });
}

/** O proxy de portas do Docker Desktop libera a porta alguns instantes após o container parar. */
export async function waitPortFree(port: number, host = '127.0.0.1', timeoutMs = 15_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  do {
    if (await isPortFree(port, host)) return true;
    await sleep(500);
  } while (Date.now() < deadline);
  return false;
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export function readPid(): number | null {
  if (!existsSync(PID_FILE)) return null;
  const pid = Number(readFileSync(PID_FILE, 'utf8').trim());
  return Number.isInteger(pid) && pid > 0 ? pid : null;
}

export function writePid(pid: number): void {
  mkdirSync(RUN_DIR, { recursive: true });
  writeFileSync(PID_FILE, String(pid));
}

/** Encerra o processo da aplicação iniciado pelo `up` (SIGTERM → espera → SIGKILL). */
export async function stopApp(): Promise<'stopped' | 'not-running'> {
  const pid = readPid();
  if (pid === null || !isAlive(pid)) {
    rmSync(PID_FILE, { force: true });
    return 'not-running';
  }
  process.kill(pid, 'SIGTERM');
  for (let i = 0; i < 50 && isAlive(pid); i++) await sleep(200);
  if (isAlive(pid)) process.kill(pid, 'SIGKILL');
  rmSync(PID_FILE, { force: true });
  return 'stopped';
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function waitForHealth(url: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {
      /* ainda subindo */
    }
    await sleep(300);
  }
  return false;
}
