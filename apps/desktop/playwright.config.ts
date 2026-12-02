import { defineConfig } from '@playwright/test';

// E2E tests launch the built app (run `pnpm build` first). Playwright's Electron support is
// experimental, so keep these tests few and focused.
export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  workers: 1,
  reporter: 'list',
  outputDir: './test-results',
});
