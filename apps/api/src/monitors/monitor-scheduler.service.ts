import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import {
  CHECK_JOB,
  CHECK_JOB_OPTIONS,
  type CheckJobData,
  MONITOR_CHECKS_QUEUE,
  monitorIdFromSchedulerId,
  schedulerId,
} from '../queues/queues.constants';

export interface SchedulableMonitor {
  id: string;
  intervalSeconds: number;
}

/**
 * BullMQ job schedulers for monitors (spec §7.2). Used by the API and the worker.
 * An `every` scheduler runs its first job immediately, so upsert also covers the
 * "immediate first check" on create/resume; re-upserting an unchanged schedule adds nothing.
 */
@Injectable()
export class MonitorSchedulerService {
  constructor(@InjectQueue(MONITOR_CHECKS_QUEUE) private readonly queue: Queue<CheckJobData>) {}

  async upsert(monitor: SchedulableMonitor): Promise<void> {
    await this.queue.upsertJobScheduler(
      schedulerId(monitor.id),
      { every: monitor.intervalSeconds * 1000 },
      { name: CHECK_JOB, data: { monitorId: monitor.id }, opts: CHECK_JOB_OPTIONS },
    );
  }

  async remove(monitorId: string): Promise<void> {
    await this.queue.removeJobScheduler(schedulerId(monitorId));
  }

  /**
   * One-off check. The job id dedupes clicks within the same 5-second window; BullMQ
   * rejects `:` in custom ids, hence `-`.
   */
  async runNow(monitorId: string, now = Date.now()): Promise<void> {
    await this.queue.add(
      CHECK_JOB,
      { monitorId },
      { ...CHECK_JOB_OPTIONS, jobId: `check-now-${monitorId}-${Math.floor(now / 5000)}` },
    );
  }

  /** Every monitor scheduler: monitor id → interval in ms. */
  async list(): Promise<Map<string, number | undefined>> {
    const schedulers = await this.queue.getJobSchedulers(0, -1);
    const out = new Map<string, number | undefined>();
    for (const s of schedulers) {
      const id = monitorIdFromSchedulerId(s.key);
      if (id) out.set(id, s.every ?? undefined);
    }
    return out;
  }
}
