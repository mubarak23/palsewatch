import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from '../config/typeorm.config';
import { getEnv } from '../config/env';

/**
 * Integration tests run against a separate database on the same Postgres server as
 * DATABASE_URL (default: `<db>_test`), or TEST_DATABASE_URL when set. The database is
 * created if missing; each suite starts from an empty schema.
 */
export function testDatabaseUrl(): string {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  const url = new URL(getEnv().DATABASE_URL);
  url.pathname = `${url.pathname.replace(/^\//, '')}_test`;
  return url.toString();
}

async function ensureDatabaseExists(url: string): Promise<void> {
  const target = new URL(url);
  const name = decodeURIComponent(target.pathname.replace(/^\//, ''));
  if (!/^[a-z0-9_]+$/i.test(name)) throw new Error(`Unsafe test database name: ${name}`);
  if (!name.endsWith('_test')) throw new Error(`Refusing to use a non-test database: ${name}`);

  const admin = new URL(url);
  admin.pathname = '/postgres';
  const client = new Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (!rowCount) await client.query(`CREATE DATABASE "${name}"`);
  } finally {
    await client.end();
  }
}

/** Connects to the test database and resets it to an empty `public` schema. */
export async function createTestDataSource(): Promise<DataSource> {
  const url = testDatabaseUrl();
  await ensureDatabaseExists(url);
  const dataSource = new DataSource({ ...buildDataSourceOptions(getEnv(), url), logging: false });
  await dataSource.initialize();
  await dataSource.query('DROP SCHEMA IF EXISTS public CASCADE');
  await dataSource.query('CREATE SCHEMA public');
  return dataSource;
}
