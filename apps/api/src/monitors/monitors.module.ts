import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Monitor } from '../database/entities';
import { SafeHttpModule } from '../monitoring/safe-http/safe-http.module';
import { EventPublisherModule } from '../realtime/event-publisher.module';
import { MonitorSchedulerModule } from './monitor-scheduler.module';
import { MonitorsController } from './monitors.controller';
import { MonitorsService } from './monitors.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Monitor]),
    SafeHttpModule,
    MonitorSchedulerModule,
    EventPublisherModule,
  ],
  controllers: [MonitorsController],
  providers: [MonitorsService],
})
export class MonitorsModule {}
