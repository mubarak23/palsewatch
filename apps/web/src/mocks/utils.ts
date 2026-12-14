import {
  type ApiErrorBody,
  type ApiErrorDetail,
  CheckResult,
  type MonitorCheckDetailDto,
  type MonitorCheckDto,
  type Paginated,
  PAGINATION,
} from '@pulsewatch/shared';
import { delay, HttpResponse } from 'msw';
import type { ZodError } from 'zod';
import { DAY, HOUR, MINUTE } from './fixtures';
import { getMockMode } from './mode';

/** Every API route is under /api on any origin (Next.js origin in the browser). */
export const api = (path: string) => `*/api${path}`;

const STATUS_TEXT: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  404: 'Not Found',
  409: 'Conflict',
  422: 'Unprocessable Entity',
  500: 'Internal Server Error',
};

export function errorResponse(statusCode: number, message: string, details?: ApiErrorDetail[]) {
  const body: ApiErrorBody = {
    statusCode,
    error: STATUS_TEXT[statusCode] ?? 'Error',
    message,
    ...(details ? { details } : {}),
  };
  return HttpResponse.json(body, { status: statusCode });
}

export const notFound = (what = 'Resource') => errorResponse(404, `${what} not found`);

export function validationError(error: ZodError) {
  return errorResponse(
    400,
    'Validation failed',
    error.issues.map((i) => ({ field: i.path.join('.') || 'body', message: i.message })),
  );
}

/** Simulated network latency in the browser; none in tests. */
export async function networkDelay(): Promise<void> {
  if (process.env.NODE_ENV === 'test') return;
  await delay(150 + Math.round(Math.random() * 250));
}

/**
 * Common prelude for data endpoints: latency + the `?mock=` switch.
 * Returns a response to short-circuit with, or the active mode.
 */
export async function dataPrelude(request: Request) {
  const mode = getMockMode(request);
  if (mode === 'loading') {
    await delay('infinite');
  }
  await networkDelay();
  if (mode === 'error') {
    return { response: errorResponse(500, 'Mock server error (?mock=error)'), empty: false };
  }
  return { response: null, empty: mode === 'empty' };
}

export function parsePagination(url: URL) {
  const page = Math.max(1, Number.parseInt(url.searchParams.get('page') ?? '', 10) || 1);
  const rawLimit = Number.parseInt(url.searchParams.get('limit') ?? '', 10);
  const limit = Math.min(
    PAGINATION.maxLimit,
    Math.max(1, Number.isNaN(rawLimit) ? PAGINATION.defaultLimit : rawLimit),
  );
  return { page, limit };
}

export function paginate<T>(items: T[], page: number, limit: number): Paginated<T> {
  const total = items.length;
  return {
    data: items.slice((page - 1) * limit, page * limit),
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

// ---------- Metrics math (mirrors the SQL in spec §6.5) ----------

export const RANGE_MS = { '1h': HOUR, '24h': DAY, '7d': 7 * DAY, '30d': 30 * DAY } as const;
export type RangeKey = keyof typeof RANGE_MS;

export const BUCKET_MS: Record<RangeKey, number> = {
  '1h': MINUTE,
  '24h': 15 * MINUTE,
  '7d': 2 * HOUR,
  '30d': 6 * HOUR,
};

export function parseRange<T extends RangeKey>(
  value: string | null,
  allowed: readonly T[],
  fallback: T,
): T {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** Continuous percentile, like Postgres `percentile_cont`. */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  const loV = sorted[lo] ?? 0;
  const hiV = sorted[hi] ?? loV;
  return Math.round(loV + (hiV - loV) * (idx - lo));
}

export function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return Math.round(values.reduce((s, v) => s + v, 0) / values.length);
}

/** successes / total * 100, 2 decimals; null when there are no checks. */
export function uptimeOf(checks: Pick<MonitorCheckDto, 'result'>[]): number | null {
  if (checks.length === 0) return null;
  const ok = checks.filter((c) => c.result === CheckResult.SUCCESS).length;
  return Math.round((ok / checks.length) * 10000) / 100;
}

export function inWindow<T extends { checkedAt: string }>(items: T[], from: number, to = Infinity) {
  return items.filter((c) => {
    const t = Date.parse(c.checkedAt);
    return t >= from && t <= to;
  });
}

/** Group by `date_bin(bucket, checked_at, from)`; only non-empty buckets, ascending. */
export function bucketize<T extends { checkedAt: string }>(
  items: T[],
  from: number,
  bucket: number,
) {
  const groups = new Map<number, T[]>();
  for (const item of items) {
    const t = Date.parse(item.checkedAt);
    const key = from + Math.floor((t - from) / bucket) * bucket;
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups.entries()].sort(([a], [b]) => a - b);
}

/** Strip diagnostics for list responses. */
export function toCheckDto({ diagnostics: _d, ...rest }: MonitorCheckDetailDto): MonitorCheckDto {
  return rest;
}
