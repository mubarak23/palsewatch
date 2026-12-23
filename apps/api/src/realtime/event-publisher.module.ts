import { Module } from '@nestjs/common';
import { EventPublisher } from './event-publisher.service';

/** Publishing only (worker and API); needs the global RedisModule. */
@Module({
  providers: [EventPublisher],
  exports: [EventPublisher],
})
export class EventPublisherModule {}
