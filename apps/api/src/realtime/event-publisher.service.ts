import { Inject, Injectable, Logger } from '@nestjs/common';
import { eventsChannel, type SseEventName, type SseEventPayloads } from '@pulsewatch/shared';
import type Redis from 'ioredis';
import { withTimeout } from '../common/utils/with-timeout';
import { REDIS } from '../redis/redis.module';

const PUBLISH_TIMEOUT_MS = 2000;

/** Wire format on `pw:events:{workspaceId}`: one JSON object per message. */
export interface PublishedEvent<E extends SseEventName = SseEventName> {
  event: E;
  data: SseEventPayloads[E];
}

/**
 * Publishes live-update events to Redis (spec §6.7). Called after the DB commit by the worker
 * (checks, incidents) and the API (pause/resume). Best effort: live updates are a convenience,
 * so a Redis failure is logged and never fails the caller; clients refetch on reconnect.
 */
@Injectable()
export class EventPublisher {
  private readonly logger = new Logger(EventPublisher.name);

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async publish<E extends SseEventName>(
    workspaceId: string,
    event: E,
    data: SseEventPayloads[E],
  ): Promise<void> {
    const message: PublishedEvent<E> = { event, data };
    try {
      await withTimeout(
        this.redis.publish(eventsChannel(workspaceId), JSON.stringify(message)),
        PUBLISH_TIMEOUT_MS,
        'event publish',
      );
    } catch (err) {
      this.logger.warn({ err, workspaceId, event }, 'Could not publish live event');
    }
  }

  /** Publishes in order; each publish already swallows its own failure. */
  async publishAll(workspaceId: string, events: PublishedEvent[]): Promise<void> {
    for (const e of events) await this.publish(workspaceId, e.event, e.data);
  }
}
