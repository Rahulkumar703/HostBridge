# ADR-0038: The API creates and updates its tables when it starts

- **Status:** accepted
- **Date:** 2026-12-26
- **Changes:** ADR-0025 and `DATA_ARCHITECTURE.md` section 5 ("applied by the operator, not by the app")

## Context

**[original request, yours]** "it should always apply the migration on startup of api". A new server had no tables because the separate `db:migrate` step was missed. The app showed it as Online, but every sign-in failed.

## Decision

**[decision]**

1. `apps/api/src/dev.ts` (the API in Docker and `pnpm dev:api`) applies all new files of `apps/api/drizzle/` before it takes requests. The code is `apps/api/src/db/migrate.ts` and uses Drizzle's own `migrate()`.
2. It runs in one transaction (a failure changes nothing) and under a Postgres lock, so two APIs starting together do not collide.
3. If it fails, the API does not start and logs why. The app then shows the server as Offline, and Docker tries again.
4. The hosted path (`index.ts`, for Vercel) does not do this: it has no single start, and many copies can start at once. There the tables are updated by hand before a deploy.

## Alternatives

- Keep the manual step and only document it: it was missed on the first new setup.
- A separate Docker service that runs before the API: more to maintain, and `pnpm dev:api` would still need the step.

## Consequences and risks

- One setup step less, and updates of the server need no database command.
- **New migrations run without asking.** Review each one before it is committed. One that deletes data needs a backup first.
- On a PC where dev and preprod share the database (the default), starting either one updates both. A branch with a new migration therefore changes the shared database.
- Going back to older code does not undo a migration.

Source: [Drizzle, migrations at start](https://github.com/drizzle-team/drizzle-orm-docs/blob/main/src/content/docs/tutorials/node-railway-pg.mdx), read 2026-12-26.
