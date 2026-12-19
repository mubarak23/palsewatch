import type { RedisOptions } from 'ioredis';

/**
 * ioredis options for BullMQ from REDIS_URL.
 * - `worker`: `maxRetriesPerRequest: null`, required by BullMQ for blocking connections.
 * - `producer` (API): fail fast instead of queueing commands while Redis is down, so HTTP
 *   requests never hang on Redis (see DECISIONS: base setup #9).
 */
export function bullConnection(url: string, role: 'producer' | 'worker'): RedisOptions {
  const u = new URL(url);
  const db = u.pathname.replace(/^\//, '');
  return {
    host: u.hostname,
    port: u.port ? Number(u.port) : 6379,
    username: u.username ? decodeURIComponent(u.username) : undefined,
    password: u.password ? decodeURIComponent(u.password) : undefined,
    db: db ? Number(db) : 0,
    tls: u.protocol === 'rediss:' ? {} : undefined,
    ...(role === 'worker'
      ? { maxRetriesPerRequest: null }
      : { maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 2000 }),
  };
}
