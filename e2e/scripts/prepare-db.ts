/**
 * Runs before the E2E API starts: recreates the E2E database, clears the E2E BullMQ keys and
 * applies the migrations. Refuses any database whose name lacks "e2e".
 */
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import Redis from 'ioredis';
import pg from 'pg';
import {
  API_DIR,
  API_DIST,
  BULLMQ_PREFIX,
  E2E_DATABASE_URL,
  E2E_DIR,
  E2E_REDIS_URL,
} from '../stack';

async function recreateDatabase() {
  const url = new URL(E2E_DATABASE_URL);
  const name = decodeURIComponent(url.pathname.slice(1));
  if (!/e2e/i.test(name) || !/^[\w-]+$/.test(name)) {
    throw new Error(`E2E_DATABASE_URL must name a database containing "e2e" (got "${name}")`);
  }
  url.pathname = '/postgres';
  const admin = new pg.Client({ connectionString: url.toString() });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.end();
  }
  console.log(`[e2e] database ${name} recreated`);
}

async function clearQueues() {
  const redis = new Redis(E2E_REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
  await redis.connect();
  let cursor = '0';
  let removed = 0;
  try {
    do {
      const [next, keys] = await redis.scan(cursor, 'MATCH', `${BULLMQ_PREFIX}:*`, 'COUNT', 500);
      cursor = next;
      if (keys.length > 0) removed += await redis.del(...keys);
    } while (cursor !== '0');
  } finally {
    redis.disconnect();
  }
  console.log(`[e2e] cleared ${removed} Redis keys under "${BULLMQ_PREFIX}:"`);
}

function migrate() {
  const cli = resolve(API_DIR, 'node_modules/typeorm/cli.js');
  const config = resolve(API_DIST, 'config/typeorm.config.js');
  // cwd = e2e/, so the API's env loader finds no .env: only the env from stack.ts applies.
  execFileSync(process.execPath, [cli, '-d', config, 'migration:run'], {
    cwd: E2E_DIR,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  console.log('[e2e] migrations applied');
}

async function main() {
  await recreateDatabase();
  await clearQueues();
  migrate();
}

main().catch((err: unknown) => {
  console.error('[e2e] prepare-db failed:', err);
  process.exit(1);
});
