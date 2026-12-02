import { defineConfig } from '@playwright/test';

// Two-app call test. Needs the local services (Docker): run `pnpm services:up` first.
// The API is started here if it is not already running.
export default defineConfig({
  testDir: './e2e-call',
  timeout: 90_000,
  workers: 1,
  reporter: 'list',
  outputDir: './test-results-call',
  globalSetup: './e2e-call/global-setup.ts',
  webServer: {
    command: 'pnpm --filter @hostbridge/api dev',
    url: 'http://127.0.0.1:8787/health',
    reuseExistingServer: true,
    timeout: 30_000,
    cwd: '../..',
  },
});
