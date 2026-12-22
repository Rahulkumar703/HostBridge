import { createRequire } from 'node:module';
import { join } from 'node:path';

/**
 * Before the call tests: check that the local LiveKit server runs, and clean up the accounts
 * and limits earlier test runs left in the LOCAL development database. Only accounts with an
 * `e2e-` email are removed. The database address is read from the API's `.env.local` here and
 * is never printed.
 */
export default async function globalSetup(): Promise<void> {
  await checkLiveKit();
  await cleanLocalDatabase();
}

async function checkLiveKit(): Promise<void> {
  try {
    const response = await fetch(
      `${process.env['HOSTBRIDGE_E2E_LIVEKIT_HTTP'] ?? 'http://127.0.0.1:7880'}/`,
    );
    if (!response.ok) throw new Error(`status ${response.status}`);
  } catch {
    throw new Error(
      'The local LiveKit server is not reachable on 127.0.0.1:7880. ' +
        'Start Docker Desktop and run "pnpm services:up", then try again.',
    );
  }
}

/** Removes e2e accounts and clears rate limits. Safe to call between tests (register is limited per run). */
export async function cleanLocalDatabase(): Promise<void> {
  const apiDir = join(__dirname, '..', '..', 'api');
  process.loadEnvFile(join(apiDir, '.env.local'));
  const url = process.env['DATABASE_URL'];
  if (!url || !/^postgres(ql)?:\/\/[^/]*(127\.0\.0\.1|localhost|\[::1\])/.test(url)) {
    throw new Error('The call tests only clean up a local development database.');
  }
  // `pg` belongs to the API package; load it from there instead of adding a dependency here.
  interface PgPool {
    query(sql: string): Promise<unknown>;
    end(): Promise<void>;
  }
  const { Pool } = createRequire(join(apiDir, 'package.json'))('pg') as {
    Pool: new (options: { connectionString: string; max: number }) => PgPool;
  };
  const pool = new Pool({ connectionString: url, max: 1 });
  try {
    await pool.query("delete from users where email like 'e2e-%@example.com'");
    await pool.query('truncate table rate_limits');
  } finally {
    await pool.end();
  }
}
