import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Monitor, MonitorCheck } from '../database/entities';
import { ChecksController } from './checks.controller';
import { ChecksService } from './checks.service';

@Module({
  imports: [TypeOrmModule.forFeature([Monitor, MonitorCheck])],
  controllers: [ChecksController],
  providers: [ChecksService],
})
export class ChecksModule {}
