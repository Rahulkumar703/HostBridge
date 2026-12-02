import { defineConfig } from 'vitest/config';

// Integration tests: they use a real Postgres (the local Docker one) and a separate
// `hostbridge_test` database. Run with `pnpm --filter @hostbridge/api test:int`.
export default defineConfig({
  test: {
    include: ['src/**/*.int.test.ts'],
    globalSetup: ['./src/test-db-setup.ts'],
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
