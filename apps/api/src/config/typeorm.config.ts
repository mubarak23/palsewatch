import 'reflect-metadata';
import { join } from 'node:path';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { type Env, getEnv } from './env';

/** Shared by the Nest TypeORM module and the TypeORM CLI. Always points at compiled JS. */
export function buildDataSourceOptions(env: Env): DataSourceOptions {
  const dbDir = join(__dirname, '..', 'database');
  return {
    type: 'postgres',
    url: env.DATABASE_URL,
    entities: [join(dbDir, 'entities', '*.entity.js')],
    migrations: [join(dbDir, 'migrations', '*.js')],
    migrationsTableName: 'typeorm_migrations',
    // Never synchronize outside tests: schema changes go through migrations.
    synchronize: false,
    logging: env.NODE_ENV === 'development' ? ['error', 'warn', 'migration'] : ['error'],
  };
}

/** DataSource for the TypeORM CLI: `pnpm --filter api migration:run`. */
const dataSource = new DataSource(buildDataSourceOptions(getEnv()));
export default dataSource;
