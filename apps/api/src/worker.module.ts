import { Module } from '@nestjs/common';
import { createLoggerModule } from './common/logger.module';
import { DatabaseModule } from './database/database.module';
import { RedisModule } from './redis/redis.module';

/**
 * Worker (no HTTP). Registers BullMQ processors: checks, notifications, maintenance.
 * Processors are added in Phase 3+.
 */
@Module({
  imports: [createLoggerModule(), DatabaseModule, RedisModule],
})
export class WorkerModule {}
