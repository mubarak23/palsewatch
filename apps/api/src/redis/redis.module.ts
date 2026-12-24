import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import Redis from 'ioredis';
import { getEnv } from '../config/env';
import { REDIS_DUAL_STACK } from '../queues/redis-connection';

/** General-purpose Redis client (health, cache, pub/sub publish). BullMQ gets its own connections. */
export const REDIS = Symbol('REDIS');

@Global()
@Module({
  providers: [
    {
      provide: REDIS,
      useFactory: (): Redis => {
        const logger = new Logger('Redis');
        const client = new Redis(getEnv().REDIS_URL, {
          ...REDIS_DUAL_STACK,
          maxRetriesPerRequest: 2,
        });
        let lastError = '';
        client.on('error', (err: Error) => {
          // Avoid flooding logs while Redis is down and ioredis keeps reconnecting.
          if (err.message !== lastError) logger.error(err.message);
          lastError = err.message;
        });
        client.on('ready', () => {
          lastError = '';
          logger.log('Connected');
        });
        return client;
      },
    },
  ],
  exports: [REDIS],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async onApplicationShutdown(): Promise<void> {
    await this.redis.quit().catch(() => this.redis.disconnect());
  }
}
