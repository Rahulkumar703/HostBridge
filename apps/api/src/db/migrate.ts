import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';

/** The SQL files made by `db:generate`. */
const MIGRATIONS_FOLDER = fileURLToPath(new URL('../../drizzle', import.meta.url));

/** Any fixed number: everyone who changes the tables of one database takes this same lock. */
const MIGRATION_LOCK = 7_402_118;

/**
 * Creates the tables of an empty database, or adds what is new since the last start (ADR-0038).
 * Safe to call on every start: what was applied before is skipped, a failure changes nothing (one
 * transaction), and a second process waits for the first. Node only, so not for `index.ts`.
 */
export async function applyMigrations(connectionString: string): Promise<void> {
  // One connection of its own: the lock belongs to it and ends with it, also after a crash.
  const client = new Client({ connectionString });
  try {
    await client.connect();
    await client.query('select pg_advisory_lock($1)', [MIGRATION_LOCK]);
    await migrate(drizzle({ client }), { migrationsFolder: MIGRATIONS_FOLDER });
  } finally {
    await client.end();
  }
}
