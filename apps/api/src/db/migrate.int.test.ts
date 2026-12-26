import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDatabaseUrl } from '../test-db-setup';
import { applyMigrations } from './migrate';

/** A database of its own, so it can start empty. */
const NAME = 'hostbridge_test_migrate';

function urlOf(database: string): string {
  const url = new URL(testDatabaseUrl()); // refuses anything that is not local
  url.pathname = `/${database}`;
  return url.toString();
}

async function query<T>(database: string, text: string): Promise<T[]> {
  const client = new Client({ connectionString: urlOf(database) });
  await client.connect();
  try {
    return (await client.query(text)).rows as T[];
  } finally {
    await client.end();
  }
}

const applied = () =>
  query<{ hash: string }>(NAME, 'select hash from drizzle.__drizzle_migrations order by id');

describe('applyMigrations', () => {
  beforeAll(async () => {
    await query('postgres', `drop database if exists ${NAME}`);
    await query('postgres', `create database ${NAME}`);
  });
  afterAll(async () => {
    await query('postgres', `drop database if exists ${NAME}`);
  });

  it('creates the tables of an empty database once, also when two APIs start together', async () => {
    await Promise.all([applyMigrations(urlOf(NAME)), applyMigrations(urlOf(NAME))]);
    const hashes = (await applied()).map((row) => row.hash);
    expect(hashes.length).toBeGreaterThan(0);
    expect(new Set(hashes).size).toBe(hashes.length);
    expect(await query(NAME, `select to_regclass('public.rate_limits')::text as name`)).toEqual([
      { name: 'rate_limits' },
    ]);
  });

  it('keeps the data and applies nothing twice on the next start', async () => {
    const before = await applied();
    await query(
      NAME,
      `insert into rate_limits ("key", "window_start", "count") values ('kept', now(), 7)`,
    );
    await applyMigrations(urlOf(NAME));
    expect(await applied()).toEqual(before);
    expect(await query(NAME, `select "count" from rate_limits where "key" = 'kept'`)).toEqual([
      { count: 7 },
    ]);
  });

  it('fails when the database cannot be reached', async () => {
    await expect(applyMigrations(urlOf('hostbridge_no_such_database'))).rejects.toThrow();
  });
});
