import { existsSync } from 'node:fs';
import { z } from 'zod';

/** Carrega `.env` (se existir) sem sobrescrever variáveis já definidas no ambiente. */
export function loadDotEnv(path = '.env'): void {
  if (existsSync(path)) process.loadEnvFile(path);
}

const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

const ConfigSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  HOST: z.string().min(1).default('127.0.0.1'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().min(1).default('postgres://catraca:catraca@127.0.0.1:5433/catraca'),
  TEST_DATABASE_URL: z.string().min(1).default('postgres://catraca:catraca@127.0.0.1:5433/catraca_test'),
  /** 1 = tempos do brief. Valores < 1 apenas em testes (RNF08). */
  GATEWAY_DELAY_SCALE: z.coerce.number().min(0).default(1),
  WORKER_ENABLED: bool.default(true),
  WORKER_POLL_MS: z.coerce.number().int().min(10).default(250),
  SEED_ORGANIZER_A_EMAIL: z.email().default('organizador.a@catraca.local'),
  SEED_ORGANIZER_A_PASSWORD: z.string().min(8).default('catraca-org-a'),
  SEED_ORGANIZER_B_EMAIL: z.email().default('organizador.b@catraca.local'),
  SEED_ORGANIZER_B_PASSWORD: z.string().min(8).default('catraca-org-b'),
  SEED_PARTICIPANT_EMAIL: z.email().default('participante@catraca.local'),
  SEED_PARTICIPANT_PASSWORD: z.string().min(8).default('catraca-participante'),
  PARTNER_API_KEY_SEED: z.string().min(16).default('ck_local_catraca_parceiro_demo_2026'),
});

export type Config = z.infer<typeof ConfigSchema>;

/** Valida o ambiente. Valores vazios são tratados como ausentes (usam o padrão). */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const cleaned = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v !== ''));
  const parsed = ConfigSchema.safeParse(cleaned);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuração inválida: ${issues}`);
  }
  return parsed.data;
}
