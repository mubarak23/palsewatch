import { Module } from '@nestjs/common';
import { createLoggerModule } from './common/logger.module';
import { DatabaseModule } from './database/database.module';
import { HealthModule } from './health/health.module';
import { RedisModule } from './redis/redis.module';

/**
 * HTTP API (REST + SSE). Produces jobs; never registers queue processors.
 * Feature modules (auth, monitors, incidents, ...) are added per phase.
 */
@Module({
  imports: [createLoggerModule(), DatabaseModule, RedisModule, HealthModule],
})
export class AppModule {}
