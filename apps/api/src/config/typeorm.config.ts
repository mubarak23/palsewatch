import 'reflect-metadata';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { ENTITIES } from '../database/entities';
import { MIGRATIONS } from '../database/migrations';
import { type Env, getEnv } from './env';

/**
 * Shared by the Nest TypeORM module, the TypeORM CLI and the integration tests.
 * Entities and migrations are registered as explicit class lists (not globs), so the same
 * options work for compiled JS and for ts-jest. New migrations must be added to
 * `database/migrations/index.ts`.
 */
export function buildDataSourceOptions(env: Env, url = env.DATABASE_URL): DataSourceOptions {
  return {
    type: 'postgres',
    url,
    entities: ENTITIES,
    migrations: MIGRATIONS,
    migrationsTableName: 'typeorm_migrations',
    // Never synchronize outside tests: schema changes go through migrations.
    synchronize: false,
    // Verified TLS with a custom CA (Supabase); otherwise TLS follows the URL's `sslmode`.
    ...(env.DATABASE_SSL_CA && { ssl: { ca: env.DATABASE_SSL_CA, rejectUnauthorized: true } }),
    extra: { max: env.DATABASE_POOL_MAX },
    // Failed-query logs include parameters (e.g. password hashes), so only log them locally.
    // Elsewhere errors surface through the exception filter.
    logging:
      env.NODE_ENV === 'development'
        ? ['error', 'warn', 'migration']
        : env.NODE_ENV === 'test'
          ? false
          : ['warn', 'migration'],
  };
}

/** DataSource for the TypeORM CLI: `pnpm --filter api migration:run`. */
const dataSource = new DataSource(buildDataSourceOptions(getEnv()));
export default dataSource;
