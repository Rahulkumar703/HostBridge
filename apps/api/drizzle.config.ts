import { defineConfig } from 'drizzle-kit';

// Used by `pnpm --filter @hostbridge/api db:generate` and `db:migrate`.
// DATABASE_URL comes from apps/api/.env.local (see `pnpm setup:env`).
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
  dbCredentials: { url: process.env['DATABASE_URL'] ?? '' },
});
