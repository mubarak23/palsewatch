import type { MetricsRange } from '@pulsewatch/shared';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Range length and chart bucket size per range (spec §6.5). */
export const RANGE_SPECS: Record<MetricsRange, { rangeMs: number; bucketMs: number }> = {
  '1h': { rangeMs: HOUR, bucketMs: MINUTE },
  '24h': { rangeMs: DAY, bucketMs: 15 * MINUTE },
  '7d': { rangeMs: 7 * DAY, bucketMs: 2 * HOUR },
  '30d': { rangeMs: 30 * DAY, bucketMs: 6 * HOUR },
};

export interface RangeWindow {
  /** Start of the first bucket (inclusive). */
  from: Date;
  /** Start of the last bucket, i.e. the one containing `now`. */
  lastBucket: Date;
  /** End of the window (inclusive). */
  to: Date;
  /** Bucket size as a Postgres interval literal, e.g. `900 seconds`. */
  bucket: string;
  bucketMs: number;
}

/**
 * Buckets aligned to the Unix epoch (not to `now - range`), so bucket edges stay put
 * between refetches. The window is the `rangeMs / bucketMs` buckets ending with the one
 * that contains `now`; summary numbers use the same window, so they always agree with
 * the series.
 */
export function rangeWindow(range: MetricsRange, now: Date): RangeWindow {
  const { rangeMs, bucketMs } = RANGE_SPECS[range];
  const last = Math.floor(now.getTime() / bucketMs) * bucketMs;
  return {
    from: new Date(last - rangeMs + bucketMs),
    lastBucket: new Date(last),
    to: now,
    bucket: `${bucketMs / 1000} seconds`,
    bucketMs,
  };
}

/** `round(100 * successes / total, 2)`, NULL when there are no checks (spec §6.5). */
export const uptimeSql = (successes: string, total: string) =>
  `CASE WHEN ${total} = 0 THEN NULL ELSE round(100.0 * ${successes} / ${total}, 2) END`;

/**
 * Checks that got an HTTP response. Timeouts, DNS/TLS/connection errors and blocked
 * targets have no status; their response time is only time-to-failure, so they count
 * towards uptime and failures but not towards latency stats.
 */
export const RESPONDED = 'http_status IS NOT NULL';

/**
 * p95 of response times matching `filter`, rounded to whole ms. Cast to numeric first so
 * `round` is half-away-from-zero (round(double) is half-to-even).
 */
export const p95Sql = (filter: string) =>
  `round((percentile_cont(0.95) WITHIN GROUP (ORDER BY response_time_ms) FILTER (WHERE ${filter}))::numeric)::int`;
