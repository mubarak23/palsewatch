import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { CheckResult, MonitorStatus } from '@pulsewatch/shared';
import type { Job, Queue } from 'bullmq';
import { DataSource } from 'typeorm';
import { getEnv } from '../config/env';
import { Monitor, MonitorCheck } from '../database/entities';
import { MonitorSchedulerService } from '../monitors/monitor-scheduler.service';
import { createAlertDeliveries, enqueueDeliveries } from '../notifications/alert-outbox';
import {
  type CheckJobData,
  type DeliverJobData,
  MONITOR_CHECKS_QUEUE,
  NOTIFICATIONS_QUEUE,
} from '../queues/queues.constants';
import { EventPublisher } from '../realtime/event-publisher.service';
import { checkEvents } from '../realtime/live-events';
import { SafeHttpClient } from './safe-http/safe-http-client.service';
import {
  IncidentEngine,
  type IncidentTransition,
  type StatusChange,
} from './incident-engine.service';

export type CheckJobResult =
  | { outcome: 'skipped'; reason: 'missing' | 'paused' }
  | {
      outcome: 'recorded';
      checkId: string;
      result: CheckResult;
      statusChange: StatusChange | null;
      transition: IncidentTransition | null;
      /** Alert deliveries created for the transition (queued after commit). */
      deliveryIds: string[];
      stale: boolean;
    };

/**
 * `monitor-checks` processor (spec §7.3): run the check through the safe HTTP client, then
 * in one transaction that locks the monitor row insert the check and update the monitor.
 */
@Processor(MONITOR_CHECKS_QUEUE, { concurrency: getEnv().WORKER_CONCURRENCY })
export class CheckProcessor extends WorkerHost {
  private readonly logger = new Logger(CheckProcessor.name);
  private readonly retryDelayMs = getEnv().ALERT_RETRY_DELAY_MS;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly http: SafeHttpClient,
    private readonly engine: IncidentEngine,
    private readonly scheduler: MonitorSchedulerService,
    @InjectQueue(NOTIFICATIONS_QUEUE) private readonly notifications: Queue<DeliverJobData>,
    private readonly events: EventPublisher,
  ) {
    super();
  }

  async process(job: Job<CheckJobData>): Promise<CheckJobResult> {
    const { monitorId } = job.data;

    // 1. Missing or paused: drop the scheduler (a stale one survived a crash or Redis lag).
    const monitor = await this.dataSource.getRepository(Monitor).findOneBy({ id: monitorId });
    if (!monitor || monitor.status === MonitorStatus.PAUSED) {
      await this.scheduler.remove(monitorId);
      return { outcome: 'skipped', reason: monitor ? 'paused' : 'missing' };
    }

    // 2. The check itself (never throws).
    const checkedAt = new Date();
    const outcome = await this.http.check({
      url: monitor.url,
      method: monitor.method,
      timeoutMs: monitor.timeoutMs,
      expectedStatus: monitor.expectedStatus,
      expectedBodyContains: monitor.expectedBodyContains,
      requestBody: monitor.requestBody,
      headers: monitor.headers,
    });

    // 3. One transaction, monitor row locked.
    const recorded = await this.dataSource.transaction(async (tx) => {
      const locked = await tx
        .getRepository(Monitor)
        .createQueryBuilder('m')
        .setLock('pessimistic_write')
        .where('m.id = :id', { id: monitorId })
        .getOne();
      // Deleted or paused while the request was in flight: discard the result.
      if (!locked) return { kind: 'skipped' as const, reason: 'missing' as const };
      if (locked.status === MonitorStatus.PAUSED) {
        return { kind: 'skipped' as const, reason: 'paused' as const };
      }

      const check = await tx.getRepository(MonitorCheck).save(
        tx.getRepository(MonitorCheck).create({
          monitorId,
          result: outcome.result,
          httpStatus: outcome.httpStatus,
          responseTimeMs: outcome.responseTimeMs,
          errorType: outcome.errorType,
          errorMessage: outcome.errorMessage,
          diagnostics:
            outcome.result === CheckResult.FAILURE ? (outcome.diagnostics ?? null) : null,
          checkedAt,
        }),
      );

      // An overlapping, newer check already updated the monitor: keep the row, but don't
      // move last_checked_at backwards or replay an old result into the streaks.
      const stale = !!locked.lastCheckedAt && locked.lastCheckedAt > checkedAt;
      let statusChange: StatusChange | null = null;
      let transition: IncidentTransition | null = null;
      let deliveryIds: string[] = [];
      if (!stale) {
        ({ statusChange, transition } = await this.engine.evaluate(
          tx,
          locked,
          outcome.result,
          checkedAt,
          outcome.errorMessage,
        ));
        if (transition) deliveryIds = await createAlertDeliveries(tx, locked, transition);
        locked.lastCheckedAt = checkedAt;
        locked.lastResponseTimeMs = outcome.responseTimeMs;
        locked.lastHttpStatus = outcome.httpStatus;
        await tx.getRepository(Monitor).save(locked);
      }
      return {
        kind: 'recorded' as const,
        check,
        status: locked.status,
        statusChange,
        transition,
        deliveryIds,
        stale,
      };
    });

    if (recorded.kind === 'skipped') {
      if (recorded.reason === 'missing') await this.scheduler.remove(monitorId);
      return { outcome: 'skipped', reason: recorded.reason };
    }

    // 4. After commit: queue the alerts (if this fails, maintenance re-queues them), then
    //    publish live events (best effort). A stale result changed nothing the UI shows.
    try {
      await enqueueDeliveries(this.notifications, recorded.deliveryIds, this.retryDelayMs);
    } catch (err) {
      this.logger.error({ err, deliveryIds: recorded.deliveryIds }, 'Could not queue alerts');
    }
    if (!recorded.stale) {
      await this.events.publishAll(
        monitor.workspaceId,
        checkEvents({
          monitorId,
          result: outcome.result,
          httpStatus: outcome.httpStatus,
          responseTimeMs: outcome.responseTimeMs,
          checkedAt,
          status: recorded.status,
          statusChange: recorded.statusChange,
          transition: recorded.transition,
        }),
      );
    }
    if (recorded.statusChange) {
      this.logger.log(
        { monitorId, ...recorded.statusChange },
        `Monitor ${monitor.name} is ${recorded.statusChange.to}`,
      );
    }
    if (recorded.transition) {
      this.logger.log(
        { monitorId, ...recorded.transition },
        `Incident ${recorded.transition.type.toLowerCase()} for ${monitor.name}`,
      );
    }
    return {
      outcome: 'recorded',
      checkId: recorded.check.id,
      result: outcome.result,
      statusChange: recorded.statusChange,
      transition: recorded.transition,
      deliveryIds: recorded.deliveryIds,
      stale: recorded.stale,
    };
  }
}
