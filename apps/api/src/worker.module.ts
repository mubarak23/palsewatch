import { Module } from '@nestjs/common';
import { createLoggerModule } from './common/logger.module';
import { DatabaseModule } from './database/database.module';
import { MaintenanceProcessor } from './maintenance/maintenance.processor';
import { MaintenanceService } from './maintenance/maintenance.service';
import { CheckProcessor } from './monitoring/check.processor';
import { IncidentEngine } from './monitoring/incident-engine.service';
import { SafeHttpModule } from './monitoring/safe-http/safe-http.module';
import { SslCertReader } from './monitoring/ssl/ssl-cert-reader.service';
import { SslScanService } from './monitoring/ssl/ssl-scan.service';
import { MonitorSchedulerModule } from './monitors/monitor-scheduler.module';
import { NotificationsModule } from './notifications/notifications.module';
import { QueuesModule } from './queues/queues.module';
import { EventPublisherModule } from './realtime/event-publisher.module';
import { RedisModule } from './redis/redis.module';

/** Worker (no HTTP). Registers the BullMQ processors: monitor checks, notifications and maintenance. */
@Module({
  imports: [
    createLoggerModule(),
    DatabaseModule,
    RedisModule,
    QueuesModule.forRoot('worker'),
    SafeHttpModule,
    MonitorSchedulerModule,
    NotificationsModule,
    EventPublisherModule,
  ],
  providers: [
    IncidentEngine,
    CheckProcessor,
    SslCertReader,
    SslScanService,
    MaintenanceService,
    MaintenanceProcessor,
  ],
})
export class WorkerModule {}
