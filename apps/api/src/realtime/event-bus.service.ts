import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { eventsChannel, isSseEventName } from '@pulsewatch/shared';
import Redis from 'ioredis';
import { getEnv } from '../config/env';
import { REDIS_DUAL_STACK } from '../queues/redis-connection';

/** Spec §6.7 / Phase 5 decision 11: open streams per user, per API instance. */
export const MAX_STREAMS_PER_USER = 5;

const CHANNEL_PREFIX = eventsChannel('');

/** One open SSE response. `send` receives a complete, already-formatted SSE frame. */
export interface StreamClient {
  userId: string;
  workspaceId: string;
  send(frame: string): void;
  close(): void;
}

/** `event: <name>\ndata: <json>\n\n`. JSON never contains raw newlines, so one data line. */
export function sseFrame(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/**
 * Fans Redis pub/sub events out to the SSE streams open on this API instance (spec §6.7):
 * one shared subscriber connection, subscribed only to workspaces with at least one open
 * stream, and an in-memory map from workspaceId to its streams.
 */
@Injectable()
export class EventBus implements OnModuleDestroy {
  private readonly logger = new Logger(EventBus.name);
  private subscriber: Redis | null = null;
  private readonly byWorkspace = new Map<string, Set<StreamClient>>();
  private readonly perUser = new Map<string, number>();

  /** Registers a stream. Returns its unregister function, or null when over the user limit. */
  register(client: StreamClient): (() => void) | null {
    const count = this.perUser.get(client.userId) ?? 0;
    if (count >= MAX_STREAMS_PER_USER) return null;
    this.perUser.set(client.userId, count + 1);

    let set = this.byWorkspace.get(client.workspaceId);
    if (!set) {
      set = new Set();
      this.byWorkspace.set(client.workspaceId, set);
      this.subscribe(client.workspaceId);
    }
    set.add(client);

    let done = false;
    return () => {
      if (done) return;
      done = true;
      const left = (this.perUser.get(client.userId) ?? 1) - 1;
      if (left > 0) this.perUser.set(client.userId, left);
      else this.perUser.delete(client.userId);

      const ws = this.byWorkspace.get(client.workspaceId);
      ws?.delete(client);
      if (ws && ws.size === 0) {
        this.byWorkspace.delete(client.workspaceId);
        this.unsubscribe(client.workspaceId);
      }
    };
  }

  /** Open streams on this instance (tests, diagnostics). */
  streamCount(): number {
    let n = 0;
    for (const set of this.byWorkspace.values()) n += set.size;
    return n;
  }

  /** Close every stream first so the HTTP server can shut down, then drop the subscriber. */
  async onModuleDestroy(): Promise<void> {
    for (const set of [...this.byWorkspace.values()]) {
      for (const client of [...set]) client.close();
    }
    this.byWorkspace.clear();
    this.perUser.clear();
    const sub = this.subscriber;
    this.subscriber = null;
    if (sub) await sub.quit().catch(() => sub.disconnect());
  }

  /**
   * Lazily created: an API instance nobody streams from holds no extra connection.
   * `maxRetriesPerRequest: null` queues (un)subscribe commands while Redis is down instead of
   * failing them, and ioredis re-subscribes after a reconnect.
   */
  private connection(): Redis {
    if (this.subscriber) return this.subscriber;
    const sub = new Redis(getEnv().REDIS_URL, { ...REDIS_DUAL_STACK, maxRetriesPerRequest: null });
    let lastError = '';
    sub.on('error', (err: Error) => {
      if (err.message !== lastError) this.logger.error(`Subscriber: ${err.message}`);
      lastError = err.message;
    });
    sub.on('ready', () => {
      lastError = '';
    });
    sub.on('message', (channel: string, message: string) => this.dispatch(channel, message));
    this.subscriber = sub;
    return sub;
  }

  private subscribe(workspaceId: string): void {
    this.connection()
      .subscribe(eventsChannel(workspaceId))
      .catch((err: unknown) => this.logger.error({ err, workspaceId }, 'Subscribe failed'));
  }

  private unsubscribe(workspaceId: string): void {
    this.subscriber
      ?.unsubscribe(eventsChannel(workspaceId))
      .catch((err: unknown) => this.logger.warn({ err, workspaceId }, 'Unsubscribe failed'));
  }

  private dispatch(channel: string, message: string): void {
    if (!channel.startsWith(CHANNEL_PREFIX)) return;
    const clients = this.byWorkspace.get(channel.slice(CHANNEL_PREFIX.length));
    if (!clients || clients.size === 0) return;

    let parsed: { event?: unknown; data?: unknown };
    try {
      parsed = JSON.parse(message) as { event?: unknown; data?: unknown };
    } catch {
      this.logger.warn({ channel }, 'Dropped a malformed live event');
      return;
    }
    if (!isSseEventName(parsed.event) || typeof parsed.data !== 'object' || !parsed.data) return;

    const frame = sseFrame(parsed.event, parsed.data);
    for (const client of [...clients]) client.send(frame);
  }
}
