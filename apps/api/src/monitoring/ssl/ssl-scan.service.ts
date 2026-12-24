import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { MonitorStatus } from '@pulsewatch/shared';
import type { Queue } from 'bullmq';
import { DataSource } from 'typeorm';
import { getEnv } from '../../config/env';
import { Monitor } from '../../database/entities';
import { createSslAlertDeliveries, enqueueDeliveries } from '../../notifications/alert-outbox';
import { type DeliverJobData, NOTIFICATIONS_QUEUE } from '../../queues/queues.constants';
import { SslCertReader } from './ssl-cert-reader.service';
import { planSslAlert } from './ssl-thresholds';

export const SSL_SCAN_CONCURRENCY = 10;

export type SslScanOutcome =
  | 'updated' // expiry stored, no alert queued
  | 'alerted' // expiry stored and an SSL_EXPIRING alert queued
  | 'cleared' // not https (any more): columns cleared
  | 'error' // certificate could not be read: last known expiry kept
  | 'skipped'; // deleted, paused, or URL changed while scanning

export type SslScanSummary = Record<SslScanOutcome, number>;

const isHttps = (url: string) => url.toLowerCase().startsWith('https://');

/**
 * `ssl-scan` (spec §7.4): reads each https monitor's certificate expiry, stores it and sends
 * SSL_EXPIRING at 14, 7 and 1 days left (see `planSslAlert`). Alerts go through the same
 * outbox as incident alerts; monitors with alerts off still get their expiry tracked.
 */
@Injectable()
export class SslScanService {
  private readonly logger = new Logger(SslScanService.name);

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly reader: SslCertReader,
    @InjectQueue(NOTIFICATIONS_QUEUE) private readonly notifications: Queue<DeliverJobData>,
  ) {}

  /** Every https monitor that isn't paused, at most SSL_SCAN_CONCURRENCY at a time. */
  async scanAll(now = new Date()): Promise<SslScanSummary> {
    const rows: { id: string }[] = await this.db.query(
      `SELECT id FROM monitors
       WHERE url ILIKE 'https://%' AND status <> $1
       ORDER BY ssl_expires_at NULLS FIRST, id`,
      [MonitorStatus.PAUSED],
    );
    const summary: SslScanSummary = { updated: 0, alerted: 0, cleared: 0, error: 0, skipped: 0 };
    let next = 0;
    const work = async () => {
      while (next < rows.length) {
        const { id } = rows[next++]!;
        summary[await this.scanOne(id, now)] += 1;
      }
    };
    await Promise.all(Array.from({ length: Math.min(SSL_SCAN_CONCURRENCY, rows.length) }, work));
    return summary;
  }

  async scanOne(monitorId: string, now = new Date()): Promise<SslScanOutcome> {
    const monitor = await this.db.getRepository(Monitor).findOneBy({ id: monitorId });
    if (!monitor || monitor.status === MonitorStatus.PAUSED) return 'skipped';

    if (!isHttps(monitor.url)) {
      if (monitor.sslExpiresAt === null && monitor.sslAlertedThreshold === null) return 'skipped';
      await this.db
        .getRepository(Monitor)
        .update(
          { id: monitorId, url: monitor.url },
          { sslExpiresAt: null, sslAlertedThreshold: null },
        );
      return 'cleared';
    }

    let expiresAt: Date;
    try {
      expiresAt = await this.reader.read(monitor.url);
    } catch (err) {
      // Outages are covered by checks; keep the last known expiry.
      this.logger.warn({ monitorId, err: (err as Error).message }, 'SSL scan failed');
      return 'error';
    }

    const deliveryIds = await this.db.transaction(async (tx) => {
      const locked = await tx
        .getRepository(Monitor)
        .createQueryBuilder('m')
        .setLock('pessimistic_write')
        .where('m.id = :id', { id: monitorId })
        .getOne();
      // Deleted, or the URL changed while we were connecting: this reading is for another site.
      if (!locked || locked.url !== monitor.url) return null;

      const plan = planSslAlert({
        expiresAt,
        previousExpiresAt: locked.sslExpiresAt,
        alertedThreshold: locked.sslAlertedThreshold,
        now,
      });
      await tx.getRepository(Monitor).update(monitorId, {
        sslExpiresAt: expiresAt,
        sslAlertedThreshold: plan.alertedThreshold,
      });
      if (!plan.alert) return [];
      this.logger.log(
        { monitorId, daysLeft: plan.alert.daysLeft, threshold: plan.alert.threshold },
        'SSL certificate expiring',
      );
      return createSslAlertDeliveries(tx, locked, { expiresAt, daysLeft: plan.alert.daysLeft });
    });
    if (deliveryIds === null) return 'skipped';

    try {
      await enqueueDeliveries(this.notifications, deliveryIds, getEnv().ALERT_RETRY_DELAY_MS);
    } catch (err) {
      // Maintenance re-queues PENDING deliveries left behind.
      this.logger.error({ err, deliveryIds }, 'Could not queue SSL alerts');
    }
    return deliveryIds.length > 0 ? 'alerted' : 'updated';
  }
}
