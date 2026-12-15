// `npm run down` — encerra a aplicação iniciada pelo `up` e os containers do projeto.
// `npm run down -- --purge` também apaga o volume do PostgreSQL (banco zerado no próximo `up`).
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { appHost, appPort, capture, fail, log, ok, ROOT, runOrFail, stopApp, waitPortFree } from './lib.ts';

const purge = process.argv.includes('--purge');
if (existsSync(join(ROOT, '.env'))) process.loadEnvFile(join(ROOT, '.env'));

log('Encerrando aplicação');
const app = await stopApp();
ok(app === 'stopped' ? 'aplicação encerrada' : 'aplicação não estava rodando');

log(`Derrubando containers do projeto${purge ? ' e removendo volume' : ''}`);
runOrFail('docker', ['compose', 'down', ...(purge ? ['--volumes'] : [])], 'docker compose down');

const remaining = capture('docker', ['compose', 'ps', '-a', '-q']);
if (remaining.code !== 0 || remaining.out !== '') fail(`ainda há containers do projeto: ${remaining.out}`);
ok('nenhum container do projeto em execução');

const port = appPort();
if (!(await waitPortFree(port, appHost()))) fail(`a porta ${port} continua ocupada`);
ok(`porta ${port} livre`);
const dbPort = Number(process.env.DB_PORT || 5433);
if (!(await waitPortFree(dbPort))) fail(`a porta ${dbPort} continua ocupada após 15 s`);
ok(`porta ${dbPort} livre`);
