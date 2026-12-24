import type { RedisOptions } from 'ioredis';

/**
 * ioredis looks up IPv4 only by default. Railway's private network (`*.railway.internal`)
 * resolves to IPv6 only in older environments, so every client asks for either family.
 */
export const REDIS_DUAL_STACK = { family: 0 } as const satisfies RedisOptions;

/**
 * ioredis options for BullMQ from REDIS_URL.
 * - `worker`: `maxRetriesPerRequest: null`, required by BullMQ for blocking connections.
 * - `producer` (API): fail fast instead of queueing commands while Redis is down, so HTTP
 *   requests never hang on Redis (see DECISIONS: base setup #9).
 * - `family: 0` resolves both IPv4 and IPv6 (see `REDIS_DUAL_STACK`).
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
    ...REDIS_DUAL_STACK,
    ...(role === 'worker'
      ? { maxRetriesPerRequest: null }
      : { maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 2000 }),
  };
}
