import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type {
  DailyUptime,
  MetricsPoint,
  MetricsRange,
  MonitorMetricsDto,
  MonitorUptimeDto,
} from '@pulsewatch/shared';
import { DataSource } from 'typeorm';
import { ChecksService } from './checks.service';
import { RESPONDED, rangeWindow, uptimeSql } from './ranges';

const DAY_MS = 86_400_000;
export const UPTIME_DAYS = 90;

const num = (v: string | number | null): number | null => (v === null ? null : Number(v));

/** Per-monitor metrics and uptime (spec §6.3). All dates and days are UTC. */
@Injectable()
export class MetricsService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly checks: ChecksService,
  ) {}

  async metrics(
    workspaceId: string,
    monitorId: string,
    range: MetricsRange,
    now = new Date(),
  ): Promise<MonitorMetricsDto> {
    await this.checks.assertMonitor(workspaceId, monitorId);
    const w = rangeWindow(range, now);

    const [summary] = await this.db.query<
      {
        total: number;
        failed: number;
        uptime: string | null;
        avg_ms: number | null;
        min_ms: number | null;
        max_ms: number | null;
        p95_ms: number | null;
      }[]
    >(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE result = 'FAILURE')::int AS failed,
              ${uptimeSql("count(*) FILTER (WHERE result = 'SUCCESS')", 'count(*)')} AS uptime,
              round(avg(response_time_ms) FILTER (WHERE ${RESPONDED}))::int AS avg_ms,
              min(response_time_ms) FILTER (WHERE ${RESPONDED}) AS min_ms,
              max(response_time_ms) FILTER (WHERE ${RESPONDED}) AS max_ms,
              round(percentile_cont(0.95) WITHIN GROUP (ORDER BY response_time_ms)
                    FILTER (WHERE ${RESPONDED}))::int AS p95_ms
       FROM monitor_checks
       WHERE monitor_id = $1 AND checked_at >= $2 AND checked_at <= $3`,
      [monitorId, w.from, w.to],
    );

    // Every bucket appears, empty ones with null latency, so charts show gaps.
    const rows = await this.db.query<
      { t: Date; avg_ms: number | null; max_ms: number | null; failures: number }[]
    >(
      `WITH agg AS (
         SELECT date_bin($2::interval, checked_at, TIMESTAMPTZ 'epoch') AS t,
                round(avg(response_time_ms) FILTER (WHERE ${RESPONDED}))::int AS avg_ms,
                max(response_time_ms) FILTER (WHERE ${RESPONDED}) AS max_ms,
                count(*) FILTER (WHERE result = 'FAILURE')::int AS failures
         FROM monitor_checks
         WHERE monitor_id = $1 AND checked_at >= $3 AND checked_at <= $4
         GROUP BY 1
       )
       SELECT s.t, a.avg_ms, a.max_ms, coalesce(a.failures, 0) AS failures
       FROM generate_series($3::timestamptz, $5::timestamptz, $2::interval) AS s(t)
       LEFT JOIN agg a ON a.t = s.t
       ORDER BY s.t`,
      [monitorId, w.bucket, w.from, w.to, w.lastBucket],
    );

    const series: MetricsPoint[] = rows.map((r) => ({
      t: r.t.toISOString(),
      avgMs: r.avg_ms,
      maxMs: r.max_ms,
      failures: r.failures,
    }));

    return {
      range,
      avgMs: summary!.avg_ms,
      minMs: summary!.min_ms,
      maxMs: summary!.max_ms,
      p95Ms: summary!.p95_ms,
      totalChecks: summary!.total,
      failedChecks: summary!.failed,
      uptimePercentage: num(summary!.uptime),
      series,
    };
  }

  async uptime(
    workspaceId: string,
    monitorId: string,
    now = new Date(),
  ): Promise<MonitorUptimeDto> {
    await this.checks.assertMonitor(workspaceId, monitorId);

    // Rolling windows ending now; last24h matches MonitorDto.uptimePercentage.
    const ok = (days: number) =>
      `count(*) FILTER (WHERE result = 'SUCCESS' AND checked_at >= $2::timestamptz - interval '${days} days')`;
    const all = (days: number) =>
      `count(*) FILTER (WHERE checked_at >= $2::timestamptz - interval '${days} days')`;
    const [rolling] = await this.db.query<
      { d1: string | null; d7: string | null; d30: string | null }[]
    >(
      `SELECT ${uptimeSql(ok(1), all(1))} AS d1,
              ${uptimeSql(ok(7), all(7))} AS d7,
              ${uptimeSql(ok(30), all(30))} AS d30
       FROM monitor_checks
       WHERE monitor_id = $1 AND checked_at >= $2::timestamptz - interval '30 days'
         AND checked_at <= $2`,
      [monitorId, now],
    );

    // 90 UTC days ending today (today is partial).
    const today = Math.floor(now.getTime() / DAY_MS) * DAY_MS;
    const firstDay = new Date(today - (UPTIME_DAYS - 1) * DAY_MS);
    const rows = await this.db.query<{ date: string; checks: number; uptime: string | null }[]>(
      `WITH agg AS (
         SELECT (checked_at AT TIME ZONE 'UTC')::date AS d,
                count(*)::int AS checks,
                count(*) FILTER (WHERE result = 'SUCCESS')::int AS ok
         FROM monitor_checks
         WHERE monitor_id = $1 AND checked_at >= $2 AND checked_at <= $3
         GROUP BY 1
       )
       SELECT to_char(s.d, 'YYYY-MM-DD') AS date,
              coalesce(a.checks, 0) AS checks,
              ${uptimeSql('coalesce(a.ok, 0)', 'coalesce(a.checks, 0)')} AS uptime
       FROM generate_series($4::date, $5::date, interval '1 day') AS s(d)
       LEFT JOIN agg a ON a.d = s.d::date
       ORDER BY s.d`,
      [monitorId, firstDay, now, isoDay(firstDay), isoDay(new Date(today))],
    );

    const daily: DailyUptime[] = rows.map((r) => ({
      date: r.date,
      uptimePercentage: num(r.uptime),
      checks: r.checks,
    }));

    return {
      last24h: num(rolling!.d1),
      last7d: num(rolling!.d7),
      last30d: num(rolling!.d30),
      daily,
    };
  }
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
