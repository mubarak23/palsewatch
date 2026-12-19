import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Monitor, MonitorCheck } from '../database/entities';
import { ChecksController } from './checks.controller';
import { ChecksService } from './checks.service';
import { MetricsController } from './metrics.controller';
import { MetricsService } from './metrics.service';

@Module({
  imports: [TypeOrmModule.forFeature([Monitor, MonitorCheck])],
  controllers: [ChecksController, MetricsController],
  providers: [ChecksService, MetricsService],
  exports: [ChecksService],
})
export class ChecksModule {}
