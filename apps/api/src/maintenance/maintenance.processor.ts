import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { SslScanService } from '../monitoring/ssl/ssl-scan.service';
import {
  MAINTENANCE_QUEUE,
  PURGE_JOB,
  RECONCILE_JOB,
  SSL_SCAN_JOB,
  type SslScanJobData,
} from '../queues/queues.constants';
import { MaintenanceService } from './maintenance.service';

const RECONCILE_EVERY_MS = 10 * 60 * 1000;
const PURGE_CRON = '0 3 * * *';
const SSL_SCAN_CRON = '0 */6 * * *';
/** How often the worker checks that its schedulers still exist in Redis. */
const SCHEDULER_WATCH_MS = 60 * 1000;

/**
 * `maintenance` queue (spec §7.4). Registers its own cron schedulers on worker boot, and
 * re-registers them if Redis loses them (a Redis without persistence, such as Render's free
 * Key Value, starts empty after a restart). Reconcile then restores the monitor schedulers.
 */
@Processor(MAINTENANCE_QUEUE)
export class MaintenanceProcessor
  extends WorkerHost
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(MaintenanceProcessor.name);
  private watch?: NodeJS.Timeout;

  constructor(
    private readonly maintenance: MaintenanceService,
    private readonly ssl: SslScanService,
    @InjectQueue(MAINTENANCE_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  /** Reconcile runs on boot (the `every` scheduler fires immediately) and every 10 minutes. */
  async onApplicationBootstrap(): Promise<void> {
    await this.registerSchedulers();
    this.watch = setInterval(() => void this.restoreIfLost(), SCHEDULER_WATCH_MS);
    this.watch.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.watch);
  }

  /** Re-registers everything when the reconcile scheduler is gone (Redis was emptied). */
  async restoreIfLost(): Promise<boolean> {
    try {
      if (await this.queue.getJobScheduler(RECONCILE_JOB)) return false;
      this.logger.warn('Maintenance schedulers missing from Redis; registering them again');
      await this.registerSchedulers();
      return true;
    } catch (err) {
      // Redis down: try again on the next tick.
      this.logger.debug(`Scheduler check failed: ${(err as Error).message}`);
      return false;
    }
  }

  private async registerSchedulers(): Promise<void> {
    await this.queue.upsertJobScheduler(
      RECONCILE_JOB,
      { every: RECONCILE_EVERY_MS },
      { name: RECONCILE_JOB, opts: { removeOnComplete: 100, removeOnFail: 100 } },
    );
    await this.queue.upsertJobScheduler(
      PURGE_JOB,
      { pattern: PURGE_CRON, tz: 'UTC' },
      { name: PURGE_JOB, opts: { removeOnComplete: 30, removeOnFail: 30 } },
    );
    await this.queue.upsertJobScheduler(
      SSL_SCAN_JOB,
      { pattern: SSL_SCAN_CRON, tz: 'UTC' },
      { name: SSL_SCAN_JOB, data: {}, opts: { removeOnComplete: 30, removeOnFail: 30 } },
    );
    // Boot-time reconcile even if the 10-minute scheduler already existed (worker restart).
    await this.queue.add(RECONCILE_JOB, {}, { removeOnComplete: 100, removeOnFail: 100 });
  }

  async process(job: Job<SslScanJobData>): Promise<unknown> {
    switch (job.name) {
      case RECONCILE_JOB:
        return {
          schedulers: await this.maintenance.reconcileSchedulers(),
          deliveries: await this.maintenance.requeueStaleDeliveries(),
        };
      case PURGE_JOB:
        return { deleted: await this.maintenance.purgeChecks() };
      case SSL_SCAN_JOB:
        return job.data.monitorId
          ? { monitorId: job.data.monitorId, outcome: await this.ssl.scanOne(job.data.monitorId) }
          : await this.ssl.scanAll();
      default:
        this.logger.warn(`Unknown maintenance job: ${job.name}`);
        return null;
    }
  }
}
