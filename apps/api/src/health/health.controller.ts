import { Controller, Get, HttpStatus, Inject, Res } from '@nestjs/common';
import type { HealthResponse } from '@pulsewatch/shared';
import type { Response } from 'express';
import Redis from 'ioredis';
import { DataSource } from 'typeorm';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../common/decorators/public.decorator';
import { withTimeout } from '../common/utils/with-timeout';
import { REDIS } from '../redis/redis.module';

const PING_TIMEOUT_MS = 2000;

@Controller('health')
export class HealthController {
  constructor(
    private readonly dataSource: DataSource,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @Public()
  @SkipThrottle() // polled by load balancers and uptime probes
  @Get()
  async check(@Res({ passthrough: true }) res: Response): Promise<HealthResponse> {
    const [db, redis] = await Promise.all([
      this.ping(() => this.dataSource.query('SELECT 1')),
      this.ping(() => this.redis.ping()),
    ]);
    const ok = db && redis;
    res.status(ok ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return { status: ok ? 'ok' : 'error', db: db ? 'up' : 'down', redis: redis ? 'up' : 'down' };
  }

  private async ping(fn: () => Promise<unknown>): Promise<boolean> {
    try {
      await withTimeout(fn(), PING_TIMEOUT_MS);
      return true;
    } catch {
      return false;
    }
  }
}
