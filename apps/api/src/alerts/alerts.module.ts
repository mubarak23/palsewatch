import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AlertChannel, AlertDelivery } from '../database/entities';
import { SafeHttpModule } from '../monitoring/safe-http/safe-http.module';
import { AlertsController } from './alerts.controller';
import { AlertsService } from './alerts.service';

@Module({
  imports: [TypeOrmModule.forFeature([AlertChannel, AlertDelivery]), SafeHttpModule],
  controllers: [AlertsController],
  providers: [AlertsService],
})
export class AlertsModule {}
