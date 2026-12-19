import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { getEnv } from '../config/env';
import { MonitorSchedulerService } from '../monitors/monitor-scheduler.service';

export interface ReconcileResult {
  added: number;
  updated: number;
  removed: number;
}

export const PURGE_BATCH_SIZE = 10_000;
const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class MaintenanceService {
  private readonly logger = new Logger(MaintenanceService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly scheduler: MonitorSchedulerService,
  ) {}

  /**
   * Makes Redis schedulers match Postgres (spec §7.2): every non-paused monitor has a
   * scheduler with its interval; schedulers for paused or deleted monitors are removed.
   * Existing, correct schedulers are left alone (re-upserting would trigger an extra check).
   */
  async reconcileSchedulers(): Promise<ReconcileResult> {
    const rows: { id: string; interval_seconds: number }[] = await this.dataSource.query(
      `SELECT id, interval_seconds FROM monitors WHERE status <> 'PAUSED'`,
    );
    const wanted = new Map(rows.map((r) => [r.id, r.interval_seconds * 1000]));
    const existing = await this.scheduler.list();
    const result: ReconcileResult = { added: 0, updated: 0, removed: 0 };

    for (const [id, everyMs] of wanted) {
      const current = existing.get(id);
      if (current === everyMs) continue;
      await this.scheduler.upsert({ id, intervalSeconds: everyMs / 1000 });
      if (existing.has(id)) result.updated += 1;
      else result.added += 1;
    }
    for (const id of existing.keys()) {
      if (wanted.has(id)) continue;
      await this.scheduler.remove(id);
      result.removed += 1;
    }

    if (result.added || result.updated || result.removed) {
      this.logger.warn(result, 'Reconciled monitor schedulers');
    }
    return result;
  }

  /**
   * Deletes checks older than CHECK_RETENTION_DAYS in batches (spec §5.3, §7.4).
   * TODO: roll old checks up into a `monitor_checks_hourly` table before deleting them,
   * so long-range charts survive retention.
   */
  async purgeChecks(now = Date.now(), batchSize = PURGE_BATCH_SIZE): Promise<number> {
    const cutoff = new Date(now - getEnv().CHECK_RETENTION_DAYS * DAY_MS);
    let total = 0;
    for (;;) {
      const [, affected]: [unknown, number] = await this.dataSource.query(
        `DELETE FROM monitor_checks WHERE id IN (
           SELECT id FROM monitor_checks WHERE checked_at < $1 LIMIT $2
         )`,
        [cutoff, batchSize],
      );
      total += affected;
      if (affected < batchSize) break;
    }
    if (total) this.logger.log({ deleted: total, cutoff }, 'Purged old checks');
    return total;
  }
}
