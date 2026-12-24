import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  AlertChannelType,
  AlertEvent,
  DeliveryStatus,
  IncidentEventType,
} from '@pulsewatch/shared';
import type { Job } from 'bullmq';
import { DataSource } from 'typeorm';
import { AlertChannel, AlertDelivery, IncidentEvent } from '../database/entities';
import { type DeliverJobData, NOTIFICATIONS_QUEUE } from '../queues/queues.constants';
import { type AlertContext, testContext } from './alert-content';
import { EmailSender, type SendResult, WebhookSender } from './senders';

export type DeliverJobResult =
  | { outcome: 'skipped'; reason: 'missing' | 'done' | 'unsubscribed' }
  | { outcome: 'sent'; attempt: number }
  | { outcome: 'failed'; attempt: number; error: string };

/** Thrown to make BullMQ retry; the delivery stays PENDING with the error recorded. */
export class DeliveryRetry extends Error {}

const EVENT_LABEL: Record<string, string> = {
  MONITOR_DOWN: 'Down',
  MONITOR_RECOVERED: 'Recovery',
  SSL_EXPIRING: 'SSL',
};

/**
 * `notifications` processor (spec §7.5). Sends one delivery and records the outcome on the
 * delivery, the channel (`last_delivery_*`) and, for incident alerts, the incident timeline
 * (ALERT_DISPATCHED on success at any attempt, ALERT_FAILED on final failure).
 */
@Processor(NOTIFICATIONS_QUEUE, { concurrency: 5 })
export class NotificationProcessor extends WorkerHost {
  private readonly logger = new Logger(NotificationProcessor.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly email: EmailSender,
    private readonly webhook: WebhookSender,
  ) {
    super();
  }

  async process(job: Job<DeliverJobData>): Promise<DeliverJobResult> {
    const deliveries = this.dataSource.getRepository(AlertDelivery);
    const delivery = await deliveries.findOne({
      where: { id: job.data.deliveryId },
      relations: { channel: true, incident: { monitor: true }, monitor: true },
    });
    if (!delivery?.channel) return { outcome: 'skipped', reason: 'missing' };
    if (delivery.status !== DeliveryStatus.PENDING) return { outcome: 'skipped', reason: 'done' };

    const channel = delivery.channel;
    // Disabled or unsubscribed since the alert was created: drop it quietly. Tests always send.
    if (!delivery.isTest && (!channel.enabled || !channel.events.includes(delivery.event))) {
      await deliveries.delete(delivery.id);
      return { outcome: 'skipped', reason: 'unsubscribed' };
    }

    const ctx = this.context(delivery);
    if (!ctx) {
      // The incident or monitor was deleted: nothing left to report.
      await deliveries.delete(delivery.id);
      return { outcome: 'skipped', reason: 'missing' };
    }

    const attempt = job.attemptsMade + 1;
    const maxAttempts = job.opts.attempts ?? 1;
    const result: SendResult =
      channel.type === AlertChannelType.EMAIL
        ? await this.email.send(channel.destination, ctx)
        : await this.webhook.send(channel.destination, ctx);

    if (result.ok) {
      await this.finish(delivery, channel, attempt, DeliveryStatus.SENT, result);
      return { outcome: 'sent', attempt };
    }

    const error = result.error ?? 'Delivery failed';
    if (result.permanent || attempt >= maxAttempts) {
      await this.finish(delivery, channel, attempt, DeliveryStatus.FAILED, result);
      this.logger.warn({ deliveryId: delivery.id, attempt, error }, 'Alert delivery failed');
      return { outcome: 'failed', attempt, error };
    }

    await deliveries.update(delivery.id, {
      attempts: attempt,
      responseCode: result.status,
      error,
    });
    throw new DeliveryRetry(error);
  }

  private context(d: AlertDelivery): AlertContext | null {
    const now = new Date();
    if (d.isTest) return testContext(d.id, d.event, now);
    if (d.event === AlertEvent.SSL_EXPIRING) {
      const ssl = d.metadata?.ssl;
      if (!d.monitor || !ssl) return null;
      return {
        event: d.event,
        isTest: false,
        deliveryId: d.id,
        timestamp: now,
        monitor: { id: d.monitor.id, name: d.monitor.name, url: d.monitor.url },
        incident: null,
        ssl: { expiresAt: new Date(ssl.expiresAt), daysLeft: ssl.daysLeft },
      };
    }
    const i = d.incident;
    if (!i?.monitor) return null;
    return {
      event: d.event,
      isTest: false,
      deliveryId: d.id,
      timestamp: now,
      monitor: { id: i.monitor.id, name: i.monitor.name, url: i.monitor.url },
      incident: {
        id: i.id,
        title: i.title,
        startedAt: i.startedAt,
        resolvedAt: i.resolvedAt,
        durationSeconds: i.durationSeconds,
        cause: i.cause,
      },
    };
  }

  /** Final outcome: delivery, channel status and (incident alerts) the timeline, together. */
  private async finish(
    d: AlertDelivery,
    channel: AlertChannel,
    attempt: number,
    status: DeliveryStatus,
    result: SendResult,
  ): Promise<void> {
    const now = new Date();
    const sent = status === DeliveryStatus.SENT;
    await this.dataSource.transaction(async (tx) => {
      await tx.getRepository(AlertDelivery).update(d.id, {
        status,
        attempts: attempt,
        responseCode: result.status,
        error: sent ? null : (result.error ?? 'Delivery failed'),
        deliveredAt: sent ? now : null,
      });
      await tx
        .getRepository(AlertChannel)
        .update(channel.id, { lastDeliveryStatus: status, lastDeliveryAt: now });
      if (!d.isTest && d.incidentId) {
        const label = `${EVENT_LABEL[d.event] ?? d.event} alert`;
        await tx.getRepository(IncidentEvent).insert({
          incidentId: d.incidentId,
          eventType: sent ? IncidentEventType.ALERT_DISPATCHED : IncidentEventType.ALERT_FAILED,
          message: sent
            ? `${label} sent to ${channel.name}`
            : `${label} to ${channel.name} failed: ${result.error ?? 'unknown error'}`,
          metadata: {
            channelId: channel.id,
            channelName: channel.name,
            channelType: channel.type,
            deliveryId: d.id,
            attempt,
          },
          createdAt: now,
        });
      }
    });
  }
}
