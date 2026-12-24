import { Module } from '@nestjs/common';
import { PublicStatusController } from './public-status.controller';
import { PublicStatusService } from './public-status.service';
import { StatusPageCacheModule } from './status-page-cache';

@Module({
  imports: [StatusPageCacheModule],
  controllers: [PublicStatusController],
  providers: [PublicStatusService],
})
export class PublicModule {}
