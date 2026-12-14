import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { getEnv } from '../config/env';
import { buildDataSourceOptions } from '../config/typeorm.config';

/** Name of the database in a connection URL, refusing anything that isn't a `_test` db. */
function assertTestDatabase(url: string): string {
  const name = decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
  if (!/^[a-z0-9_]+$/i.test(name)) throw new Error(`Unsafe test database name: ${name}`);
  if (!name.endsWith('_test')) throw new Error(`Refusing to use a non-test database: ${name}`);
  return name;
}

/** Creates the test database on its server if it doesn't exist yet. */
export async function ensureTestDatabase(): Promise<void> {
  const url = getEnv().DATABASE_URL;
  const name = assertTestDatabase(url);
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

/** Drops everything in `public` and re-runs all migrations. */
export async function resetSchema(dataSource: DataSource): Promise<void> {
  assertTestDatabase(getEnv().DATABASE_URL);
  await dataSource.query('DROP SCHEMA IF EXISTS public CASCADE');
  await dataSource.query('CREATE SCHEMA public');
  await dataSource.runMigrations();
}

/** Empties every table except the migrations log. */
export async function truncateAll(dataSource: DataSource): Promise<void> {
  assertTestDatabase(getEnv().DATABASE_URL);
  const tables = dataSource.entityMetadatas.map((m) => `"${m.tableName}"`).join(', ');
  await dataSource.query(`TRUNCATE ${tables} RESTART IDENTITY CASCADE`);
}

/** Standalone DataSource on an empty schema (no migrations run). */
export async function createTestDataSource(): Promise<DataSource> {
  await ensureTestDatabase();
  const dataSource = new DataSource({ ...buildDataSourceOptions(getEnv()), logging: false });
  await dataSource.initialize();
  await dataSource.query('DROP SCHEMA IF EXISTS public CASCADE');
  await dataSource.query('CREATE SCHEMA public');
  return dataSource;
}
