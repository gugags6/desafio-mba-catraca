import { defineConfig } from 'vitest/config';

// Windows: rode a partir de um cwd com a letra do drive MAIÚSCULA (padrão dos terminais).
// Com `a:\…` o Vitest carrega duas instâncias do runner. `npm run gates` já normaliza isso.
export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts', 'tests/concurrency/**/*.test.ts'],
    globalSetup: ['tests/setup/global-setup.ts'],
    // Os testes compartilham o banco catraca_test: arquivos em série (testing-strategy.md §2).
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: {
      NODE_ENV: 'test',
      WORKER_ENABLED: 'false',
      GATEWAY_DELAY_SCALE: '0.01',
    },
  },
});
