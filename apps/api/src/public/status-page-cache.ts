import { Inject, Injectable, Logger, Module } from '@nestjs/common';
import type { PublicStatusDto } from '@pulsewatch/shared';
import type Redis from 'ioredis';
import { withTimeout } from '../common/utils/with-timeout';
import { REDIS } from '../redis/redis.module';

/** Spec §6.8: public status responses are cached for 30 s. */
export const STATUS_CACHE_TTL_SECONDS = 30;
const REDIS_TIMEOUT_MS = 1000;

export const statusCacheKey = (slug: string) => `pw:status:${slug}`;

/**
 * A cached lookup: `{ hit: false }` on a miss; on a hit, `body` is the page or `null` for an
 * unknown/disabled slug (cached too, so random slugs can't hammer the database).
 */
export type CachedStatus = { hit: false } | { hit: true; body: PublicStatusDto | null };

/**
 * Redis cache for public status pages. Best effort: when Redis is slow or down, reads miss
 * and writes are skipped, so the page is still served (from the database).
 */
@Injectable()
export class StatusPageCache {
  private readonly logger = new Logger(StatusPageCache.name);

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async get(slug: string): Promise<CachedStatus> {
    try {
      const raw = await withTimeout(
        this.redis.get(statusCacheKey(slug)),
        REDIS_TIMEOUT_MS,
        'status cache read',
      );
      if (raw === null) return { hit: false };
      return { hit: true, body: JSON.parse(raw) as PublicStatusDto | null };
    } catch (err) {
      this.logger.warn({ err, slug }, 'Status cache read failed');
      return { hit: false };
    }
  }

  async set(slug: string, body: PublicStatusDto | null): Promise<void> {
    await this.run('write', slug, () =>
      this.redis.set(statusCacheKey(slug), JSON.stringify(body), 'EX', STATUS_CACHE_TTL_SECONDS),
    );
  }

  /** Drops a slug's cached page, e.g. when the status page is turned off or renamed. */
  async invalidate(slug: string): Promise<void> {
    await this.run('invalidate', slug, () => this.redis.del(statusCacheKey(slug)));
  }

  private async run(op: string, slug: string, fn: () => Promise<unknown>): Promise<void> {
    try {
      await withTimeout(fn(), REDIS_TIMEOUT_MS, `status cache ${op}`);
    } catch (err) {
      this.logger.warn({ err, slug }, `Status cache ${op} failed`);
    }
  }
}

@Module({ providers: [StatusPageCache], exports: [StatusPageCache] })
export class StatusPageCacheModule {}
