import { Module } from '@nestjs/common';
import { EventBus } from './event-bus.service';
import { EventsController } from './events.controller';

/** API only: the SSE endpoint and the Redis subscriber that feeds it. */
@Module({
  controllers: [EventsController],
  providers: [EventBus],
  exports: [EventBus],
})
export class RealtimeModule {}
