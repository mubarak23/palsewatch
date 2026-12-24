import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AlertsModule } from './alerts/alerts.module';
import { AuthModule } from './auth/auth.module';
import { ChecksModule } from './checks/checks.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { IncidentsModule } from './incidents/incidents.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { createLoggerModule } from './common/logger.module';
import { AppThrottlerGuard, AppThrottlerModule } from './common/throttle/throttle';
import { DatabaseModule } from './database/database.module';
import { HealthModule } from './health/health.module';
import { MonitorsModule } from './monitors/monitors.module';
import { PublicModule } from './public/public.module';
import { QueuesModule } from './queues/queues.module';
import { RealtimeModule } from './realtime/realtime.module';
import { RedisModule } from './redis/redis.module';
import { WorkspacesModule } from './workspaces/workspaces.module';

/**
 * HTTP API (REST + SSE). Produces jobs (QueuesModule as `producer`); never registers processors.
 * Feature modules (incidents, dashboard, alerts, ...) are added per phase.
 */
@Module({
  imports: [
    createLoggerModule(),
    DatabaseModule,
    RedisModule,
    QueuesModule.forRoot('producer'),
    AppThrottlerModule,
    HealthModule,
    AuthModule,
    WorkspacesModule,
    MonitorsModule,
    ChecksModule,
    DashboardModule,
    IncidentsModule,
    AlertsModule,
    RealtimeModule,
    PublicModule,
  ],
  providers: [
    // Order matters: authenticate first so the throttler can track by user id.
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: AppThrottlerGuard },
  ],
})
export class AppModule {}
