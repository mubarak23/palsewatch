import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Incident, IncidentEvent, MonitorCheck } from '../database/entities';
import { IncidentsController } from './incidents.controller';
import { IncidentsService } from './incidents.service';

@Module({
  imports: [TypeOrmModule.forFeature([Incident, IncidentEvent, MonitorCheck])],
  controllers: [IncidentsController],
  providers: [IncidentsService],
})
export class IncidentsModule {}
