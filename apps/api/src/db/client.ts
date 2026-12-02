import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

export type Database = ReturnType<typeof createDatabase>['db'];

/**
 * Connects to Postgres with a small pool (the same code serves the local Docker database and
 * Neon's pooled connection string). The caller owns the pool and must call `pool.end()`.
 */
export function createDatabase(connectionString: string, options: { max?: number } = {}) {
  const pool = new Pool({ connectionString, max: options.max ?? 5 });
  const db = drizzle({ client: pool, schema });
  return { db, pool };
}
