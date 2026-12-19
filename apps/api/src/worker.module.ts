import { Module } from '@nestjs/common';
import { createLoggerModule } from './common/logger.module';
import { DatabaseModule } from './database/database.module';
import { MaintenanceProcessor } from './maintenance/maintenance.processor';
import { MaintenanceService } from './maintenance/maintenance.service';
import { CheckProcessor } from './monitoring/check.processor';
import { IncidentEngine } from './monitoring/incident-engine.service';
import { SafeHttpModule } from './monitoring/safe-http/safe-http.module';
import { MonitorSchedulerModule } from './monitors/monitor-scheduler.module';
import { QueuesModule } from './queues/queues.module';
import { RedisModule } from './redis/redis.module';

/**
 * Worker (no HTTP). Registers the BullMQ processors: monitor checks and maintenance.
 * Notifications arrive in Phase 5.
 */
@Module({
  imports: [
    createLoggerModule(),
    DatabaseModule,
    RedisModule,
    QueuesModule.forRoot('worker'),
    SafeHttpModule,
    MonitorSchedulerModule,
  ],
  providers: [IncidentEngine, CheckProcessor, MaintenanceService, MaintenanceProcessor],
})
export class WorkerModule {}
