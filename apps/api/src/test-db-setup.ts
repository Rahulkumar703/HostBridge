import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { createDatabase } from './db/client';

/** The name of the throwaway database used by integration tests. */
export const TEST_DB_NAME = 'hostbridge_test';

/** The test database URL: the configured server, but the test database name. Local only. */
export function testDatabaseUrl(): string {
  const base = process.env['DATABASE_URL'];
  if (!base) throw new Error('DATABASE_URL is not set (run with --env-file=.env.local)');
  const url = new URL(base);
  if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(url.hostname)) {
    throw new Error('Integration tests only run against a local database');
  }
  url.pathname = `/${TEST_DB_NAME}`;
  return url.toString();
}

/** Creates the test database if missing, then applies all migrations to it. */
export default async function setup(): Promise<void> {
  const admin = new URL(testDatabaseUrl());
  admin.pathname = '/postgres';
  const pool = new Pool({ connectionString: admin.toString(), max: 1 });
  try {
    const found = await pool.query('select 1 from pg_database where datname = $1', [TEST_DB_NAME]);
    if (found.rowCount === 0) await pool.query(`create database ${TEST_DB_NAME}`);
  } finally {
    await pool.end();
  }
  const { db, pool: testPool } = createDatabase(testDatabaseUrl(), { max: 1 });
  try {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)),
    });
  } finally {
    await testPool.end();
  }
}
