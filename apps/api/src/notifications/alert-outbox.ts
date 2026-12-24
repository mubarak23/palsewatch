import { AlertEvent, DeliveryStatus } from '@pulsewatch/shared';
import type { Queue } from 'bullmq';
import type { EntityManager } from 'typeorm';
import { AlertChannel, AlertDelivery, type Monitor } from '../database/entities';
import type { IncidentTransition } from '../monitoring/incident-engine.service';
import { DELIVER_JOB, type DeliverJobData, deliverJobOptions } from '../queues/queues.constants';

export const TRANSITION_EVENT: Record<IncidentTransition['type'], AlertEvent> = {
  OPENED: AlertEvent.MONITOR_DOWN,
  RESOLVED: AlertEvent.MONITOR_RECOVERED,
};

/** Enabled channels of the workspace subscribed to `event`. */
async function subscribedChannels(tx: EntityManager, workspaceId: string, event: AlertEvent) {
  const channels = await tx.getRepository(AlertChannel).find({
    where: { workspaceId, enabled: true },
    select: { id: true, events: true },
  });
  return channels.filter((c) => c.events.includes(event));
}

type AlertMonitor = Pick<Monitor, 'id' | 'workspaceId' | 'alertsEnabled'>;

async function insertDeliveries(
  tx: EntityManager,
  monitor: AlertMonitor,
  event: AlertEvent,
  row: Pick<AlertDelivery, 'incidentId' | 'metadata'>,
): Promise<string[]> {
  if (!monitor.alertsEnabled) return [];
  const subscribed = await subscribedChannels(tx, monitor.workspaceId, event);
  if (subscribed.length === 0) return [];
  const result = await tx.getRepository(AlertDelivery).insert(
    subscribed.map((c) => ({
      channelId: c.id,
      monitorId: monitor.id,
      event,
      isTest: false,
      status: DeliveryStatus.PENDING,
      attempts: 0,
      ...row,
    })),
  );
  return result.identifiers.map((i) => i.id as string);
}

/**
 * Outbox: inside the check's transaction, one PENDING delivery per enabled channel of the
 * workspace subscribed to the event (none if the monitor has alerts off). They are queued
 * after commit; maintenance re-queues any left PENDING by a crash in between.
 */
export function createAlertDeliveries(
  tx: EntityManager,
  monitor: AlertMonitor,
  transition: IncidentTransition,
): Promise<string[]> {
  return insertDeliveries(tx, monitor, TRANSITION_EVENT[transition.type], {
    incidentId: transition.incidentId,
    metadata: null,
  });
}

/** Same outbox for SSL_EXPIRING, which has no incident: the details go in `metadata`. */
export function createSslAlertDeliveries(
  tx: EntityManager,
  monitor: AlertMonitor,
  ssl: { expiresAt: Date; daysLeft: number },
): Promise<string[]> {
  return insertDeliveries(tx, monitor, AlertEvent.SSL_EXPIRING, {
    incidentId: null,
    metadata: { ssl: { expiresAt: ssl.expiresAt.toISOString(), daysLeft: ssl.daysLeft } },
  });
}

/** Queue deliveries; the job id is the delivery id, so re-queuing is idempotent. */
export async function enqueueDeliveries(
  queue: Queue<DeliverJobData>,
  deliveryIds: string[],
  retryDelayMs: number,
): Promise<void> {
  if (deliveryIds.length === 0) return;
  await queue.addBulk(
    deliveryIds.map((deliveryId) => ({
      name: DELIVER_JOB,
      data: { deliveryId },
      opts: { ...deliverJobOptions(retryDelayMs), jobId: deliveryId },
    })),
  );
}
