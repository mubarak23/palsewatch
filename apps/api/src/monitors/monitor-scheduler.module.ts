import { Module } from '@nestjs/common';
import { MonitorSchedulerService } from './monitor-scheduler.service';

/** Needs QueuesModule.forRoot(...) imported by the app (API or worker). */
@Module({
  providers: [MonitorSchedulerService],
  exports: [MonitorSchedulerService],
})
export class MonitorSchedulerModule {}
