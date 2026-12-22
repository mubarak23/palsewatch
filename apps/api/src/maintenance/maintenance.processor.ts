import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { MAINTENANCE_QUEUE, PURGE_JOB, RECONCILE_JOB } from '../queues/queues.constants';
import { MaintenanceService } from './maintenance.service';

const RECONCILE_EVERY_MS = 10 * 60 * 1000;
const PURGE_CRON = '0 3 * * *';

/** `maintenance` queue (spec §7.4). Registers its own cron schedulers on worker boot. */
@Processor(MAINTENANCE_QUEUE)
export class MaintenanceProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(MaintenanceProcessor.name);

  constructor(
    private readonly maintenance: MaintenanceService,
    @InjectQueue(MAINTENANCE_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  /** Reconcile runs on boot (the `every` scheduler fires immediately) and every 10 minutes. */
  async onApplicationBootstrap(): Promise<void> {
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
    // Boot-time reconcile even if the 10-minute scheduler already existed (worker restart).
    await this.queue.add(RECONCILE_JOB, {}, { removeOnComplete: 100, removeOnFail: 100 });
  }

  async process(job: Job): Promise<unknown> {
    switch (job.name) {
      case RECONCILE_JOB:
        return {
          schedulers: await this.maintenance.reconcileSchedulers(),
          deliveries: await this.maintenance.requeueStaleDeliveries(),
        };
      case PURGE_JOB:
        return { deleted: await this.maintenance.purgeChecks() };
      default:
        this.logger.warn(`Unknown maintenance job: ${job.name}`);
        return null;
    }
  }
}
