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

/**
 * Outbox: inside the check's transaction, one PENDING delivery per enabled channel of the
 * workspace subscribed to the event (none if the monitor has alerts off). They are queued
 * after commit; maintenance re-queues any left PENDING by a crash in between.
 */
export async function createAlertDeliveries(
  tx: EntityManager,
  monitor: Pick<Monitor, 'workspaceId' | 'alertsEnabled'>,
  transition: IncidentTransition,
): Promise<string[]> {
  if (!monitor.alertsEnabled) return [];
  const event = TRANSITION_EVENT[transition.type];
  const channels = await tx.getRepository(AlertChannel).find({
    where: { workspaceId: monitor.workspaceId, enabled: true },
    select: { id: true, events: true },
  });
  const subscribed = channels.filter((c) => c.events.includes(event));
  if (subscribed.length === 0) return [];

  const result = await tx.getRepository(AlertDelivery).insert(
    subscribed.map((c) => ({
      channelId: c.id,
      incidentId: transition.incidentId,
      event,
      isTest: false,
      status: DeliveryStatus.PENDING,
      attempts: 0,
    })),
  );
  return result.identifiers.map((i) => i.id as string);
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
